<?php

namespace App\Support\Workflow\Steps;

use App\Models\Connection;
use App\Support\Connections\Services;
use App\Support\Workflow\References;
use Illuminate\Http\Client\ConnectionException;
use Illuminate\Http\Client\PendingRequest;
use Illuminate\Support\Facades\Http;

/**
 * Tailscale's calls, each a kind of step of its own (ServiceKinds names
 * them; this runs them): the tailnet's devices and whether they are on,
 * one let in or kept out, one taken away, and a key made for a new one to
 * join with.
 *
 * Signed in by an API access token, on the connection's tailnet ("-", the
 * token's own, unless it says).
 */
final class TailscaleCall implements Step
{
    public const API = 'https://api.tailscale.com/api/v2';

    public function run(StepContext $step): StepResult
    {
        $connection = References::connection($step->owner(), (string) $step->setting('connection'), [Services::TAILSCALE])
            ?? throw new StepFailed('Its connection is gone, or is not this workflow\'s.');

        return new StepResult(match ($step->node['type']) {
            'tailscale.devices' => self::devices($step, $connection),
            'tailscale.device_authorize' => self::authorize($step, $connection),
            'tailscale.device_remove' => self::remove($step, $connection),
            'tailscale.key_create' => self::key($step, $connection),

            default => throw new StepFailed("This app doesn't know the Tailscale step \"{$step->node['type']}\"."),
        });
    }

    /** A call signed in as the connection. */
    public static function http(Connection $connection): PendingRequest
    {
        $token = (string) $connection->secret('api_key');

        if ($token === '') {
            throw new StepFailed("\"{$connection->name}\" has no API access token: make one in Tailscale's admin console, under Settings, Keys.");
        }

        return Http::timeout(30)->acceptJson()->withToken($token);
    }

    /** The tailnet the connection works on: its own, or the token's ("-"). */
    public static function tailnet(Connection $connection): string
    {
        $tailnet = trim((string) ($connection->settings['tailnet'] ?? ''));

        return $tailnet !== '' ? $tailnet : '-';
    }

    /**
     * @return array<string, mixed>
     */
    private static function devices(StepContext $step, Connection $connection): array
    {
        $devices = array_map(self::device(...), self::all($connection));
        $only = $step->setting('only');
        $devices = array_values(array_filter($devices, fn (array $device) => match ($only) {
            'online' => $device['online'],
            'offline' => ! $device['online'],
            'waiting' => ! $device['authorized'],
            default => true,
        }));

        return ['devices' => $devices, 'count' => count($devices), 'names' => implode(', ', array_column($devices, 'name'))];
    }

    /**
     * @return array<string, mixed>
     */
    private static function authorize(StepContext $step, Connection $connection): array
    {
        $device = self::find($step, $connection);
        $let = $step->setting('do') !== 'out';
        self::ask($connection, 'POST', "/device/{$device['id']}/authorized", ['authorized' => $let]);

        return [...self::device($device), 'authorized' => $let];
    }

    /**
     * @return array<string, mixed>
     */
    private static function remove(StepContext $step, Connection $connection): array
    {
        $device = self::find($step, $connection);
        self::ask($connection, 'DELETE', "/device/{$device['id']}");

        return ['removed' => self::device($device)];
    }

    /**
     * A key a new device joins the tailnet with. It is given out in the
     * run, as Tailscale shows it once: a later step passes it on.
     *
     * @return array<string, mixed>
     */
    private static function key(StepContext $step, Connection $connection): array
    {
        $yes = fn (string $setting) => $step->setting($setting) === 'yes';
        $tags = array_map(
            fn (string $tag) => str_starts_with($tag, 'tag:') ? $tag : "tag:{$tag}",
            SearchSteps::listed($step, 'tags'),
        );
        $days = max(1, min(90, (int) ($step->setting('days') ?: 1)));
        $made = self::ask($connection, 'POST', '/tailnet/'.rawurlencode(self::tailnet($connection)).'/keys', [
            'capabilities' => ['devices' => ['create' => [
                'reusable' => $yes('reusable'),
                'ephemeral' => $yes('ephemeral'),
                'preauthorized' => $yes('preauthorized'),
                ...$tags === [] ? [] : ['tags' => $tags],
            ]]],
            'expirySeconds' => $days * 86400,
            'description' => mb_substr(trim($step->text('description')) ?: 'Made by a Zyrenn workflow', 0, 50),
        ]);

        return ['key' => $made['key'] ?? null, 'id' => $made['id'] ?? null, 'expires' => $made['expires'] ?? null, 'tags' => $tags];
    }

    /**
     * Every device on the tailnet, as Tailscale gives them.
     *
     * @return list<array<mixed>>
     */
    private static function all(Connection $connection): array
    {
        $answer = self::ask($connection, 'GET', '/tailnet/'.rawurlencode(self::tailnet($connection)).'/devices', ['fields' => 'all']);

        return array_values(array_filter((array) ($answer['devices'] ?? []), is_array(...)));
    }

    /**
     * The device a step names: by its id, its name or its host name.
     *
     * @return array<mixed>
     */
    private static function find(StepContext $step, Connection $connection): array
    {
        $named = strtolower(trim($step->text('device')));

        if ($named === '') {
            throw new StepFailed('There is no device: its name, or its id.');
        }

        foreach (self::all($connection) as $device) {
            $names = array_map(fn ($name) => strtolower((string) $name), [
                $device['id'] ?? '', $device['nodeId'] ?? '', $device['hostname'] ?? '', $device['name'] ?? '', explode('.', (string) ($device['name'] ?? ''))[0],
            ]);

            if (in_array($named, $names, true)) {
                return $device;
            }
        }

        throw new StepFailed("The tailnet has no device \"{$named}\".");
    }

    /**
     * A device as a step gives it out.
     *
     * @param  array<mixed>  $device
     * @return array<string, mixed>
     */
    private static function device(array $device): array
    {
        $addresses = array_values(array_filter((array) ($device['addresses'] ?? []), is_string(...)));

        return [
            'id' => $device['id'] ?? null,
            'name' => explode('.', (string) ($device['name'] ?? ''))[0],
            'full_name' => $device['name'] ?? null,
            'hostname' => $device['hostname'] ?? null,
            'os' => $device['os'] ?? null,
            'addresses' => $addresses,
            'ip' => array_values(array_filter($addresses, fn (string $ip) => filter_var($ip, FILTER_VALIDATE_IP, FILTER_FLAG_IPV4) !== false))[0] ?? null,
            // Connected to Tailscale now; older tailnets say only when it was last seen
            'online' => (bool) ($device['connectedToControl'] ?? (isset($device['lastSeen']) && strtotime((string) $device['lastSeen']) > time() - 300)),
            'last_seen' => $device['lastSeen'] ?? null,
            'authorized' => (bool) ($device['authorized'] ?? false),
            'key_expires' => ($device['keyExpiryDisabled'] ?? false) ? null : ($device['expires'] ?? null),
            'tags' => array_values((array) ($device['tags'] ?? [])),
            'update_available' => (bool) ($device['updateAvailable'] ?? false),
        ];
    }

    /**
     * What Tailscale answers with, or why there is none worth having.
     *
     * @param  array<string, mixed>  $data  the query of a GET, else the body
     * @return array<mixed>
     *
     * @throws StepFailed
     */
    private static function ask(Connection $connection, string $method, string $path, array $data = []): array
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
                ? new StepFailed('Could not reach Tailscale.', retryable: true)
                : new StepFailed('Tailscale did not answer in time. It is not asked again unasked, since it may have done it already.');
        }

        if ($response->successful()) {
            $body = $response->json();

            return is_array($body) ? $body : [];
        }

        $said = $response->json('message');

        throw match (true) {
            in_array($response->status(), [401, 403], true) => new StepFailed('Tailscale refused the token'.(is_string($said) ? ": {$said}" : '.')),
            $response->status() === 404 => new StepFailed('Tailscale has no such device or tailnet'.(is_string($said) ? ": {$said}" : '.')),
            $response->status() === 429 => new StepFailed('Tailscale asked to slow down.', retryable: true, retryAfter: 60),
            default => new StepFailed('Tailscale said: '.(is_string($said) ? $said : "nothing it could be read by ({$response->status()})."), retryable: $response->serverError() && $method === 'GET'),
        };
    }
}
