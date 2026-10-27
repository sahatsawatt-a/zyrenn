<?php

namespace App\Support\Workflow\Api\Services;

use App\Models\Connection;
use App\Support\Workflow\Api\Fields;
use App\Support\Workflow\Api\Plain;
use App\Support\Workflow\Steps\HostingCall;
use Illuminate\Http\Client\PendingRequest;

/**
 * DigitalOcean's API, one call to a step: droplets and their actions, sizes, regions and images, domains and their records -- signed in as HostingCall signs in.
 */
final class DigitalOcean extends Plain
{
    private const DOCS = 'https://docs.digitalocean.com/reference/api/digitalocean/';

    public function name(): string
    {
        return 'digitalocean';
    }

    public function label(): string
    {
        return 'DigitalOcean';
    }

    public function base(Connection $connection): string
    {
        return HostingCall::API['digitalocean'];
    }

    public function request(Connection $connection, array $endpoint): PendingRequest
    {
        return HostingCall::http('digitalocean', $connection)->asJson();
    }

    public function endpoints(): array
    {
        $path = fn (string $name, string $label, array $more = []) => Fields::field($name, $label, 'path', ['required' => true, ...$more]);
        $query = fn (string $name, string $label, array $more = []) => Fields::field($name, $label, 'query', $more);
        $body = fn (string $name, string $label, array $more = []) => Fields::field($name, $label, 'body', $more);
        $op = fn (string $op, string $label, string $method, string $at, string $docs, array $fields = []) => Fields::endpoint($op, "DigitalOcean API: {$label}", $method, $at, self::DOCS.$docs, $fields);

        return [
            $op('droplets_list', 'list droplets', 'GET', '/droplets', '#tag/Droplets/operation/droplets_list', [$query('tag_name', 'Tag'), $query('name', 'Name'), $query('per_page', 'At most', ['cast' => 'number']), $query('page', 'Page', ['cast' => 'number'])]),
            $op('droplet_get', 'get a droplet', 'GET', '/droplets/{droplet_id}', '#tag/Droplets/operation/droplets_get', [$path('droplet_id', 'Droplet ID')]),
            $op('droplet_create', 'create a droplet', 'POST', '/droplets', '#tag/Droplets/operation/droplets_create', [$body('name', 'Name', ['required' => true]), $body('size', 'Size', ['required' => true, 'placeholder' => 's-1vcpu-1gb']), $body('image', 'Image', ['required' => true, 'placeholder' => 'ubuntu-24-04-x64']), $body('region', 'Region', ['placeholder' => 'sgp1']), $body('ssh_keys', 'SSH keys', ['cast' => 'list']), $body('user_data', 'User data'), $body('ipv6', 'IPv6', ['cast' => 'bool']), $body('tags', 'Tags', ['cast' => 'list'])]),
            $op('droplet_delete', 'delete a droplet', 'DELETE', '/droplets/{droplet_id}', '#tag/Droplets/operation/droplets_destroy', [$path('droplet_id', 'Droplet ID')]),
            $op('droplet_action', 'power a droplet', 'POST', '/droplets/{droplet_id}/actions', '#tag/Droplet-Actions/operation/dropletActions_post', [$path('droplet_id', 'Droplet ID'), $body('type', 'Action', ['required' => true, 'options' => ['power_on' => 'Power on', 'shutdown' => 'Shut down', 'power_off' => 'Power off', 'reboot' => 'Reboot', 'power_cycle' => 'Power cycle']])]),
            $op('action_get', 'get an action', 'GET', '/actions/{action_id}', '#tag/Actions/operation/actions_get', [$path('action_id', 'Action ID')]),
            $op('sizes_list', 'list sizes', 'GET', '/sizes', '#tag/Sizes/operation/sizes_list'),
            $op('regions_list', 'list regions', 'GET', '/regions', '#tag/Regions/operation/regions_list'),
            $op('images_list', 'list images', 'GET', '/images', '#tag/Images/operation/images_list', [$query('type', 'Type', ['options' => ['distribution' => 'Distribution', 'application' => 'Application']])]),
            $op('domains_list', 'list domains', 'GET', '/domains', '#tag/Domains/operation/domains_list'),
            $op('records_list', 'list domain records', 'GET', '/domains/{domain_name}/records', '#tag/Domain-Records/operation/domains_list_records', [$path('domain_name', 'Domain'), $query('name', 'Full name'), $query('type', 'Type')]),
            $op('record_create', 'create a domain record', 'POST', '/domains/{domain_name}/records', '#tag/Domain-Records/operation/domains_create_record', [$path('domain_name', 'Domain'), $body('type', 'Type', ['required' => true]), $body('name', 'Name', ['required' => true, 'help' => 'Within the domain: home, or @.']), $body('data', 'Data', ['required' => true]), $body('ttl', 'TTL', ['cast' => 'number'])]),
            $op('record_update', 'change a domain record', 'PATCH', '/domains/{domain_name}/records/{record_id}', '#tag/Domain-Records/operation/domains_patch_record', [$path('domain_name', 'Domain'), $path('record_id', 'Record ID'), $body('type', 'Type', ['required' => true]), $body('data', 'Data'), $body('ttl', 'TTL', ['cast' => 'number'])]),
            $op('record_delete', 'delete a domain record', 'DELETE', '/domains/{domain_name}/records/{record_id}', '#tag/Domain-Records/operation/domains_delete_record', [$path('domain_name', 'Domain'), $path('record_id', 'Record ID')]),
            $op('account_get', 'get the account', 'GET', '/account', '#tag/Account/operation/account_get'),
        ];
    }
}
