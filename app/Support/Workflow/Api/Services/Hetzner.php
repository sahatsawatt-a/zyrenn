<?php

namespace App\Support\Workflow\Api\Services;

use App\Models\Connection;
use App\Support\Workflow\Api\Fields;
use App\Support\Workflow\Api\Plain;
use App\Support\Workflow\Steps\HostingCall;
use Illuminate\Http\Client\PendingRequest;

/**
 * Hetzner Cloud's API, one call to a step: servers and their actions, server types, locations and images, DNS zones and record sets (part of the Cloud API since 2026) -- signed in as HostingCall signs in.
 */
final class Hetzner extends Plain
{
    private const DOCS = 'https://docs.hetzner.cloud/reference/cloud';

    public function name(): string
    {
        return 'hetzner';
    }

    public function label(): string
    {
        return 'Hetzner';
    }

    public function base(Connection $connection): string
    {
        return HostingCall::API['hetzner'];
    }

    public function request(Connection $connection, array $endpoint): PendingRequest
    {
        return HostingCall::http('hetzner', $connection)->asJson();
    }

    public function endpoints(): array
    {
        $path = fn (string $name, string $label, array $more = []) => Fields::field($name, $label, 'path', ['required' => true, ...$more]);
        $query = fn (string $name, string $label, array $more = []) => Fields::field($name, $label, 'query', $more);
        $body = fn (string $name, string $label, array $more = []) => Fields::field($name, $label, 'body', $more);
        $op = fn (string $op, string $label, string $method, string $at, string $docs, array $fields = []) => Fields::endpoint($op, "Hetzner API: {$label}", $method, $at, self::DOCS.$docs, $fields);

        return [
            $op('servers_list', 'list servers', 'GET', '/servers', '#servers-get-all-servers', [$query('name', 'Name'), $query('label_selector', 'Labels'), $query('status', 'Status'), $query('per_page', 'At most', ['cast' => 'number']), $query('page', 'Page', ['cast' => 'number'])]),
            $op('server_get', 'get a server', 'GET', '/servers/{id}', '#servers-get-a-server', [$path('id', 'Server ID')]),
            $op('server_create', 'create a server', 'POST', '/servers', '#servers-create-a-server', [$body('name', 'Name', ['required' => true]), $body('server_type', 'Type', ['required' => true, 'placeholder' => 'cx22']), $body('image', 'Image', ['required' => true, 'placeholder' => 'ubuntu-24.04']), $body('location', 'Location', ['placeholder' => 'fsn1']), $body('ssh_keys', 'SSH keys', ['cast' => 'list']), $body('user_data', 'User data'), $body('start_after_create', 'Start it', ['cast' => 'bool'])]),
            $op('server_delete', 'delete a server', 'DELETE', '/servers/{id}', '#servers-delete-a-server', [$path('id', 'Server ID')]),
            $op('server_action', 'power a server', 'POST', '/servers/{id}/actions/{action}', '#server-actions', [$path('id', 'Server ID'), $path('action', 'Action', ['options' => ['poweron' => 'Power on', 'shutdown' => 'Shut down', 'poweroff' => 'Power off', 'reboot' => 'Reboot', 'reset' => 'Reset']])]),
            $op('action_get', 'get an action', 'GET', '/actions/{id}', '#actions-get-an-action', [$path('id', 'Action ID')]),
            $op('server_types_list', 'list server types', 'GET', '/server_types', '#server-types-get-all-server-types'),
            $op('locations_list', 'list locations', 'GET', '/locations', '#locations-get-all-locations'),
            $op('images_list', 'list images', 'GET', '/images', '#images-get-all-images', [$query('type', 'Type', ['options' => ['system' => 'System', 'snapshot' => 'Snapshot', 'backup' => 'Backup', 'app' => 'App']])]),
            $op('zones_list', 'list DNS zones', 'GET', '/zones', '#zones-list-zones', [$query('name', 'Domain')]),
            $op('rrsets_list', 'list record sets', 'GET', '/zones/{zone}/rrsets', '#zone-rrsets-list-rrsets', [$path('zone', 'Zone (its name or ID)'), $query('name', 'Name'), $query('type', 'Type')]),
            $op('rrset_create', 'create a record set', 'POST', '/zones/{zone}/rrsets', '#zone-rrsets-create-an-rrset', [$path('zone', 'Zone (its name or ID)'), $body('name', 'Name', ['required' => true, 'help' => 'Within the zone: home, or @.']), $body('type', 'Type', ['required' => true]), $body('ttl', 'TTL', ['cast' => 'number']), $body('records', 'Records', ['required' => true, 'cast' => 'json', 'help' => '[{"value":"1.2.3.4"}]'])]),
            $op('rrset_set_records', 'set a record set\'s records', 'POST', '/zones/{zone}/rrsets/{name}/{type}/actions/set_records', '#zone-rrset-actions-set-records-of-an-rrset', [$path('zone', 'Zone (its name or ID)'), $path('name', 'Name'), $path('type', 'Type'), $body('records', 'Records', ['required' => true, 'cast' => 'json', 'help' => '[{"value":"1.2.3.4"}]'])]),
            $op('rrset_delete', 'delete a record set', 'DELETE', '/zones/{zone}/rrsets/{name}/{type}', '#zone-rrsets-delete-an-rrset', [$path('zone', 'Zone (its name or ID)'), $path('name', 'Name'), $path('type', 'Type')]),
        ];
    }
}
