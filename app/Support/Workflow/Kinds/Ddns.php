<?php

namespace App\Support\Workflow\Kinds;

use App\Support\Workflow\NodeTypes;
use App\Support\Workflow\Steps;

/**
 * Dynamic DNS: a name kept pointing at an address that moves, on DuckDNS,
 * No-IP and the others. Run by Steps\DdnsCall.
 *
 * @phpstan-import-type Setting from NodeTypes
 * @phpstan-import-type NodeType from NodeTypes
 */
final class Ddns
{
    /**
     * One step a call.
     *
     * @return list<NodeType>
     */
    public static function all(): array
    {
        $duck = ['name' => 'connection', 'label' => 'DuckDNS', 'type' => 'connection', 'required' => true, 'services' => ['duckdns']];
        $domains = ['name' => 'domains', 'label' => 'Names', 'type' => 'template', 'required' => false, 'placeholder' => 'myhome', 'help' => 'The part before .duckdns.org; several with commas between. Empty, the connection\'s usual ones.'];
        $ip = ['name' => 'ip', 'label' => 'IPv4 address', 'type' => 'template', 'required' => false, 'placeholder' => '{{ node("address").ip }}', 'help' => 'Empty, the address the call comes from: this machine\'s public one.'];
        $ipv6 = ['name' => 'ipv6', 'label' => 'IPv6 address', 'type' => 'template', 'required' => false, 'placeholder' => '{{ node("address").ipv6 }}', 'help' => 'Empty, none is sent.'];

        return [
            Kind::of('duckdns.update', Steps\DdnsCall::class, 'DuckDNS: point a name', 'map-pin', 'Points DuckDNS names at an address: the one given, or where the call comes from. Gives out names, ip and ipv6 as DuckDNS has them now, changed (false when they were already there) and reply, DuckDNS\'s own words.', [$duck, $domains, $ip, $ipv6]),
            Kind::of('duckdns.clear', Steps\DdnsCall::class, 'DuckDNS: clear a name', 'eraser', 'Takes a DuckDNS name\'s addresses away, so it points nowhere. Gives out names, changed and reply.', [$duck, $domains]),
            Kind::of('duckdns.txt', Steps\DdnsCall::class, 'DuckDNS: set a TXT record', 'file-key', 'Sets or clears the TXT record of DuckDNS names: what a certificate\'s DNS check (Let\'s Encrypt\'s) asks to find there. Gives out names, txt, changed and reply.', [
                $duck,
                $domains,
                ['name' => 'do', 'label' => 'Do', 'type' => 'choice', 'required' => true, 'default' => 'set', 'options' => ['set' => 'Set it', 'clear' => 'Clear it']],
                ['name' => 'txt', 'label' => 'TXT record', 'type' => 'template', 'required' => false, 'placeholder' => '{{ trigger.body.token }}', 'when' => ['do' => 'set']],
            ]),
            Kind::of('noip.update', Steps\DdnsCall::class, 'No-IP: point a name', 'map-pin', 'Points No-IP names at an address: the one given, or this machine\'s public one. A name already there is left alone unless told otherwise -- No-IP blocks a client that keeps sending the address it has. Gives out names, ip, changed, sent (false when nothing needed sending) and reply, No-IP\'s own words.', [
                ['name' => 'connection', 'label' => 'No-IP', 'type' => 'connection', 'required' => true, 'services' => ['noip']],
                ['name' => 'hostname', 'label' => 'Names', 'type' => 'template', 'required' => false, 'placeholder' => 'myhome.ddns.net', 'help' => 'Several with commas between. Empty, the connection\'s usual one.'],
                [...$ip, 'help' => 'Empty, this machine\'s public address, asked of ipify.'],
                $ipv6,
                ['name' => 'always', 'label' => 'When already there', 'type' => 'choice', 'required' => true, 'default' => 'no', 'options' => ['no' => 'Send nothing', 'yes' => 'Send it anyway'], 'help' => 'Whether a name is already there is told by looking it up. Sending again and again what No-IP has can get the name blocked.'],
            ]),
            ...self::others($ip, $ipv6),
        ];
    }

    /**
     * The other DDNS services' "point a name": each its own step, in its
     * own group, alike in what they ask.
     *
     * @param  Setting  $ip
     * @param  Setting  $ipv6
     * @return list<NodeType>
     */
    private static function others(array $ip, array $ipv6): array
    {
        $always = ['name' => 'always', 'label' => 'When already there', 'type' => 'choice', 'required' => true, 'default' => 'no', 'options' => ['no' => 'Send nothing', 'yes' => 'Send it anyway'], 'help' => 'Whether a name is already there is told by looking it up, so the service is not sent what it has.'];
        $hostname = fn (string $placeholder) => ['name' => 'hostname', 'label' => 'Names', 'type' => 'template', 'required' => false, 'placeholder' => $placeholder, 'help' => 'Several with commas between. Empty, the connection\'s usual one.'];
        $gives = ' Gives out names, ip, changed, sent (false when nothing needed sending) and reply, the service\'s own words.';
        $here = [...$ip, 'help' => 'Empty, this machine\'s public address, asked of ipify.'];
        // What each takes: [service, label, placeholder of a name (null: it is named by its token), IPv6 too]
        $services = [
            ['dynu', 'Dynu', 'myhome.freeddns.org', true],
            ['he', 'Hurricane Electric', 'home.example.com', true],
            ['dyndns', 'DynDNS', 'home.example.com', true],
            ['desec', 'deSEC', 'myhome.dedyn.io', true],
            ['dynv6', 'dynv6', 'myhome.dynv6.net', true],
            ['freedns', 'FreeDNS', null, false],
            ['namecheap', 'Namecheap', 'home.example.com', false],
            ['cloudns', 'ClouDNS', null, false],
        ];

        return array_values(array_map(fn (array $one) => Kind::of("{$one[0]}.update", Steps\DdnsCall::class, "{$one[1]}: point a name", 'map-pin', $one[2] === null
            ? "Points the {$one[1]} record its token or link is for at where the call comes from: this machine. Left alone when it is there already -- give the name in Names to have it looked up.{$gives}"
            : "Points {$one[1]} names at an address: the one given, or this machine's public one, unless they are there already.{$gives}", [
                ['name' => 'connection', 'label' => $one[1], 'type' => 'connection', 'required' => true, 'services' => [$one[0]]],
                $one[2] === null ? [...$hostname('home.mooo.com'), 'help' => 'Only to look it up first. Empty, it is always sent.'] : $hostname($one[2]),
                ...$one[2] === null ? [] : [$here],
                ...$one[3] ? [$ipv6] : [],
                $always,
            ]), $services));
    }
}
