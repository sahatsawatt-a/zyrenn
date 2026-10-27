<?php

namespace App\Support\Workflow\Steps;

use App\Models\Connection;
use App\Support\Connections\Services;
use App\Support\Workflow\References;
use Illuminate\Http\Client\ConnectionException;
use Illuminate\Http\Client\PendingRequest;
use Illuminate\Support\Facades\Http;

/**
 * Cloudflare's calls, each a kind of step of its own (ServiceKinds names
 * them; this runs them): a DNS name pointed where it should -- DDNS on a
 * domain of your own -- records listed and removed, the account's tunnels
 * and whether they are up, and the cache cleared.
 *
 * Signed in by an API token. Each answer says success, or the errors.
 */
final class CloudflareCall implements Step
{
    public const API = 'https://api.cloudflare.com/client/v4';

    public function run(StepContext $step): StepResult
    {
        $connection = References::connection($step->owner(), (string) $step->setting('connection'), [Services::CLOUDFLARE])
            ?? throw new StepFailed('Its connection is gone, or is not this workflow\'s.');

        return new StepResult(match ($step->node['type']) {
            'cloudflare.dns_point' => self::point($step, $connection),
            'cloudflare.dns_records' => self::records($step, $connection),
            'cloudflare.dns_remove' => self::remove($step, $connection),
            'cloudflare.tunnels' => self::tunnels($step, $connection),
            'cloudflare.purge' => self::purge($step, $connection),

            default => throw new StepFailed("This app doesn't know the Cloudflare step \"{$step->node['type']}\"."),
        });
    }

    /** A call signed in as the connection. */
    public static function http(Connection $connection): PendingRequest
    {
        $token = (string) $connection->secret('api_token');

        if ($token === '') {
            throw new StepFailed("\"{$connection->name}\" has no API token: give it one made on Cloudflare.");
        }

        return Http::timeout(30)->acceptJson()->withToken($token);
    }

    /**
     * A name pointed at what it should: created where it is missing,
     * changed where it differs, left as it is where it is already right.
     *
     * @return array<string, mixed>
     */
    private static function point(StepContext $step, Connection $connection): array
    {
        $name = self::name($step);
        $type = (string) ($step->setting('type') ?: 'A');
        $content = trim($step->text('content'));

        if ($content === '') {
            $content = match ($type) {
                'A' => PublicAddress::ipv4(),
                default => throw new StepFailed("There is nothing to point {$name} at: what the {$type} record says."),
            };
        }

        $proxied = $step->setting('proxied') === 'yes' && in_array($type, ['A', 'AAAA', 'CNAME'], true);
        $ttl = $proxied ? 1 : max(1, (int) ($step->setting('ttl') ?: 1));
        $zone = self::zone($connection, $name);
        $found = self::ask($connection, 'GET', "/zones/{$zone['id']}/dns_records", ['type' => $type, 'name' => $name]);
        $record = is_array($found[0] ?? null) ? $found[0] : null;
        $wanted = ['type' => $type, 'name' => $name, 'content' => $content, 'ttl' => $ttl, ...in_array($type, ['A', 'AAAA', 'CNAME'], true) ? ['proxied' => $proxied] : []];

        if ($record !== null && ($record['content'] ?? null) === $content && (bool) ($record['proxied'] ?? false) === $proxied && (int) ($record['ttl'] ?? 1) === $ttl) {
            return [...self::record($record), 'zone' => $zone['name'], 'changed' => false, 'made' => false];
        }

        $saved = $record === null
            ? self::ask($connection, 'POST', "/zones/{$zone['id']}/dns_records", $wanted)
            : self::ask($connection, 'PATCH', "/zones/{$zone['id']}/dns_records/{$record['id']}", $wanted);

        return [...self::record($saved), 'zone' => $zone['name'], 'changed' => true, 'made' => $record === null];
    }

    /**
     * @return array<string, mixed>
     */
    private static function records(StepContext $step, Connection $connection): array
    {
        $zone = self::zone($connection, trim($step->text('zone')) ?: (string) ($connection->settings['zone'] ?? ''));
        $type = (string) $step->setting('type');
        $name = trim($step->text('name'));
        $found = self::ask($connection, 'GET', "/zones/{$zone['id']}/dns_records", [
            'per_page' => 500,
            ...in_array($type, ['', 'any'], true) ? [] : ['type' => $type],
            ...$name === '' ? [] : ['name' => strtolower($name)],
        ]);
        $records = array_values(array_map(self::record(...), array_filter($found, is_array(...))));

        return ['zone' => $zone['name'], 'records' => $records, 'count' => count($records)];
    }

    /**
     * @return array<string, mixed>
     */
    private static function remove(StepContext $step, Connection $connection): array
    {
        $name = self::name($step);
        $type = (string) $step->setting('type');
        $zone = self::zone($connection, $name);
        $found = self::ask($connection, 'GET', "/zones/{$zone['id']}/dns_records", ['name' => $name, ...in_array($type, ['', 'any'], true) ? [] : ['type' => $type]]);
        $removed = [];

        foreach (array_filter($found, is_array(...)) as $record) {
            self::ask($connection, 'DELETE', "/zones/{$zone['id']}/dns_records/{$record['id']}");
            $removed[] = self::record($record);
        }

        return ['zone' => $zone['name'], 'removed' => $removed, 'count' => count($removed)];
    }

    /**
     * The account's tunnels, and whether each has a connector up now.
     *
     * @return array<string, mixed>
     */
    private static function tunnels(StepContext $step, Connection $connection): array
    {
        $account = (string) ($connection->settings['account_id'] ?? '');

        if ($account === '') {
            throw new StepFailed("\"{$connection->name}\" has no account ID: give it the one on Cloudflare's dashboard, for its tunnels.");
        }

        $name = trim($step->text('name'));
        $found = self::ask($connection, 'GET', "/accounts/{$account}/cfd_tunnel", ['is_deleted' => 'false', ...$name === '' ? [] : ['name' => $name]]);
        $tunnels = array_values(array_map(fn (array $tunnel) => [
            'id' => $tunnel['id'] ?? null,
            'name' => $tunnel['name'] ?? null,
            // healthy, degraded (some connectors down), down or inactive (never run)
            'status' => $tunnel['status'] ?? null,
            'up' => in_array($tunnel['status'] ?? null, ['healthy', 'degraded'], true),
            'connections' => count((array) ($tunnel['connections'] ?? [])),
            'created' => $tunnel['created_at'] ?? null,
        ], array_filter($found, is_array(...))));

        $down = array_values(array_filter($tunnels, fn (array $tunnel) => ! $tunnel['up']));

        return [
            'tunnels' => $tunnels,
            'count' => count($tunnels),
            'all_up' => $tunnels !== [] && $down === [],
            // Those not up, by name, for a message to say
            'down' => implode(', ', array_column($down, 'name')),
        ];
    }

    /**
     * @return array<string, mixed>
     */
    private static function purge(StepContext $step, Connection $connection): array
    {
        $zone = self::zone($connection, trim($step->text('zone')) ?: (string) ($connection->settings['zone'] ?? ''));
        $urls = SearchSteps::listed($step, 'urls');
        $everything = $step->setting('what') !== 'urls';

        if (! $everything && $urls === []) {
            throw new StepFailed('There are no addresses to clear from the cache.');
        }

        self::ask($connection, 'POST', "/zones/{$zone['id']}/purge_cache", $everything ? ['purge_everything' => true] : ['files' => array_slice($urls, 0, 30)]);

        return ['zone' => $zone['name'], 'everything' => $everything, 'urls' => $everything ? [] : array_slice($urls, 0, 30)];
    }

    /**
     * The zone a name is in: the longest of its endings Cloudflare has, so
     * home.example.co.th finds example.co.th.
     *
     * @return array{id: string, name: string}
     */
    private static function zone(Connection $connection, string $name): array
    {
        $name = strtolower(trim($name, '. '));

        if ($name === '') {
            throw new StepFailed("There is no domain: give the step one, or \"{$connection->name}\" a usual one.");
        }

        $labels = explode('.', $name);

        for ($at = 0; $at < count($labels) - 1; $at++) {
            $candidate = implode('.', array_slice($labels, $at));
            $found = self::ask($connection, 'GET', '/zones', ['name' => $candidate]);

            if (is_array($found[0] ?? null) && is_string($found[0]['id'] ?? null)) {
                return ['id' => $found[0]['id'], 'name' => (string) ($found[0]['name'] ?? $candidate)];
            }
        }

        throw new StepFailed("Cloudflare has no domain {$name} is in on this account, or the token can't see it.");
    }

    private static function name(StepContext $step): string
    {
        $name = strtolower(trim($step->text('name'), ". \n"));

        return $name !== '' ? $name : throw new StepFailed('There is no name: the full one, like home.example.com.');
    }

    /**
     * A record as a step gives it out.
     *
     * @param  array<mixed>  $record
     * @return array<string, mixed>
     */
    private static function record(array $record): array
    {
        return [
            'id' => $record['id'] ?? null,
            'type' => $record['type'] ?? null,
            'name' => $record['name'] ?? null,
            'content' => $record['content'] ?? null,
            'proxied' => (bool) ($record['proxied'] ?? false),
            'ttl' => $record['ttl'] ?? null,
        ];
    }

    /**
     * What Cloudflare answers with, its result -- or why there is none.
     *
     * @param  array<string, mixed>  $data  the query of a GET, else the body
     * @return array<mixed>
     *
     * @throws StepFailed
     */
    public static function ask(Connection $connection, string $method, string $path, array $data = []): array
    {
        $request = self::http($connection);

        try {
            $response = match ($method) {
                'GET' => $request->get(self::API.$path, $data),
                'DELETE' => $request->delete(self::API.$path),
                default => $request->send($method, self::API.$path, ['json' => $data]),
            };
        } catch (ConnectionException $e) {
            throw preg_match('/cURL error (6|7|35)\b/', $e->getMessage()) === 1 || $method === 'GET'
                ? new StepFailed('Could not reach Cloudflare.', retryable: true)
                : new StepFailed('Cloudflare did not answer in time. It is not asked again unasked, since it may have done it already.');
        }

        $said = $response->json('errors.0.message');

        if ($response->successful() && $response->json('success') !== false) {
            $result = $response->json('result');

            return is_array($result) ? $result : [];
        }

        throw match (true) {
            in_array($response->status(), [401, 403], true) => new StepFailed('Cloudflare refused the token'.(is_string($said) ? ": {$said}" : '.').' It needs the permission this asks for (Zone DNS edit, Cloudflare Tunnel read, Cache Purge).'),
            $response->status() === 429 => new StepFailed('Cloudflare asked to slow down.', retryable: true, retryAfter: 60),
            default => new StepFailed('Cloudflare said: '.(is_string($said) ? $said : "nothing it could be read by ({$response->status()}).")),
        };
    }
}
