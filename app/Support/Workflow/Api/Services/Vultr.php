<?php

namespace App\Support\Workflow\Api\Services;

use App\Models\Connection;
use App\Support\Workflow\Api\Fields;
use App\Support\Workflow\Api\Plain;
use App\Support\Workflow\Steps\HostingCall;
use Illuminate\Http\Client\PendingRequest;

/**
 * Vultr's API, one call to a step: instances and their power, plans, regions and systems, domains and their records -- signed in as HostingCall signs in.
 */
final class Vultr extends Plain
{
    private const DOCS = 'https://www.vultr.com/api/';

    public function name(): string
    {
        return 'vultr';
    }

    public function label(): string
    {
        return 'Vultr';
    }

    public function base(Connection $connection): string
    {
        return HostingCall::API['vultr'];
    }

    public function request(Connection $connection, array $endpoint): PendingRequest
    {
        return HostingCall::http('vultr', $connection)->asJson();
    }

    public function endpoints(): array
    {
        $path = fn (string $name, string $label, array $more = []) => Fields::field($name, $label, 'path', ['required' => true, ...$more]);
        $query = fn (string $name, string $label, array $more = []) => Fields::field($name, $label, 'query', $more);
        $body = fn (string $name, string $label, array $more = []) => Fields::field($name, $label, 'body', $more);
        $op = fn (string $op, string $label, string $method, string $at, string $docs, array $fields = []) => Fields::endpoint($op, "Vultr API: {$label}", $method, $at, self::DOCS.$docs, $fields);

        return [
            $op('instances_list', 'list instances', 'GET', '/instances', '#operation/list-instances', [$query('label', 'Label'), $query('per_page', 'At most', ['cast' => 'number'])]),
            $op('instance_get', 'get an instance', 'GET', '/instances/{instance_id}', '#operation/get-instance', [$path('instance_id', 'Instance ID')]),
            $op('instance_create', 'create an instance', 'POST', '/instances', '#operation/create-instance', [$body('region', 'Region', ['required' => true, 'placeholder' => 'sgp']), $body('plan', 'Plan', ['required' => true, 'placeholder' => 'vc2-1c-1gb']), $body('os_id', 'System ID', ['cast' => 'number']), $body('image_id', 'Image ID'), $body('label', 'Label'), $body('hostname', 'Host name'), $body('sshkey_id', 'SSH key IDs', ['cast' => 'list']), $body('user_data', 'User data, base64'), $body('enable_ipv6', 'IPv6', ['cast' => 'bool'])]),
            $op('instance_delete', 'delete an instance', 'DELETE', '/instances/{instance_id}', '#operation/delete-instance', [$path('instance_id', 'Instance ID')]),
            $op('instance_start', 'start an instance', 'POST', '/instances/{instance_id}/start', '#operation/start-instance', [$path('instance_id', 'Instance ID')]),
            $op('instance_halt', 'halt an instance', 'POST', '/instances/{instance_id}/halt', '#operation/halt-instance', [$path('instance_id', 'Instance ID')]),
            $op('instance_reboot', 'reboot an instance', 'POST', '/instances/{instance_id}/reboot', '#operation/reboot-instance', [$path('instance_id', 'Instance ID')]),
            $op('plans_list', 'list plans', 'GET', '/plans', '#operation/list-plans'),
            $op('regions_list', 'list regions', 'GET', '/regions', '#operation/list-regions'),
            $op('os_list', 'list systems', 'GET', '/os', '#operation/list-os'),
            $op('domains_list', 'list domains', 'GET', '/domains', '#operation/list-dns-domains'),
            $op('records_list', 'list domain records', 'GET', '/domains/{dns_domain}/records', '#operation/list-dns-domain-records', [$path('dns_domain', 'Domain')]),
            $op('record_create', 'create a domain record', 'POST', '/domains/{dns_domain}/records', '#operation/create-dns-domain-record', [$path('dns_domain', 'Domain'), $body('name', 'Name', ['required' => true, 'help' => 'Within the domain; empty for the domain itself.']), $body('type', 'Type', ['required' => true]), $body('data', 'Data', ['required' => true]), $body('ttl', 'TTL', ['cast' => 'number'])]),
            $op('record_update', 'change a domain record', 'PATCH', '/domains/{dns_domain}/records/{record_id}', '#operation/update-dns-domain-record', [$path('dns_domain', 'Domain'), $path('record_id', 'Record ID'), $body('name', 'Name'), $body('data', 'Data'), $body('ttl', 'TTL', ['cast' => 'number'])]),
            $op('record_delete', 'delete a domain record', 'DELETE', '/domains/{dns_domain}/records/{record_id}', '#operation/delete-dns-domain-record', [$path('dns_domain', 'Domain'), $path('record_id', 'Record ID')]),
            $op('account_get', 'get the account', 'GET', '/account', '#operation/get-account'),
        ];
    }
}
