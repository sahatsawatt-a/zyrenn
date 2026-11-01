<?php

namespace App\Support\Workflow\Kinds;

use App\Support\Workflow\NodeTypes;
use App\Support\Workflow\Steps;

/**
 * Cloudflare's steps: DNS names, tunnels and the cache. Run by
 * Steps\CloudflareCall.
 *
 * @phpstan-import-type NodeType from NodeTypes
 */
final class Cloudflare
{
    /**
     * @return list<NodeType>
     */
    public static function all(): array
    {
        $as = ['name' => 'connection', 'label' => 'Cloudflare', 'type' => 'connection', 'required' => true, 'services' => ['cloudflare']];
        $name = ['name' => 'name', 'label' => 'Name', 'type' => 'template', 'required' => true, 'placeholder' => 'home.example.com', 'help' => 'The full name; its domain is found from it.'];
        $zone = ['name' => 'zone', 'label' => 'Domain', 'type' => 'template', 'required' => false, 'placeholder' => 'example.com', 'help' => 'Empty, the connection\'s usual one.'];
        $types = ['A' => 'A (IPv4)', 'AAAA' => 'AAAA (IPv6)', 'CNAME' => 'CNAME (another name)', 'TXT' => 'TXT (words)'];
        $kind = fn (string $type, string $label, string $icon, string $description, array $settings, bool $sends = false) => Kind::of($type, Steps\CloudflareCall::class, $label, $icon, $description, [$as, ...array_values($settings)], $sends);

        return [
            $kind('cloudflare.dns_point', 'Cloudflare: point a name', 'map-pin', 'Points a DNS name where it should: made where it is missing, changed where it differs, left as it is where it is right -- DDNS on a domain of your own. An A record with nothing to point at points at this machine\'s public address. Gives out id, name, type, content, proxied, zone, changed and made.', [
                $name,
                ['name' => 'type', 'label' => 'Record', 'type' => 'choice', 'required' => true, 'default' => 'A', 'options' => $types],
                ['name' => 'content', 'label' => 'Points at', 'type' => 'template', 'required' => false, 'placeholder' => '{{ node("address").ip }}', 'help' => 'An address, a name, or words for TXT. Empty for an A record: this machine\'s public address.'],
                ['name' => 'proxied', 'label' => 'Through Cloudflare', 'type' => 'choice', 'required' => true, 'default' => 'no', 'options' => ['no' => 'No: straight to the address', 'yes' => 'Yes: Cloudflare\'s proxy in front (hides the address)'], 'when' => ['type' => ['A', 'AAAA', 'CNAME']]],
                ['name' => 'ttl', 'label' => 'Kept for', 'type' => 'number', 'required' => false, 'default' => 1, 'help' => 'Seconds a lookup is kept, 60 at least; 1 for Cloudflare\'s own choice.'],
            ]),
            $kind('cloudflare.dns_records', 'Cloudflare: list DNS records', 'list', 'Lists a domain\'s DNS records. Gives out records -- each with its id, type, name, content, proxied and ttl -- zone and count.', [
                $zone,
                ['name' => 'type', 'label' => 'Of', 'type' => 'choice', 'required' => true, 'default' => 'any', 'options' => ['any' => 'Every kind', ...$types, 'MX' => 'MX (mail)']],
                [...$name, 'required' => false, 'help' => 'Only this name. Empty, every one.'],
            ]),
            $kind('cloudflare.dns_remove', 'Cloudflare: remove a DNS name', 'trash-2', 'Removes a name\'s DNS records: of one kind, or all of them. Gives out removed and count.', [
                $name,
                ['name' => 'type', 'label' => 'Which', 'type' => 'choice', 'required' => true, 'default' => 'any', 'options' => ['any' => 'All its records', ...$types]],
            ], sends: true),
            $kind('cloudflare.tunnels', 'Cloudflare: tunnels', 'cable', 'Lists the account\'s tunnels and whether each is up now -- a check that this machine is still reachable from outside. Gives out tunnels -- each with its id, name, status (healthy, degraded, down or inactive), up and connections -- count, all_up and down: the names of those not up.', [
                ['name' => 'name', 'label' => 'Tunnel', 'type' => 'template', 'required' => false, 'help' => 'Only this one, by its name. Empty, all.'],
            ]),
            $kind('cloudflare.purge', 'Cloudflare: clear the cache', 'refresh-ccw', 'Has Cloudflare forget what it keeps of a domain\'s pages and files, so the next visit fetches them fresh -- after a deploy. Gives out zone, everything and urls.', [
                $zone,
                ['name' => 'what', 'label' => 'What', 'type' => 'choice', 'required' => true, 'default' => 'everything', 'options' => ['everything' => 'Everything', 'urls' => 'These addresses']],
                ['name' => 'urls', 'label' => 'Addresses', 'type' => 'template', 'required' => false, 'placeholder' => 'https://example.com/app.js', 'help' => 'Up to 30, with commas between or one on a line.', 'when' => ['what' => 'urls']],
            ]),
        ];
    }
}
