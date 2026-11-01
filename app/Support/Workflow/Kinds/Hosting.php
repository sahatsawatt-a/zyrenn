<?php

namespace App\Support\Workflow\Kinds;

use App\Support\Workflow\NodeTypes;
use App\Support\Workflow\Steps;

/**
 * Servers by the hour -- DigitalOcean, Hetzner, Vultr, Linode -- each its
 * own group of steps that ask alike. Run by Steps\HostingCall.
 *
 * @phpstan-import-type NodeType from NodeTypes
 */
final class Hosting
{
    /**
     * Each host its own group of four steps that ask alike (HostingCall).
     *
     * @return list<NodeType>
     */
    public static function all(): array
    {
        // [host, its name, what it calls a server, a size, a region, an image]
        $hosts = [
            ['digitalocean', 'DigitalOcean', 'droplet', 's-1vcpu-1gb', 'sgp1', 'ubuntu-24-04-x64'],
            ['hetzner', 'Hetzner', 'server', 'cx22', 'fsn1', 'ubuntu-24.04'],
            ['vultr', 'Vultr', 'instance', 'vc2-1c-1gb', 'sgp', '2284'],
            ['linode', 'Linode', 'linode', 'g6-nanode-1', 'ap-south', 'linode/ubuntu24.04'],
        ];
        $kinds = [];

        foreach ($hosts as [$host, $label, $server, $size, $region, $image]) {
            $as = ['name' => 'connection', 'label' => $label, 'type' => 'connection', 'required' => true, 'services' => [$host]];
            $kind = fn (string $op, string $title, string $icon, string $description, array $settings, bool $sends = false) => Kind::of("{$host}.{$op}", Steps\HostingCall::class, "{$label}: {$title}", $icon, $description, [$as, ...array_values($settings)], $sends);

            $kinds[] = $kind('servers', "{$server}s", 'server', "Lists the account's {$server}s with their public addresses. Gives out servers -- each with its id, name, status, running, ip, ipv6, size and region -- count and names.", [
                ['name' => 'state', 'label' => 'Only', 'type' => 'choice', 'required' => true, 'default' => 'any', 'options' => ['any' => 'All of them', 'running' => 'Running', 'stopped' => 'Not running']],
            ]);
            $kinds[] = $kind('server_action', "start or stop a {$server}", 'power', "Starts, stops or restarts a {$server}. Gives out id, action and asked: the host's own word for it.", [
                ['name' => 'server', 'label' => ucfirst($server), 'type' => 'template', 'required' => true, 'placeholder' => '{{ item(node("servers").servers, 1).id }}', 'help' => 'Its id, as the servers step gives it.'],
                ['name' => 'action', 'label' => 'Do', 'type' => 'choice', 'required' => true, 'default' => 'reboot', 'options' => ['start' => 'Start', 'stop' => 'Stop, letting it shut down', 'off' => 'Stop at once', 'reboot' => 'Restart']],
            ], sends: true);
            $kinds[] = $kind('server_create', "make a {$server}", 'server-cog', "Makes a {$server}, paid by the hour while it is there. Gives out the server as the servers step does: its address may come a moment later.", [
                ['name' => 'name', 'label' => 'Called', 'type' => 'template', 'required' => false, 'placeholder' => 'relay'],
                ['name' => 'size', 'label' => 'Size', 'type' => 'template', 'required' => true, 'default' => $size, 'help' => "{$label}'s name for one; {$size} is about the smallest."],
                ['name' => 'region', 'label' => 'Region', 'type' => 'template', 'required' => true, 'default' => $region],
                ['name' => 'image', 'label' => 'Image', 'type' => 'template', 'required' => true, 'default' => $image],
                ['name' => 'ssh_key', 'label' => 'SSH key', 'type' => 'template', 'required' => false, 'help' => $host === 'linode' ? 'The public key itself.' : "A key's id or fingerprint, as {$label} keeps it."],
                ['name' => 'cloud_init', 'label' => 'On first start', 'type' => 'template', 'required' => false, 'help' => 'A cloud-init script it runs once, to set itself up.'],
            ], sends: true);
            $kinds[] = $kind('dns_point', 'point a DNS name', 'map-pin', "Points a DNS name on {$label}'s DNS where it should: made where it is missing, changed where it differs, left as it is where it is right -- DDNS on a domain of your own. An A record with nothing to point at points at this machine. Gives out name, type, content, changed and made.", [
                ['name' => 'name', 'label' => 'Name', 'type' => 'template', 'required' => true, 'placeholder' => 'home.example.com'],
                ['name' => 'domain', 'label' => 'Domain', 'type' => 'template', 'required' => false, 'placeholder' => 'example.com', 'help' => 'Empty, the connection\'s usual one.'],
                ['name' => 'type', 'label' => 'Record', 'type' => 'choice', 'required' => true, 'default' => 'A', 'options' => ['A' => 'A (IPv4)', 'AAAA' => 'AAAA (IPv6)', 'CNAME' => 'CNAME (another name)', 'TXT' => 'TXT (words)']],
                ['name' => 'content', 'label' => 'Points at', 'type' => 'template', 'required' => false, 'help' => 'Empty for an A record: this machine\'s public address.'],
                ['name' => 'ttl', 'label' => 'Kept for', 'type' => 'number', 'required' => false, 'default' => 300, 'help' => 'Seconds, 60 at least.'],
            ], sends: true);
        }

        return $kinds;
    }
}
