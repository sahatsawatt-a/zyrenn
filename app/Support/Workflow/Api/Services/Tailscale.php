<?php

namespace App\Support\Workflow\Api\Services;

use App\Models\Connection;
use App\Support\Workflow\Api\Fields;
use App\Support\Workflow\Api\Plain;
use App\Support\Workflow\Steps\TailscaleCall;
use Illuminate\Http\Client\PendingRequest;

/**
 * Tailscale's API, one call to a step: devices and their tags, routes and
 * keys, auth keys, the policy, DNS, users -- signed in as TailscaleCall
 * signs in. The connection's tailnet fills {tailnet}.
 */
final class Tailscale extends Plain
{
    private const DOCS = 'https://tailscale.com/api';

    public function name(): string
    {
        return 'tailscale';
    }

    public function label(): string
    {
        return 'Tailscale';
    }

    public function base(Connection $connection): string
    {
        return TailscaleCall::API;
    }

    public function request(Connection $connection, array $endpoint): PendingRequest
    {
        return TailscaleCall::http($connection)->asJson();
    }

    public function fills(Connection $connection, array $endpoint): array
    {
        return ['path' => ['tailnet' => TailscaleCall::tailnet($connection)]];
    }

    public function endpoints(): array
    {
        $path = fn (string $name, string $label, array $more = []) => Fields::field($name, $label, 'path', ['required' => true, ...$more]);
        $query = fn (string $name, string $label, array $more = []) => Fields::field($name, $label, 'query', $more);
        $body = fn (string $name, string $label, array $more = []) => Fields::field($name, $label, 'body', $more);
        $op = fn (string $op, string $label, string $method, string $at, string $docs, array $fields = []) => Fields::endpoint($op, "Tailscale API: {$label}", $method, $at, self::DOCS.$docs, $fields);
        $device = $path('deviceId', 'Device ID');
        $key = $path('keyId', 'Key ID');
        $t = '/tailnet/{tailnet}';

        return [
            // Devices
            $op('devices_list', 'list devices', 'GET', "{$t}/devices", '#tag/devices/get/tailnet/{tailnet}/devices', [$query('fields', 'Fields', ['options' => ['default' => 'Default', 'all' => 'All']])]),
            $op('device_get', 'get a device', 'GET', '/device/{deviceId}', '#tag/devices/get/device/{deviceId}', [$device, $query('fields', 'Fields', ['options' => ['default' => 'Default', 'all' => 'All']])]),
            $op('device_delete', 'delete a device', 'DELETE', '/device/{deviceId}', '#tag/devices/delete/device/{deviceId}', [$device]),
            $op('device_authorize', 'authorize a device', 'POST', '/device/{deviceId}/authorized', '#tag/devices/post/device/{deviceId}/authorized', [$device, $body('authorized', 'Authorized', ['required' => true, 'cast' => 'bool'])]),
            $op('device_name', 'rename a device', 'POST', '/device/{deviceId}/name', '#tag/devices/post/device/{deviceId}/name', [$device, $body('name', 'Name', ['required' => true])]),
            $op('device_tags', 'set a device\'s tags', 'POST', '/device/{deviceId}/tags', '#tag/devices/post/device/{deviceId}/tags', [$device, $body('tags', 'Tags', ['required' => true, 'cast' => 'list', 'help' => 'Each as tag:name.'])]),
            $op('device_key', 'set a device\'s key expiry', 'POST', '/device/{deviceId}/key', '#tag/devices/post/device/{deviceId}/key', [$device, $body('keyExpiryDisabled', 'Never expire', ['required' => true, 'cast' => 'bool'])]),
            $op('device_routes_get', 'get a device\'s routes', 'GET', '/device/{deviceId}/routes', '#tag/devices/get/device/{deviceId}/routes', [$device]),
            $op('device_routes_set', 'set a device\'s routes', 'POST', '/device/{deviceId}/routes', '#tag/devices/post/device/{deviceId}/routes', [$device, $body('routes', 'Routes', ['required' => true, 'cast' => 'list', 'placeholder' => '10.0.0.0/16, 0.0.0.0/0'])]),
            // Keys
            $op('keys_list', 'list keys', 'GET', "{$t}/keys", '#tag/keys/get/tailnet/{tailnet}/keys'),
            $op('key_create', 'create a key', 'POST', "{$t}/keys", '#tag/keys/post/tailnet/{tailnet}/keys', [$body('capabilities', 'Capabilities', ['required' => true, 'cast' => 'json', 'help' => '{"devices":{"create":{"reusable":false,"ephemeral":false,"preauthorized":true,"tags":["tag:server"]}}}']), $body('expirySeconds', 'Lasts, seconds', ['cast' => 'number']), $body('description', 'Description')]),
            $op('key_get', 'get a key', 'GET', "{$t}/keys/{keyId}", '#tag/keys/get/tailnet/{tailnet}/keys/{keyId}', [$key]),
            $op('key_delete', 'delete a key', 'DELETE', "{$t}/keys/{keyId}", '#tag/keys/delete/tailnet/{tailnet}/keys/{keyId}', [$key]),
            // Tailnet
            $op('policy_get', 'get the policy file', 'GET', "{$t}/acl", '#tag/policyfile/get/tailnet/{tailnet}/acl'),
            $op('dns_nameservers_get', 'get DNS nameservers', 'GET', "{$t}/dns/nameservers", '#tag/dns/get/tailnet/{tailnet}/dns/nameservers'),
            $op('dns_preferences_get', 'get DNS preferences', 'GET', "{$t}/dns/preferences", '#tag/dns/get/tailnet/{tailnet}/dns/preferences'),
            $op('users_list', 'list users', 'GET', "{$t}/users", '#tag/users/get/tailnet/{tailnet}/users'),
        ];
    }
}
