<?php

namespace App\Support\Workflow\Steps;

use App\Models\Connection;
use App\Support\Workflow\References;
use Illuminate\Http\Client\ConnectionException;
use Illuminate\Http\Client\PendingRequest;
use Illuminate\Http\Client\Response;
use Illuminate\Support\Facades\Http;

/**
 * Ways in from outside, each its own group (ServiceKinds names them; this
 * runs them): ngrok's endpoints that are online now -- a check that this
 * machine's tunnel is up -- and a ZeroTier network's members, which wait to
 * be let in and which are online, one let in or kept out.
 *
 * ngrok says nothing by its API of how much has been sent: its monthly
 * allowance is only on its dashboard.
 */
final class TunnelCall implements Step
{
    public const NGROK = 'https://api.ngrok.com';

    public const ZEROTIER = 'https://api.zerotier.com/api/v1';

    public function run(StepContext $step): StepResult
    {
        $service = explode('.', $step->node['type'])[0];
        $connection = References::connection($step->owner(), (string) $step->setting('connection'), [$service])
            ?? throw new StepFailed('Its connection is gone, or is not this workflow\'s.');

        return new StepResult(match ($step->node['type']) {
            'ngrok.endpoints' => self::endpoints($connection, trim($step->text('url'))),
            'ngrok.agents' => self::agents($connection),
            'ngrok.agent_command' => self::command($connection, trim($step->text('session')), (string) ($step->setting('do') ?: 'restart')),
            'zerotier.members' => self::members($connection, $step),
            'zerotier.member_authorize' => self::authorize($connection, $step),

            default => throw new StepFailed("This app doesn't know the step \"{$step->node['type']}\"."),
        });
    }

    /** A call signed in as an ngrok API key: its own header, and the version it speaks. */
    public static function ngrok(Connection $connection): PendingRequest
    {
        return Http::timeout(30)->acceptJson()->withToken(self::key($connection, 'api_key', 'API key'))->withHeaders(['Ngrok-Version' => '2']);
    }

    /** A call signed in as a ZeroTier Central token. */
    public static function zerotier(Connection $connection): PendingRequest
    {
        return Http::timeout(30)->acceptJson()->withHeaders(['Authorization' => 'token '.self::key($connection, 'api_token', 'API token')]);
    }

    /** The network a ZeroTier step works on: its own, else the connection's. */
    public static function network(Connection $connection, string $given = ''): string
    {
        $network = trim($given) ?: trim((string) ($connection->settings['network'] ?? ''));

        return preg_match('/^[0-9a-f]{16}$/i', $network) === 1 ? strtolower($network) : throw new StepFailed('There is no network: its 16-character id, as ZeroTier Central shows it.');
    }

    /**
     * @return array<string, mixed>
     */
    private static function endpoints(Connection $connection, string $url): array
    {
        $found = self::ask('ngrok', fn () => self::ngrok($connection)->get(self::NGROK.'/endpoints', ['limit' => 100]));
        $endpoints = array_map(fn (array $one) => [
            'id' => $one['id'] ?? null,
            'url' => $one['public_url'] ?? $one['url'] ?? null,
            'type' => $one['type'] ?? null,
            'proto' => $one['proto'] ?? null,
            'to' => $one['upstream_url'] ?? $one['hostport'] ?? null,
        ], array_values(array_filter((array) ($found['endpoints'] ?? []), is_array(...))));
        $up = $url === '' ? $endpoints !== [] : in_array(rtrim($url, '/'), array_map(fn (array $one) => rtrim((string) $one['url'], '/'), $endpoints), true);

        return ['endpoints' => $endpoints, 'count' => count($endpoints), 'up' => $up];
    }

    /**
     * The agents connected to ngrok now -- this machine's tunnel among them.
     *
     * @return array<string, mixed>
     */
    private static function agents(Connection $connection): array
    {
        $found = self::ask('ngrok', fn () => self::ngrok($connection)->get(self::NGROK.'/tunnel_sessions', ['limit' => 100]));
        $agents = array_map(fn (array $one) => [
            'id' => $one['id'] ?? null,
            'version' => $one['agent_version'] ?? null,
            'os' => $one['os'] ?? null,
            'region' => $one['region'] ?? null,
            'ip' => $one['ip'] ?? null,
            'started' => $one['started_at'] ?? null,
            'authtoken' => $one['credential']['id'] ?? null,
        ], array_values(array_filter((array) ($found['tunnel_sessions'] ?? []), is_array(...))));

        return ['agents' => $agents, 'count' => count($agents), 'online' => $agents !== []];
    }

    /**
     * An agent told to restart, stop, or update itself to ngrok's newest.
     *
     * @return array<string, mixed>
     */
    private static function command(Connection $connection, string $session, string $do): array
    {
        if (! in_array($do, ['restart', 'stop', 'update'], true)) {
            throw new StepFailed("\"{$do}\" is not something an agent can be told.");
        }

        // None named: the one agent there is
        if ($session === '') {
            $agents = self::agents($connection)['agents'];
            $session = count($agents) === 1 ? (string) $agents[0]['id'] : throw new StepFailed($agents === [] ? 'No ngrok agent is online to tell.' : 'Several agents are online: say which, by its id.');
        }

        self::ask('ngrok', fn () => self::ngrok($connection)->withBody('{}', 'application/json')->post(self::NGROK.'/tunnel_sessions/'.rawurlencode($session)."/{$do}"));

        return ['session' => $session, 'done' => $do];
    }

    /**
     * @return array<string, mixed>
     */
    private static function members(Connection $connection, StepContext $step): array
    {
        $network = self::network($connection, $step->text('network'));
        $found = self::ask('ZeroTier', fn () => self::zerotier($connection)->get(self::ZEROTIER."/network/{$network}/member"));
        $members = array_map(fn (array $one) => [
            'id' => $one['nodeId'] ?? $one['config']['id'] ?? null,
            'name' => $one['name'] ?? '',
            'authorized' => (bool) ($one['config']['authorized'] ?? false),
            'ips' => array_values((array) ($one['config']['ipAssignments'] ?? [])),
            // ZeroTier says when it was last seen, in milliseconds
            'online' => is_numeric($one['lastSeen'] ?? null) && (int) $one['lastSeen'] / 1000 > time() - 300,
            'address' => $one['physicalAddress'] ?? null,
            'version' => $one['clientVersion'] ?? null,
        ], array_values(array_filter($found, is_array(...))));
        $only = $step->setting('only');
        $members = array_values(array_filter($members, fn (array $one) => match ($only) {
            'waiting' => ! $one['authorized'],
            'online' => $one['online'],
            default => true,
        }));

        return ['members' => $members, 'count' => count($members), 'names' => implode(', ', array_map(fn (array $one) => $one['name'] ?: $one['id'], $members))];
    }

    /**
     * @return array<string, mixed>
     */
    private static function authorize(Connection $connection, StepContext $step): array
    {
        $network = self::network($connection, $step->text('network'));
        $member = strtolower(trim($step->text('member')));

        if (preg_match('/^[0-9a-f]{10}$/', $member) !== 1) {
            throw new StepFailed('There is no member: its 10-character node id.');
        }

        $let = $step->setting('do') !== 'out';
        self::ask('ZeroTier', fn () => self::zerotier($connection)->post(self::ZEROTIER."/network/{$network}/member/{$member}", ['config' => ['authorized' => $let]]));

        return ['id' => $member, 'network' => $network, 'authorized' => $let];
    }

    private static function key(Connection $connection, string $name, string $what): string
    {
        $key = trim((string) $connection->secret($name));

        return $key !== '' ? $key : throw new StepFailed("\"{$connection->name}\" has no {$what}.");
    }

    /**
     * @param  callable(): Response  $call
     * @return array<mixed>
     */
    private static function ask(string $label, callable $call): array
    {
        try {
            $response = $call();
        } catch (ConnectionException) {
            throw new StepFailed("Could not reach {$label}.", retryable: true);
        }

        if ($response->successful()) {
            $body = $response->json();

            return is_array($body) ? $body : [];
        }

        $said = $response->json('msg') ?? $response->json('message') ?? null;

        throw match (true) {
            in_array($response->status(), [401, 403], true) => new StepFailed("{$label} refused the key".(is_string($said) ? ": {$said}" : '.')),
            $response->status() === 429 => new StepFailed("{$label} asked to slow down.", retryable: true, retryAfter: 60),
            default => new StepFailed("{$label} said: ".(is_string($said) ? $said : "nothing it could be read by ({$response->status()})."), retryable: $response->serverError()),
        };
    }
}
