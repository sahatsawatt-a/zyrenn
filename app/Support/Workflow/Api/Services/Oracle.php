<?php

namespace App\Support\Workflow\Api\Services;

use App\Models\Connection;
use App\Support\Workflow\Api\Fields;
use App\Support\Workflow\Api\Plain;
use App\Support\Workflow\Steps\OracleCall;
use Illuminate\Http\Client\PendingRequest;

/**
 * Oracle Cloud's API, one call to a step: servers and their actions,
 * images and shapes, networks, subnets and public addresses, availability
 * domains, the key's user -- each signed as OracleCall signs it. The
 * connection's region names the addresses, and its compartment is the one
 * a list looks in when the step names none.
 */
final class Oracle extends Plain
{
    private const DOCS = 'https://docs.oracle.com/en-us/iaas/api/#/en';

    public function name(): string
    {
        return 'oracle';
    }

    public function label(): string
    {
        return 'Oracle Cloud';
    }

    public function base(Connection $connection): string
    {
        return OracleCall::base($connection);
    }

    public function request(Connection $connection, array $endpoint): PendingRequest
    {
        return OracleCall::http($connection)->asJson();
    }

    public function fills(Connection $connection, array $endpoint): array
    {
        $listsIn = collect($endpoint['fields'] ?? [])->contains(fn (array $field) => $field['name'] === 'compartmentId' && $field['in'] === 'query');

        return [
            'path' => [
                'region' => (string) ($connection->settings['region'] ?? ''),
                'user_id' => (string) ($connection->settings['user'] ?? ''),
                'tenancy_id' => (string) ($connection->settings['tenancy'] ?? ''),
            ],
            ...$listsIn ? ['query' => ['compartmentId' => OracleCall::compartment($connection)]] : [],
        ];
    }

    public function endpoints(): array
    {
        $path = fn (string $name, string $label, array $more = []) => Fields::field($name, $label, 'path', ['required' => true, ...$more]);
        $query = fn (string $name, string $label, array $more = []) => Fields::field($name, $label, 'query', $more);
        $body = fn (string $name, string $label, array $more = []) => Fields::field($name, $label, 'body', $more);
        $op = fn (string $op, string $label, string $method, string $at, string $docs, array $fields = []) => Fields::endpoint($op, "Oracle Cloud API: {$label}", $method, $at, self::DOCS.$docs, $fields);
        $compartment = $query('compartmentId', 'Compartment OCID', ['help' => 'Empty, the connection\'s.']);
        $instance = $path('instanceId', 'Server OCID');
        $page = [$query('limit', 'At most', ['cast' => 'number']), $query('page', 'Page (from opc-next-page)')];
        $c = '/iaas/20160918/';
        $identity = 'https://identity.{region}.oci.oraclecloud.com/20160918';

        return [
            // Servers
            $op('instances_list', 'list servers', 'GET', '/instances', "{$c}Instance/ListInstances", [$compartment, $query('lifecycleState', 'State', ['options' => ['RUNNING' => 'Running', 'STOPPED' => 'Stopped', 'PROVISIONING' => 'Provisioning', 'TERMINATED' => 'Terminated']]), $query('displayName', 'Name'), ...$page]),
            $op('instance_get', 'get a server', 'GET', '/instances/{instanceId}', "{$c}Instance/GetInstance", [$instance]),
            $op('instance_action', 'start, stop or reset a server', 'POST', '/instances/{instanceId}', "{$c}Instance/InstanceAction", [$instance, $query('action', 'Action', ['required' => true, 'options' => ['START' => 'Start', 'STOP' => 'Stop', 'SOFTSTOP' => 'Soft stop', 'RESET' => 'Reset', 'SOFTRESET' => 'Soft reset']])]),
            $op('instance_launch', 'launch a server', 'POST', '/instances', "{$c}Instance/LaunchInstance", [
                $body('compartmentId', 'Compartment OCID', ['required' => true]),
                $body('availabilityDomain', 'Availability domain', ['required' => true]),
                $body('shape', 'Shape', ['required' => true, 'placeholder' => 'VM.Standard.A1.Flex']),
                $body('shapeConfig', 'Shape config', ['cast' => 'json', 'help' => '{"ocpus":1,"memoryInGBs":6}']),
                $body('sourceDetails', 'Source', ['required' => true, 'cast' => 'json', 'help' => '{"sourceType":"image","imageId":"ocid1.image…"}']),
                $body('createVnicDetails', 'Network card', ['required' => true, 'cast' => 'json', 'help' => '{"subnetId":"ocid1.subnet…","assignPublicIp":true}']),
                $body('displayName', 'Name'),
                $body('metadata', 'Metadata', ['cast' => 'json', 'help' => '{"ssh_authorized_keys":"ssh-ed25519 …","user_data":"base64 cloud-init"}']),
            ]),
            $op('instance_terminate', 'terminate a server', 'DELETE', '/instances/{instanceId}', "{$c}Instance/TerminateInstance", [$instance, $query('preserveBootVolume', 'Keep its disk', ['cast' => 'bool'])]),
            $op('vnic_attachments_list', 'list network card attachments', 'GET', '/vnicAttachments', "{$c}VnicAttachment/ListVnicAttachments", [$compartment, $query('instanceId', 'Server OCID'), ...$page]),
            $op('vnic_get', 'get a network card', 'GET', '/vnics/{vnicId}', "{$c}Vnic/GetVnic", [$path('vnicId', 'Network card OCID')]),
            // Images and shapes
            $op('images_list', 'list images', 'GET', '/images', "{$c}Image/ListImages", [$compartment, $query('operatingSystem', 'System', ['placeholder' => 'Canonical Ubuntu']), $query('operatingSystemVersion', 'Version', ['placeholder' => '24.04']), $query('shape', 'For shape'), $query('sortBy', 'Sort by', ['options' => ['TIMECREATED' => 'Made', 'DISPLAYNAME' => 'Name']]), $query('sortOrder', 'Order', ['options' => ['DESC' => 'Newest first', 'ASC' => 'Oldest first']]), ...$page]),
            $op('shapes_list', 'list shapes', 'GET', '/shapes', "{$c}Shape/ListShapes", [$compartment, $query('availabilityDomain', 'Availability domain'), ...$page]),
            // Networks
            $op('vcns_list', 'list networks', 'GET', '/vcns', "{$c}Vcn/ListVcns", [$compartment, ...$page]),
            $op('subnets_list', 'list subnets', 'GET', '/subnets', "{$c}Subnet/ListSubnets", [$compartment, $query('vcnId', 'Network OCID'), ...$page]),
            $op('public_ips_list', 'list public addresses', 'GET', '/publicIps', "{$c}PublicIp/ListPublicIps", [$compartment, $query('scope', 'Scope', ['required' => true, 'options' => ['REGION' => 'Region', 'AVAILABILITY_DOMAIN' => 'Availability domain'], 'default' => 'REGION']), $query('lifetime', 'Kept', ['options' => ['RESERVED' => 'Reserved', 'EPHEMERAL' => 'Ephemeral']]), ...$page]),
            $op('public_ip_create', 'reserve a public address', 'POST', '/publicIps', "{$c}PublicIp/CreatePublicIp", [$body('compartmentId', 'Compartment OCID', ['required' => true]), $body('lifetime', 'Kept', ['required' => true, 'options' => ['RESERVED' => 'Reserved', 'EPHEMERAL' => 'Ephemeral'], 'default' => 'RESERVED']), $body('privateIpId', 'For private address OCID'), $body('displayName', 'Name')]),
            // Identity: a whole address, in the region
            $op('availability_domains_list', 'list availability domains', 'GET', "{$identity}/availabilityDomains", '/identity/20160918/AvailabilityDomain/ListAvailabilityDomains', [$compartment]),
            $op('user_get', 'get the key\'s user', 'GET', "{$identity}/users/{user_id}", '/identity/20160918/User/GetUser'),
            $op('region_subscriptions_list', 'list subscribed regions', 'GET', "{$identity}/tenancies/{tenancy_id}/regionSubscriptions", '/identity/20160918/RegionSubscription/ListRegionSubscriptions'),
        ];
    }
}
