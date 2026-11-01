<?php

namespace App\Support\Workflow\Kinds;

use App\Support\Workflow\NodeTypes;
use App\Support\Workflow\Steps;

/**
 * Ways in from outside: ngrok's tunnels and a ZeroTier network's
 * members. Run by Steps\TunnelCall.
 *
 * @phpstan-import-type NodeType from NodeTypes
 */
final class Tunnels
{
    /**
     * @return list<NodeType>
     */
    public static function all(): array
    {
        $network = ['name' => 'network', 'label' => 'Network', 'type' => 'template', 'required' => false, 'help' => 'Its 16-character id. Empty, the connection\'s usual one.'];
        $zerotier = ['name' => 'connection', 'label' => 'ZeroTier', 'type' => 'connection', 'required' => true, 'services' => ['zerotier']];

        return [
            Kind::of('ngrok.endpoints', Steps\TunnelCall::class, 'ngrok: endpoints online', 'cable', 'Lists the account\'s endpoints online now -- a check that a tunnel is up. Gives out endpoints -- each with its id, url, type, proto and to -- count, and up: whether the address asked for is among them (any, when none is asked). How much has been sent ngrok does not tell by its API.', [
                ['name' => 'connection', 'label' => 'ngrok', 'type' => 'connection', 'required' => true, 'services' => ['ngrok']],
                ['name' => 'url', 'label' => 'Address', 'type' => 'template', 'required' => false, 'placeholder' => 'https://my-app.ngrok-free.dev', 'help' => 'The one that should be up. Empty, any.'],
            ]),
            Kind::of('ngrok.agents', Steps\TunnelCall::class, 'ngrok: agents online', 'laptop', 'Lists the ngrok agents connected now -- this machine\'s tunnel among them. Gives out agents -- each with its id, version, os, region, ip, started and authtoken -- count, and online: whether any is.', [
                ['name' => 'connection', 'label' => 'ngrok', 'type' => 'connection', 'required' => true, 'services' => ['ngrok']],
            ]),
            Kind::of('ngrok.agent_command', Steps\TunnelCall::class, 'ngrok: restart an agent', 'refresh-ccw', 'Tells an agent to restart -- a stuck tunnel brought back -- to stop, or to update itself to ngrok\'s newest. Gives out session and done.', [
                ['name' => 'connection', 'label' => 'ngrok', 'type' => 'connection', 'required' => true, 'services' => ['ngrok']],
                ['name' => 'session', 'label' => 'Agent', 'type' => 'template', 'required' => false, 'placeholder' => '{{ item(node("agents").agents, 1).id }}', 'help' => 'Its session id. Empty, the one agent online.'],
                ['name' => 'do', 'label' => 'Do', 'type' => 'choice', 'required' => true, 'default' => 'restart', 'options' => ['restart' => 'Restart it', 'stop' => 'Stop it', 'update' => 'Update it']],
            ], sends: true),
            Kind::of('zerotier.members', Steps\TunnelCall::class, 'ZeroTier: members', 'laptop', 'Lists a network\'s members. Gives out members -- each with its id, name, authorized, ips, online, address and version -- count and names.', [
                $zerotier,
                $network,
                ['name' => 'only', 'label' => 'Only', 'type' => 'choice', 'required' => true, 'default' => 'all', 'options' => ['all' => 'All of them', 'waiting' => 'Those waiting to be let in', 'online' => 'Those online']],
            ]),
            Kind::of('zerotier.member_authorize', Steps\TunnelCall::class, 'ZeroTier: let a member in', 'shield-check', 'Lets a member that waits into the network, or keeps one out. Gives out id, network and authorized.', [
                $zerotier,
                $network,
                ['name' => 'member', 'label' => 'Member', 'type' => 'template', 'required' => true, 'placeholder' => '{{ item(node("members").members, 1).id }}', 'help' => 'Its 10-character node id.'],
                ['name' => 'do', 'label' => 'Do', 'type' => 'choice', 'required' => true, 'default' => 'in', 'options' => ['in' => 'Let it in', 'out' => 'Keep it out']],
            ]),
        ];
    }
}
