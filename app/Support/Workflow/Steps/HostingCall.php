<?php

namespace App\Support\Workflow\Steps;

use App\Models\Connection;
use App\Support\Workflow\References;
use Illuminate\Http\Client\ConnectionException;
use Illuminate\Http\Client\PendingRequest;
use Illuminate\Support\Facades\Http;

/**
 * Servers rented by the hour -- DigitalOcean, Hetzner Cloud, Vultr, Linode
 * -- each a group of its own steps that ask alike (ServiceKinds names them;
 * this runs them): the servers with their public addresses, one started,
 * stopped or restarted, one made, and a DNS name on the host's DNS pointed
 * where it should, made or changed only when it is not.
 *
 * Every host signs in by a bearer token. What differs -- their addresses,
 * how a server and a record are named, how a power action is asked -- is
 * said once for each, below.
 */
final class HostingCall implements Step
{
    /** Where each host's API is. */
    public const API = [
        'digitalocean' => 'https://api.digitalocean.com/v2',
        'hetzner' => 'https://api.hetzner.cloud/v1',
        'vultr' => 'https://api.vultr.com/v2',
        'linode' => 'https://api.linode.com/v4',
    ];

    /** Each host's name, for what is said. */
    private const NAMES = ['digitalocean' => 'DigitalOcean', 'hetzner' => 'Hetzner', 'vultr' => 'Vultr', 'linode' => 'Linode'];

    public function run(StepContext $step): StepResult
    {
        [$host, $op] = explode('.', $step->node['type'], 2);
        $connection = References::connection($step->owner(), (string) $step->setting('connection'), [$host])
            ?? throw new StepFailed('Its connection is gone, or is not this workflow\'s.');

        return new StepResult(match ($op) {
            'servers' => self::servers($host, $connection, (string) $step->setting('state')),
            'server_action' => self::action($host, $connection, trim($step->text('server')), (string) ($step->setting('action') ?: 'reboot')),
            'server_create' => self::create($host, $connection, $step),
            'dns_point' => self::point($host, $connection, $step),

            default => throw new StepFailed("This app doesn't know the step \"{$step->node['type']}\"."),
        });
    }

    /** A call signed in as the connection: its token. */
    public static function http(string $host, Connection $connection): PendingRequest
    {
        $token = trim((string) $connection->secret('api_token'));

        if ($token === '') {
            throw new StepFailed("\"{$connection->name}\" has no API token: make one on ".self::NAMES[$host].'.');
        }

        return Http::timeout(60)->acceptJson()->withToken($token);
    }

    // --- Servers ---

    /**
     * @return array<string, mixed>
     */
    private static function servers(string $host, Connection $connection, string $state): array
    {
        $found = match ($host) {
            'digitalocean' => self::ask($host, $connection, 'GET', '/droplets', ['per_page' => 200])['droplets'] ?? [],
            'hetzner' => self::ask($host, $connection, 'GET', '/servers', ['per_page' => 50])['servers'] ?? [],
            'vultr' => self::ask($host, $connection, 'GET', '/instances', ['per_page' => 500])['instances'] ?? [],
            default => self::ask($host, $connection, 'GET', '/linode/instances', ['page_size' => 500])['data'] ?? [],
        };
        $servers = array_map(fn (array $server) => self::shown($host, $server), array_values(array_filter((array) $found, is_array(...))));

        if (in_array($state, ['running', 'stopped'], true)) {
            $servers = array_values(array_filter($servers, fn (array $server) => $server['running'] === ($state === 'running')));
        }

        return ['servers' => $servers, 'count' => count($servers), 'names' => implode(', ', array_column($servers, 'name'))];
    }

    /**
     * @return array<string, mixed>
     */
    private static function action(string $host, Connection $connection, string $id, string $action): array
    {
        if ($id === '') {
            throw new StepFailed('There is no server: its id, as the servers step gives it.');
        }

        // start, stop (letting it shut down), off (at once), reboot -- in each host's words
        $words = [
            'digitalocean' => ['start' => 'power_on', 'stop' => 'shutdown', 'off' => 'power_off', 'reboot' => 'reboot'],
            'hetzner' => ['start' => 'poweron', 'stop' => 'shutdown', 'off' => 'poweroff', 'reboot' => 'reboot'],
            'vultr' => ['start' => 'start', 'stop' => 'halt', 'off' => 'halt', 'reboot' => 'reboot'],
            'linode' => ['start' => 'boot', 'stop' => 'shutdown', 'off' => 'shutdown', 'reboot' => 'reboot'],
        ][$host];
        $word = $words[$action] ?? throw new StepFailed("\"{$action}\" is not something a server can be told to do.");
        $id = rawurlencode($id);

        match ($host) {
            'digitalocean' => self::ask($host, $connection, 'POST', "/droplets/{$id}/actions", ['type' => $word], sends: true),
            'hetzner' => self::ask($host, $connection, 'POST', "/servers/{$id}/actions/{$word}", [], sends: true),
            'vultr' => self::ask($host, $connection, 'POST', "/instances/{$id}/{$word}", [], sends: true),
            default => self::ask($host, $connection, 'POST', "/linode/instances/{$id}/{$word}", [], sends: true),
        };

        return ['id' => rawurldecode($id), 'action' => $action, 'asked' => $word];
    }

    /**
     * A server made: of the size, in the place and from the image given, an
     * SSH key and a first-start script with it.
     *
     * @return array<string, mixed>
     */
    private static function create(string $host, Connection $connection, StepContext $step): array
    {
        $name = trim($step->text('name')) ?: 'zyrenn-'.now()->format('ymd-His');
        $size = trim($step->text('size')) ?: throw new StepFailed('There is no size: the host\'s name for one, as its help says.');
        $region = trim($step->text('region')) ?: throw new StepFailed('There is no region: where the server is to be.');
        $image = trim($step->text('image')) ?: throw new StepFailed('There is no image: what it is to run.');
        $key = trim($step->text('ssh_key'));
        $startup = trim($step->text('cloud_init'));

        $made = match ($host) {
            'digitalocean' => self::ask($host, $connection, 'POST', '/droplets', array_filter([
                'name' => $name, 'size' => $size, 'region' => $region, 'image' => $image,
                'ssh_keys' => $key === '' ? null : [$key], 'user_data' => $startup ?: null, 'ipv6' => true,
            ]), sends: true)['droplet'] ?? [],
            'hetzner' => self::ask($host, $connection, 'POST', '/servers', array_filter([
                'name' => $name, 'server_type' => $size, 'location' => $region, 'image' => $image,
                'ssh_keys' => $key === '' ? null : [$key], 'user_data' => $startup ?: null,
            ]), sends: true)['server'] ?? [],
            'vultr' => self::ask($host, $connection, 'POST', '/instances', array_filter([
                'label' => $name, 'hostname' => $name, 'plan' => $size, 'region' => $region,
                ...ctype_digit($image) ? ['os_id' => (int) $image] : ['image_id' => $image],
                'sshkey_id' => $key === '' ? null : [$key], 'user_data' => $startup === '' ? null : base64_encode($startup), 'enable_ipv6' => true,
            ]), sends: true)['instance'] ?? [],
            default => self::ask($host, $connection, 'POST', '/linode/instances', array_filter([
                'label' => $name, 'type' => $size, 'region' => $region, 'image' => $image, 'booted' => true,
                'authorized_keys' => $key === '' ? null : [$key], 'root_pass' => bin2hex(random_bytes(16)).'!Aa1',
                'metadata' => $startup === '' ? null : ['user_data' => base64_encode($startup)],
            ]), sends: true),
        };

        return self::shown($host, (array) $made);
    }

    /**
     * A server as a step gives it out, alike from every host.
     *
     * @param  array<mixed>  $server
     * @return array<string, mixed>
     */
    private static function shown(string $host, array $server): array
    {
        [$ipv4, $ipv6, $status, $name, $size, $region] = match ($host) {
            'digitalocean' => [
                self::firstWhere($server['networks']['v4'] ?? [], 'type', 'public')['ip_address'] ?? null,
                self::firstWhere($server['networks']['v6'] ?? [], 'type', 'public')['ip_address'] ?? null,
                $server['status'] ?? null, $server['name'] ?? null, $server['size_slug'] ?? null, $server['region']['slug'] ?? null,
            ],
            'hetzner' => [
                $server['public_net']['ipv4']['ip'] ?? null,
                // Its network, a /64: the server's own address is in it
                isset($server['public_net']['ipv6']['ip']) ? explode('/', (string) $server['public_net']['ipv6']['ip'])[0] : null,
                $server['status'] ?? null, $server['name'] ?? null, $server['server_type']['name'] ?? null, $server['datacenter']['location']['name'] ?? null,
            ],
            'vultr' => [
                ($server['main_ip'] ?? '') === '0.0.0.0' ? null : ($server['main_ip'] ?? null), ($server['v6_main_ip'] ?? '') ?: null,
                $server['power_status'] ?? $server['status'] ?? null, $server['label'] ?? null, $server['plan'] ?? null, $server['region'] ?? null,
            ],
            default => [
                $server['ipv4'][0] ?? null, isset($server['ipv6']) ? explode('/', (string) $server['ipv6'])[0] : null,
                $server['status'] ?? null, $server['label'] ?? null, $server['type'] ?? null, $server['region'] ?? null,
            ],
        };

        return [
            'id' => isset($server['id']) ? (string) $server['id'] : null,
            'name' => $name,
            // As the host says it: active, running, off, stopped…
            'status' => $status,
            'running' => in_array($status, ['active', 'running'], true),
            'ip' => $ipv4,
            'ipv6' => $ipv6,
            'size' => $size,
            'region' => $region,
        ];
    }

    // --- DNS ---

    /**
     * A DNS name on the host's DNS pointed where it should: made where it is
     * missing, changed where it differs, left as it is where it is right. An
     * A record with nothing to point at points at this machine.
     *
     * @return array<string, mixed>
     */
    private static function point(string $host, Connection $connection, StepContext $step): array
    {
        $domain = strtolower(trim($step->text('domain'), '. ')) ?: strtolower(trim((string) ($connection->settings['domain'] ?? '')));
        $name = strtolower(trim($step->text('name'), '. '));

        if ($domain === '' || $name === '') {
            throw new StepFailed('There is no name or no domain: the full name, like home.example.com, and its domain, example.com.');
        }

        // The part of the name before its domain: home, or @ for the domain itself
        $sub = $name === $domain ? '@' : (str_ends_with($name, ".{$domain}") ? substr($name, 0, -strlen(".{$domain}")) : throw new StepFailed("{$name} is not in {$domain}."));
        $type = (string) ($step->setting('type') ?: 'A');
        $content = trim($step->text('content')) ?: ($type === 'A' ? PublicAddress::ipv4() : throw new StepFailed("There is nothing to point {$name} at."));
        $ttl = max(60, (int) ($step->setting('ttl') ?: 300));
        $d = rawurlencode($domain);

        [$found, $wanted, $write] = match ($host) {
            'digitalocean' => [
                array_map(fn (array $r) => ['id' => $r['id'], 'content' => $r['data'], 'ttl' => $r['ttl'] ?? null], (array) (self::ask($host, $connection, 'GET', "/domains/{$d}/records", ['type' => $type, 'name' => $name])['domain_records'] ?? [])),
                ['type' => $type, 'name' => $sub, 'data' => $content, 'ttl' => $ttl],
                fn (?string $id, array $body) => self::ask($host, $connection, $id === null ? 'POST' : 'PATCH', "/domains/{$d}/records".($id === null ? '' : "/{$id}"), $body, sends: true),
            ],
            'vultr' => [
                array_map(fn (array $r) => ['id' => $r['id'], 'content' => $r['data'], 'ttl' => $r['ttl'] ?? null], array_values(array_filter((array) (self::ask($host, $connection, 'GET', "/domains/{$d}/records", ['per_page' => 500])['records'] ?? []), fn ($r) => is_array($r) && ($r['type'] ?? '') === $type && ($r['name'] ?? '') === ($sub === '@' ? '' : $sub)))),
                ['type' => $type, 'name' => $sub === '@' ? '' : $sub, 'data' => $content, 'ttl' => $ttl],
                fn (?string $id, array $body) => self::ask($host, $connection, $id === null ? 'POST' : 'PATCH', "/domains/{$d}/records".($id === null ? '' : "/{$id}"), $body, sends: true),
            ],
            'linode' => self::linodeRecords($connection, $domain, $sub, $type, $content, $ttl),
            default => self::hetznerRecords($connection, $domain, $sub, $type, $content, $ttl),
        };

        $record = $found[0] ?? null;

        if ($record !== null && $record['content'] === $content && ($record['ttl'] === null || (int) $record['ttl'] === $ttl)) {
            return ['name' => $name, 'type' => $type, 'content' => $content, 'changed' => false, 'made' => false];
        }

        $write($record === null ? null : (string) $record['id'], $wanted);

        return ['name' => $name, 'type' => $type, 'content' => $content, 'changed' => true, 'made' => $record === null];
    }

    /**
     * Linode's records of a name, and how one is written: by the domain's
     * number, found by its name first.
     *
     * @return array{list<array{id: mixed, content: mixed, ttl: mixed}>, array<string, mixed>, \Closure(?string, array<string, mixed>): mixed}
     */
    private static function linodeRecords(Connection $connection, string $domain, string $sub, string $type, string $content, int $ttl): array
    {
        $zone = self::firstWhere(self::ask('linode', $connection, 'GET', '/domains', ['page_size' => 500])['data'] ?? [], 'domain', $domain)
            ?? throw new StepFailed("Linode has no domain {$domain} on this account.");
        $records = (array) (self::ask('linode', $connection, 'GET', "/domains/{$zone['id']}/records", ['page_size' => 500])['data'] ?? []);
        $name = $sub === '@' ? '' : $sub;

        return [
            array_values(array_map(fn (array $r) => ['id' => $r['id'], 'content' => $r['target'], 'ttl' => $r['ttl_sec'] ?? null], array_filter($records, fn ($r) => is_array($r) && ($r['type'] ?? '') === $type && ($r['name'] ?? '') === $name))),
            ['type' => $type, 'name' => $name, 'target' => $content, 'ttl_sec' => $ttl],
            fn (?string $id, array $body) => self::ask('linode', $connection, $id === null ? 'POST' : 'PUT', "/domains/{$zone['id']}/records".($id === null ? '' : "/{$id}"), $body, sends: true),
        ];
    }

    /**
     * Hetzner's record sets (its DNS is part of the Cloud API since 2026):
     * a set of a name and type, made or given its records.
     *
     * @return array{list<array{id: mixed, content: mixed, ttl: mixed}>, array<string, mixed>, \Closure(?string, array<string, mixed>): mixed}
     */
    private static function hetznerRecords(Connection $connection, string $domain, string $sub, string $type, string $content, int $ttl): array
    {
        $d = rawurlencode($domain);
        $set = self::ask('hetzner', $connection, 'GET', "/zones/{$d}/rrsets", ['name' => $sub, 'type' => $type])['rrsets'][0] ?? null;

        return [
            is_array($set) ? [['id' => "{$sub}/{$type}", 'content' => $set['records'][0]['value'] ?? null, 'ttl' => $set['ttl'] ?? null]] : [],
            ['name' => $sub, 'type' => $type, 'ttl' => $ttl, 'records' => [['value' => $type === 'TXT' ? '"'.trim($content, '"').'"' : $content]]],
            fn (?string $id, array $body) => $id === null
                ? self::ask('hetzner', $connection, 'POST', "/zones/{$d}/rrsets", $body, sends: true)
                : self::ask('hetzner', $connection, 'POST', "/zones/{$d}/rrsets/".rawurlencode($sub).'/'.rawurlencode($type).'/actions/set_records', ['records' => $body['records']], sends: true),
        ];
    }

    /**
     * The first of a list's records whose key is the value; none when none is.
     *
     * @return array<mixed>|null
     */
    private static function firstWhere(mixed $list, string $key, mixed $value): ?array
    {
        foreach ((array) $list as $one) {
            if (is_array($one) && ($one[$key] ?? null) === $value) {
                return $one;
            }
        }

        return null;
    }

    /**
     * What a host answers with, or why there is none worth having.
     *
     * @param  array<string, mixed>  $data  the query of a GET, else the body
     * @return array<mixed>
     *
     * @throws StepFailed
     */
    public static function ask(string $host, Connection $connection, string $method, string $path, array $data = [], bool $sends = false): array
    {
        $label = self::NAMES[$host];
        $request = self::http($host, $connection);

        try {
            $response = match ($method) {
                'GET' => $request->get(self::API[$host].$path, $data),
                'DELETE' => $request->delete(self::API[$host].$path),
                default => $request->send($method, self::API[$host].$path, ['json' => (object) $data]),
            };
        } catch (ConnectionException $e) {
            throw preg_match('/cURL error (6|7|35)\b/', $e->getMessage()) === 1 || ! $sends
                ? new StepFailed("Could not reach {$label}.", retryable: true)
                : new StepFailed("{$label} did not answer in time. It is not asked again unasked, since it may have done it already.");
        }

        if ($response->successful()) {
            $body = $response->json();

            return is_array($body) ? $body : [];
        }

        // Each says what is wrong in its own place
        $said = $response->json('message') ?? $response->json('error.message') ?? $response->json('error') ?? $response->json('errors.0.reason') ?? null;
        $said = is_string($said) ? $said : "nothing it could be read by ({$response->status()}).";

        throw match (true) {
            in_array($response->status(), [401, 403], true) => new StepFailed("{$label} refused the token: {$said}"),
            $response->status() === 404 => new StepFailed("{$label} has no such thing: {$said}"),
            $response->status() === 429 => new StepFailed("{$label} asked to slow down.", retryable: true, retryAfter: (int) ($response->header('Retry-After') ?: 60)),
            default => new StepFailed("{$label} said: {$said}", retryable: $response->serverError() && ! $sends),
        };
    }
}
