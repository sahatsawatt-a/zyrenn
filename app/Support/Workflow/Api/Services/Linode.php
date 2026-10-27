<?php

namespace App\Support\Workflow\Api\Services;

use App\Models\Connection;
use App\Support\Workflow\Api\Fields;
use App\Support\Workflow\Api\Plain;
use App\Support\Workflow\Steps\HostingCall;
use Illuminate\Http\Client\PendingRequest;

/**
 * Linode's (Akamai's) API, one call to a step: Linodes and their power, types, regions and images, domains and their records -- signed in as HostingCall signs in.
 */
final class Linode extends Plain
{
    private const DOCS = 'https://techdocs.akamai.com/linode-api/reference/';

    public function name(): string
    {
        return 'linode';
    }

    public function label(): string
    {
        return 'Linode';
    }

    public function base(Connection $connection): string
    {
        return HostingCall::API['linode'];
    }

    public function request(Connection $connection, array $endpoint): PendingRequest
    {
        return HostingCall::http('linode', $connection)->asJson();
    }

    public function endpoints(): array
    {
        $path = fn (string $name, string $label, array $more = []) => Fields::field($name, $label, 'path', ['required' => true, ...$more]);
        $query = fn (string $name, string $label, array $more = []) => Fields::field($name, $label, 'query', $more);
        $body = fn (string $name, string $label, array $more = []) => Fields::field($name, $label, 'body', $more);
        $op = fn (string $op, string $label, string $method, string $at, string $docs, array $fields = []) => Fields::endpoint($op, "Linode API: {$label}", $method, $at, self::DOCS.$docs, $fields);

        return [
            $op('linodes_list', 'list Linodes', 'GET', '/linode/instances', 'get-linode-instances', [$query('page', 'Page', ['cast' => 'number']), $query('page_size', 'At most', ['cast' => 'number'])]),
            $op('linode_get', 'get a Linode', 'GET', '/linode/instances/{linodeId}', 'get-linode-instance', [$path('linodeId', 'Linode ID')]),
            $op('linode_create', 'create a Linode', 'POST', '/linode/instances', 'post-linode-instance', [$body('type', 'Type', ['required' => true, 'placeholder' => 'g6-nanode-1']), $body('region', 'Region', ['required' => true, 'placeholder' => 'ap-south']), $body('image', 'Image', ['placeholder' => 'linode/ubuntu24.04']), $body('label', 'Label'), $body('root_pass', 'Root password'), $body('authorized_keys', 'SSH keys', ['cast' => 'list']), $body('booted', 'Boot it', ['cast' => 'bool'])]),
            $op('linode_delete', 'delete a Linode', 'DELETE', '/linode/instances/{linodeId}', 'delete-linode-instance', [$path('linodeId', 'Linode ID')]),
            $op('linode_boot', 'boot a Linode', 'POST', '/linode/instances/{linodeId}/boot', 'post-boot-linode-instance', [$path('linodeId', 'Linode ID')]),
            $op('linode_shutdown', 'shut down a Linode', 'POST', '/linode/instances/{linodeId}/shutdown', 'post-shutdown-linode-instance', [$path('linodeId', 'Linode ID')]),
            $op('linode_reboot', 'reboot a Linode', 'POST', '/linode/instances/{linodeId}/reboot', 'post-reboot-linode-instance', [$path('linodeId', 'Linode ID')]),
            $op('types_list', 'list types', 'GET', '/linode/types', 'get-linode-types'),
            $op('regions_list', 'list regions', 'GET', '/regions', 'get-regions'),
            $op('images_list', 'list images', 'GET', '/images', 'get-images'),
            $op('domains_list', 'list domains', 'GET', '/domains', 'get-domains'),
            $op('records_list', 'list domain records', 'GET', '/domains/{domainId}/records', 'get-domain-records', [$path('domainId', 'Domain ID')]),
            $op('record_create', 'create a domain record', 'POST', '/domains/{domainId}/records', 'post-domain-record', [$path('domainId', 'Domain ID'), $body('type', 'Type', ['required' => true]), $body('name', 'Name', ['help' => 'Within the domain; empty for the domain itself.']), $body('target', 'Target', ['required' => true]), $body('ttl_sec', 'TTL', ['cast' => 'number'])]),
            $op('record_update', 'change a domain record', 'PUT', '/domains/{domainId}/records/{recordId}', 'put-domain-record', [$path('domainId', 'Domain ID'), $path('recordId', 'Record ID'), $body('name', 'Name'), $body('target', 'Target'), $body('ttl_sec', 'TTL', ['cast' => 'number'])]),
            $op('record_delete', 'delete a domain record', 'DELETE', '/domains/{domainId}/records/{recordId}', 'delete-domain-record', [$path('domainId', 'Domain ID'), $path('recordId', 'Record ID')]),
            $op('profile_get', 'get the profile', 'GET', '/profile', 'get-profile'),
        ];
    }
}
