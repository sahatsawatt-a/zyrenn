<?php

namespace App\Support\Workflow\Kinds;

use App\Support\Workflow\NodeTypes;
use App\Support\Workflow\Steps;

/**
 * Tailscale's steps: a network's devices and its keys. Run by
 * Steps\TailscaleCall.
 *
 * @phpstan-import-type NodeType from NodeTypes
 */
final class Tailscale
{
    /**
     * @return list<NodeType>
     */
    public static function all(): array
    {
        $as = ['name' => 'connection', 'label' => 'Tailscale', 'type' => 'connection', 'required' => true, 'services' => ['tailscale']];
        $device = ['name' => 'device', 'label' => 'Device', 'type' => 'template', 'required' => true, 'placeholder' => 'my-laptop', 'help' => 'Its name, host name or id.'];
        $yes = fn (string $name, string $label, string $default, string $help) => ['name' => $name, 'label' => $label, 'type' => 'choice', 'required' => true, 'default' => $default, 'options' => ['no' => 'No', 'yes' => 'Yes'], 'help' => $help];
        $kind = fn (string $type, string $label, string $icon, string $description, array $settings, bool $sends = false) => Kind::of($type, Steps\TailscaleCall::class, $label, $icon, $description, [$as, ...array_values($settings)], $sends);

        return [
            $kind('tailscale.devices', 'Tailscale: devices', 'laptop', 'Lists the tailnet\'s devices. Gives out devices -- each with its id, name, hostname, os, ip and addresses, online, last_seen, authorized, key_expires, tags and update_available -- count, and names: their names with commas between.', [
                ['name' => 'only', 'label' => 'Only', 'type' => 'choice', 'required' => true, 'default' => 'all', 'options' => ['all' => 'All of them', 'online' => 'Those on now', 'offline' => 'Those off', 'waiting' => 'Those waiting to be let in']],
            ]),
            $kind('tailscale.device_authorize', 'Tailscale: let a device in', 'shield-check', 'Lets a device that waits for approval into the tailnet, or keeps one out. Gives out the device.', [
                $device,
                ['name' => 'do', 'label' => 'Do', 'type' => 'choice', 'required' => true, 'default' => 'in', 'options' => ['in' => 'Let it in', 'out' => 'Keep it out']],
            ]),
            $kind('tailscale.device_remove', 'Tailscale: remove a device', 'trash-2', 'Takes a device off the tailnet; it has to sign in again to come back. Gives out removed.', [$device], sends: true),
            $kind('tailscale.key_create', 'Tailscale: make an auth key', 'key-round', 'Makes a key a new device joins the tailnet with -- a server set up by a workflow, say. The key is given out in the run, as Tailscale shows it once: give it on at once, and keep the run to yourself. Gives out key, id, expires and tags.', [
                $yes('reusable', 'More than once', 'no', 'Whether several devices may join with it.'),
                $yes('ephemeral', 'Gone when off', 'no', 'Whether a device that joins with it is removed once it goes offline: for short-lived servers.'),
                $yes('preauthorized', 'Let in at once', 'yes', 'Whether a device that joins with it needs no approval.'),
                ['name' => 'tags', 'label' => 'Tags', 'type' => 'template', 'required' => false, 'placeholder' => 'server', 'help' => 'Tags its devices get, with commas between; each has to be in the tailnet\'s policy.'],
                ['name' => 'days', 'label' => 'Lasts', 'type' => 'number', 'required' => false, 'default' => 1, 'help' => 'Days, 1 to 90.'],
                ['name' => 'description', 'label' => 'Called', 'type' => 'template', 'required' => false, 'placeholder' => 'Relay server'],
            ]),
        ];
    }
}
