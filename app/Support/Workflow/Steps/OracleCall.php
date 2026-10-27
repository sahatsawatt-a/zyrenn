<?php

namespace App\Support\Workflow\Steps;

use App\Models\Connection;
use App\Support\Connections\Services;
use App\Support\Workflow\References;
use Illuminate\Http\Client\ConnectionException;
use Illuminate\Http\Client\PendingRequest;
use Illuminate\Support\Facades\Http;
use Psr\Http\Message\RequestInterface;

/**
 * Oracle Cloud's calls, each a kind of step of its own (ServiceKinds names
 * them; this runs them): the servers in a compartment with their public
 * addresses, one read, started, stopped or restarted, and one made -- an
 * Always Free one among them, tried in each availability domain in turn,
 * since those are often out of room.
 *
 * Every call is signed with the API key of the connection's user (Oracle's
 * HTTP signature, version 1): the key's fingerprint names it, its private
 * half signs the date, the address and, for a body, its digest.
 */
final class OracleCall implements Step
{
    /** Oracle's words when a domain has no room left for the shape asked. */
    private const NO_ROOM = 'Out of host capacity';

    public function run(StepContext $step): StepResult
    {
        $connection = References::connection($step->owner(), (string) $step->setting('connection'), [Services::ORACLE])
            ?? throw new StepFailed('Its connection is gone, or is not this workflow\'s.');

        return new StepResult(match ($step->node['type']) {
            'oracle.servers' => self::servers($step, $connection),
            'oracle.server' => self::server($step, $connection),
            'oracle.server_action' => self::action($step, $connection),
            'oracle.server_create' => self::create($step, $connection),

            default => throw new StepFailed("This app doesn't know the Oracle Cloud step \"{$step->node['type']}\"."),
        });
    }

    // --- Addresses and signing ---

    /** Where a service of Oracle's is, in the connection's region: iaas (compute and networks), identity. */
    public static function base(Connection $connection, string $service = 'iaas'): string
    {
        $region = trim((string) ($connection->settings['region'] ?? ''));

        if (preg_match('/^[a-z]{2}-[a-z]+-\d$/', $region) !== 1) {
            throw new StepFailed("\"{$connection->name}\" has no region like ap-singapore-1: the one its servers are in.");
        }

        return $service === 'identity'
            ? "https://identity.{$region}.oci.oraclecloud.com/20160918"
            : "https://iaas.{$region}.oraclecloud.com/20160918";
    }

    /** The compartment a step works in: the connection's, else the whole tenancy. */
    public static function compartment(Connection $connection): string
    {
        $compartment = trim((string) ($connection->settings['compartment'] ?? ''));

        return $compartment !== '' ? $compartment : trim((string) ($connection->settings['tenancy'] ?? ''));
    }

    /** A call signed as the connection's user, whatever it then asks. */
    public static function http(Connection $connection): PendingRequest
    {
        $tenancy = trim((string) ($connection->settings['tenancy'] ?? ''));
        $user = trim((string) ($connection->settings['user'] ?? ''));
        $fingerprint = trim((string) ($connection->settings['fingerprint'] ?? ''));
        $key = openssl_pkey_get_private(self::pem((string) $connection->secret('private_key')));

        if ($tenancy === '' || $user === '' || $fingerprint === '') {
            throw new StepFailed("\"{$connection->name}\" needs its tenancy and user OCIDs and the key's fingerprint, as Oracle's console shows them beside the API key.");
        }

        if ($key === false) {
            throw new StepFailed("\"{$connection->name}\"'s private key can't sign: give it the API key's private half as PEM, from -----BEGIN PRIVATE KEY----- to its END line.");
        }

        return Http::timeout(60)->acceptJson()->withRequestMiddleware(
            fn (RequestInterface $request) => self::signed($request, "{$tenancy}/{$user}/{$fingerprint}", $key),
        );
    }

    /**
     * A request with Oracle's signature on it: the date, the method and
     * address, the host -- and, where there is a body, its length, type and
     * SHA-256, so the body can't be changed on the way.
     */
    public static function signed(RequestInterface $request, string $keyId, \OpenSSLAsymmetricKey $key): RequestInterface
    {
        $request = $request->withHeader('date', gmdate('D, d M Y H:i:s').' GMT');
        $uri = $request->getUri();
        $target = strtolower($request->getMethod()).' '.$uri->getPath().($uri->getQuery() !== '' ? '?'.$uri->getQuery() : '');
        $headers = ['(request-target)', 'date', 'host'];
        $lines = ["(request-target): {$target}", 'date: '.$request->getHeaderLine('date'), 'host: '.$uri->getHost()];

        if (in_array($request->getMethod(), ['POST', 'PUT', 'PATCH'], true)) {
            $body = (string) $request->getBody();
            $request = $request
                ->withHeader('content-type', $request->getHeaderLine('content-type') ?: 'application/json')
                ->withHeader('content-length', (string) strlen($body))
                ->withHeader('x-content-sha256', base64_encode(hash('sha256', $body, true)));

            foreach (['content-length', 'content-type', 'x-content-sha256'] as $name) {
                $headers[] = $name;
                $lines[] = "{$name}: ".$request->getHeaderLine($name);
            }
        }

        openssl_sign(implode("\n", $lines), $signature, $key, OPENSSL_ALGO_SHA256);

        return $request->withHeader('authorization', sprintf(
            'Signature version="1",keyId="%s",algorithm="rsa-sha256",headers="%s",signature="%s"',
            $keyId,
            implode(' ', $headers),
            base64_encode($signature),
        ));
    }

    /**
     * A private key as PEM, even pasted onto one line: its BEGIN and END
     * lines put back round its body, 64 characters a line.
     */
    public static function pem(string $pasted): string
    {
        $pasted = trim($pasted);

        if (preg_match('/-----BEGIN ([A-Z ]+)-----(.+?)-----END \1-----/s', $pasted, $parts) !== 1) {
            return $pasted;
        }

        $body = (string) preg_replace('/\s+/', '', $parts[2]);

        return "-----BEGIN {$parts[1]}-----\n".chunk_split($body, 64, "\n")."-----END {$parts[1]}-----\n";
    }

    // --- Servers ---

    /**
     * @return array<string, mixed>
     */
    private static function servers(StepContext $step, Connection $connection): array
    {
        $found = self::ask($connection, 'GET', self::base($connection).'/instances', ['compartmentId' => self::compartment($connection), 'limit' => 100]);
        $state = (string) $step->setting('state');
        $servers = array_values(array_filter(
            array_filter($found, is_array(...)),
            fn (array $server) => in_array($state, ['', 'any'], true) ? ($server['lifecycleState'] ?? '') !== 'TERMINATED' : ($server['lifecycleState'] ?? '') === strtoupper($state),
        ));
        $withIps = $step->setting('addresses') !== 'no';

        $servers = array_map(fn (array $server) => [
            ...self::shown($server),
            ...$withIps && ($server['lifecycleState'] ?? '') === 'RUNNING' ? self::addresses($connection, $server) : ['public_ip' => null, 'private_ip' => null],
        ], $servers);

        return ['servers' => $servers, 'count' => count($servers)];
    }

    /**
     * @return array<string, mixed>
     */
    private static function server(StepContext $step, Connection $connection): array
    {
        $server = self::ask($connection, 'GET', self::base($connection).'/instances/'.rawurlencode(self::id($step)));

        return [...self::shown($server), ...self::addresses($connection, $server)];
    }

    /**
     * @return array<string, mixed>
     */
    private static function action(StepContext $step, Connection $connection): array
    {
        $action = strtoupper((string) ($step->setting('action') ?: 'START'));

        if (! in_array($action, ['START', 'STOP', 'SOFTSTOP', 'RESET', 'SOFTRESET'], true)) {
            throw new StepFailed("\"{$action}\" is not something a server can be told to do.");
        }

        $server = self::ask($connection, 'POST', self::base($connection).'/instances/'.rawurlencode(self::id($step)).'?action='.$action, []);

        return [...self::shown($server), 'action' => $action];
    }

    /**
     * A server made: in the availability domain given, or in each in turn
     * until one has room -- Always Free ARM servers are often out of it.
     *
     * @return array<string, mixed>
     */
    private static function create(StepContext $step, Connection $connection): array
    {
        $compartment = self::compartment($connection);
        $shape = trim($step->text('shape')) ?: 'VM.Standard.A1.Flex';
        $flexible = str_ends_with($shape, '.Flex');
        $subnet = trim($step->text('subnet')) ?: throw new StepFailed('There is no subnet to put it on: its OCID, from the network\'s page.');
        $image = trim($step->text('image')) ?: self::latestImage($connection, $compartment, $shape, trim($step->text('os')) ?: 'Canonical Ubuntu', trim($step->text('os_version')) ?: '24.04');
        $sshKey = trim($step->text('ssh_key'));
        $startup = trim($step->text('cloud_init'));
        $domains = array_filter([trim($step->text('domain'))]) ?: self::domains($connection);
        $body = [
            'compartmentId' => $compartment,
            'displayName' => trim($step->text('name')) ?: 'zyrenn-'.now()->format('ymd-His'),
            'shape' => $shape,
            ...$flexible ? ['shapeConfig' => ['ocpus' => (float) ($step->setting('ocpus') ?: 1), 'memoryInGBs' => (float) ($step->setting('memory') ?: 6)]] : [],
            'sourceDetails' => ['sourceType' => 'image', 'imageId' => $image, ...(int) $step->setting('disk') > 0 ? ['bootVolumeSizeInGBs' => (int) $step->setting('disk')] : []],
            'createVnicDetails' => ['subnetId' => $subnet, 'assignPublicIp' => $step->setting('public_ip') !== 'no'],
            'metadata' => array_filter([
                'ssh_authorized_keys' => $sshKey,
                'user_data' => $startup === '' ? '' : base64_encode($startup),
            ]),
        ];
        $full = [];

        foreach ($domains as $domain) {
            try {
                $server = self::ask($connection, 'POST', self::base($connection).'/instances', [...$body, 'availabilityDomain' => $domain], sends: true);

                return [...self::shown($server), 'tried' => [...$full, $domain]];
            } catch (StepFailed $e) {
                if (! str_contains($e->getMessage(), self::NO_ROOM)) {
                    throw $e;
                }

                $full[] = $domain;
            }
        }

        // Asked again later, by itself: room comes free as others let theirs go
        throw new StepFailed("Oracle has no room for a {$shape} in ".implode(', ', $full).' just now. Tried again in 10 minutes.', retryable: true, retryAfter: 600);
    }

    /**
     * The newest image of a system for a shape: Ubuntu 24.04 on ARM, say.
     */
    private static function latestImage(Connection $connection, string $compartment, string $shape, string $os, string $version): string
    {
        $images = self::ask($connection, 'GET', self::base($connection).'/images', [
            'compartmentId' => $compartment,
            'operatingSystem' => $os,
            'operatingSystemVersion' => $version,
            'shape' => $shape,
            'sortBy' => 'TIMECREATED',
            'sortOrder' => 'DESC',
            'limit' => 1,
        ]);

        return is_string($images[0]['id'] ?? null)
            ? $images[0]['id']
            : throw new StepFailed("Oracle has no {$os} {$version} image for a {$shape} here.");
    }

    /**
     * The tenancy's availability domains in the region.
     *
     * @return list<string>
     */
    private static function domains(Connection $connection): array
    {
        $domains = self::ask($connection, 'GET', self::base($connection, 'identity').'/availabilityDomains', ['compartmentId' => trim((string) ($connection->settings['tenancy'] ?? ''))]);
        $names = array_values(array_filter(array_map(fn ($domain) => is_array($domain) ? ($domain['name'] ?? null) : null, $domains), is_string(...)));

        return $names !== [] ? $names : throw new StepFailed('Oracle gave no availability domains for this region.');
    }

    /**
     * A server's public and private address: its first network card's.
     *
     * @param  array<mixed>  $server
     * @return array{public_ip: ?string, private_ip: ?string}
     */
    private static function addresses(Connection $connection, array $server): array
    {
        $attached = self::ask($connection, 'GET', self::base($connection).'/vnicAttachments', [
            'compartmentId' => (string) ($server['compartmentId'] ?? self::compartment($connection)),
            'instanceId' => (string) ($server['id'] ?? ''),
        ]);
        $vnic = collect($attached)->first(fn ($one) => is_array($one) && ($one['lifecycleState'] ?? '') === 'ATTACHED' && is_string($one['vnicId'] ?? null));

        if (! is_array($vnic)) {
            return ['public_ip' => null, 'private_ip' => null];
        }

        $card = self::ask($connection, 'GET', self::base($connection).'/vnics/'.rawurlencode((string) $vnic['vnicId']));

        return ['public_ip' => $card['publicIp'] ?? null, 'private_ip' => $card['privateIp'] ?? null];
    }

    /**
     * A server as a step gives it out.
     *
     * @param  array<mixed>  $server
     * @return array<string, mixed>
     */
    private static function shown(array $server): array
    {
        return [
            'id' => $server['id'] ?? null,
            'name' => $server['displayName'] ?? null,
            // PROVISIONING, RUNNING, STARTING, STOPPING, STOPPED, TERMINATING, TERMINATED
            'state' => $server['lifecycleState'] ?? null,
            'shape' => $server['shape'] ?? null,
            'ocpus' => $server['shapeConfig']['ocpus'] ?? null,
            'memory' => $server['shapeConfig']['memoryInGBs'] ?? null,
            'domain' => $server['availabilityDomain'] ?? null,
            'created' => $server['timeCreated'] ?? null,
        ];
    }

    private static function id(StepContext $step): string
    {
        $id = trim($step->text('server'));

        return str_starts_with($id, 'ocid1.instance.') ? $id : throw new StepFailed('There is no server: its OCID, ocid1.instance… (the servers step gives it as id).');
    }

    /**
     * What Oracle answers with, or why there is none worth having.
     *
     * @param  array<string, mixed>|null  $data  the query of a GET, else the body
     * @return array<mixed>
     *
     * @throws StepFailed
     */
    public static function ask(Connection $connection, string $method, string $url, ?array $data = null, bool $sends = false): array
    {
        $request = self::http($connection);

        try {
            $response = match ($method) {
                'GET' => $request->get($url, $data ?? []),
                'DELETE' => $request->delete($url),
                default => $request->send($method, $url, ['json' => (object) ($data ?? [])]),
            };
        } catch (ConnectionException $e) {
            throw preg_match('/cURL error (6|7|35)\b/', $e->getMessage()) === 1 || ! $sends
                ? new StepFailed('Could not reach Oracle Cloud.', retryable: true)
                : new StepFailed('Oracle Cloud did not answer in time. It is not asked again unasked, since it may have made it already.');
        }

        if ($response->successful()) {
            $body = $response->json();

            return is_array($body) ? $body : [];
        }

        $said = $response->json('message');
        $said = is_string($said) ? $said : "nothing it could be read by ({$response->status()}).";

        throw match (true) {
            $response->status() === 401 => new StepFailed("Oracle Cloud refused the API key: {$said} The fingerprint, the OCIDs and the private key have to be the same key's."),
            $response->status() === 404 => new StepFailed("Oracle Cloud has no such thing, or the key's user may not see it: {$said}"),
            $response->status() === 429 => new StepFailed('Oracle Cloud asked to slow down.', retryable: true, retryAfter: 60),
            default => new StepFailed("Oracle Cloud said: {$said}", retryable: $response->serverError() && ! $sends && ! str_contains($said, self::NO_ROOM)),
        };
    }
}
