<?php

namespace App\Support\Workflow\Kinds;

use App\Support\Workflow\NodeTypes;
use App\Support\Workflow\Steps;

/**
 * Oracle Cloud's steps: servers listed, read, started and stopped, made.
 * Run by Steps\OracleCall.
 *
 * @phpstan-import-type NodeType from NodeTypes
 */
final class Oracle
{
    /**
     * @return list<NodeType>
     */
    public static function all(): array
    {
        $as = ['name' => 'connection', 'label' => 'Oracle Cloud', 'type' => 'connection', 'required' => true, 'services' => ['oracle']];
        $server = ['name' => 'server', 'label' => 'Server', 'type' => 'template', 'required' => true, 'placeholder' => '{{ item(node("servers").servers, 1).id }}', 'help' => 'Its OCID, ocid1.instance…'];
        $kind = fn (string $type, string $label, string $icon, string $description, array $settings, bool $sends = false) => Kind::of($type, Steps\OracleCall::class, $label, $icon, $description, [$as, ...array_values($settings)], $sends);

        return [
            $kind('oracle.servers', 'Oracle Cloud: servers', 'server', 'Lists the servers in the connection\'s compartment, each with its public address. Gives out servers -- each with its id, name, state, shape, ocpus, memory, domain, created, public_ip and private_ip -- and count.', [
                ['name' => 'state', 'label' => 'Only', 'type' => 'choice', 'required' => true, 'default' => 'any', 'options' => ['any' => 'All but those let go', 'running' => 'Running', 'stopped' => 'Stopped']],
                ['name' => 'addresses', 'label' => 'Their addresses', 'type' => 'choice', 'required' => true, 'default' => 'yes', 'options' => ['yes' => 'Asked for (two calls more a server)', 'no' => 'Left out']],
            ]),
            $kind('oracle.server', 'Oracle Cloud: read a server', 'server', 'Reads a server and its addresses. Gives out id, name, state, shape, ocpus, memory, domain, created, public_ip and private_ip.', [$server]),
            $kind('oracle.server_action', 'Oracle Cloud: start or stop a server', 'power', 'Starts, stops or restarts a server. Gives out the server, its state as Oracle has it just after, and action.', [
                $server,
                ['name' => 'action', 'label' => 'Do', 'type' => 'choice', 'required' => true, 'default' => 'START', 'options' => ['START' => 'Start', 'SOFTSTOP' => 'Stop, letting it shut down', 'STOP' => 'Stop at once', 'SOFTRESET' => 'Restart, letting it shut down', 'RESET' => 'Restart at once']],
            ], sends: true),
            $kind('oracle.server_create', 'Oracle Cloud: make a server', 'server-cog', 'Makes a server -- an Always Free one too: tried in each availability domain until one has room, and when none has, tried again in 10 minutes by itself. Gives out the server, and tried: the domains tried.', [
                ['name' => 'name', 'label' => 'Called', 'type' => 'template', 'required' => false, 'placeholder' => 'relay'],
                ['name' => 'shape', 'label' => 'Shape', 'type' => 'template', 'required' => true, 'default' => 'VM.Standard.A1.Flex', 'help' => 'VM.Standard.A1.Flex (ARM; free up to 4 OCPUs and 24 GB in all) or VM.Standard.E2.1.Micro (AMD; free, 1 GB).'],
                ['name' => 'ocpus', 'label' => 'OCPUs', 'type' => 'number', 'required' => false, 'default' => 1, 'help' => 'For a .Flex shape.'],
                ['name' => 'memory', 'label' => 'Memory', 'type' => 'number', 'required' => false, 'default' => 6, 'help' => 'GB, for a .Flex shape.'],
                ['name' => 'subnet', 'label' => 'Subnet', 'type' => 'template', 'required' => true, 'placeholder' => 'ocid1.subnet.oc1…', 'help' => 'Its OCID, from the network\'s page.'],
                ['name' => 'os', 'label' => 'System', 'type' => 'template', 'required' => false, 'default' => 'Canonical Ubuntu', 'help' => 'Its newest image for the shape is used.'],
                ['name' => 'os_version', 'label' => 'Version', 'type' => 'template', 'required' => false, 'default' => '24.04'],
                ['name' => 'image', 'label' => 'Image', 'type' => 'template', 'required' => false, 'help' => 'An image\'s OCID, in place of the system and version.'],
                ['name' => 'disk', 'label' => 'Disk', 'type' => 'number', 'required' => false, 'help' => 'GB. Empty, the image\'s own (about 47); free up to 200 in all.'],
                ['name' => 'ssh_key', 'label' => 'SSH public key', 'type' => 'template', 'required' => false, 'placeholder' => 'ssh-ed25519 AAAA…'],
                ['name' => 'cloud_init', 'label' => 'On first start', 'type' => 'template', 'required' => false, 'help' => 'A cloud-init script it runs once, to set itself up.'],
                ['name' => 'domain', 'label' => 'Availability domain', 'type' => 'template', 'required' => false, 'help' => 'Empty, each in turn until one has room.'],
                ['name' => 'public_ip', 'label' => 'Public address', 'type' => 'choice', 'required' => true, 'default' => 'yes', 'options' => ['yes' => 'Given one', 'no' => 'None']],
            ], sends: true),
        ];
    }
}
