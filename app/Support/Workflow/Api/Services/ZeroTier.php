<?php

namespace App\Support\Workflow\Api\Services;

use App\Models\Connection;
use App\Support\Workflow\Api\Fields;
use App\Support\Workflow\Api\Plain;
use App\Support\Workflow\Steps\TunnelCall;
use Illuminate\Http\Client\PendingRequest;

/**
 * ZeroTier Central's API, one call to a step: networks, their members, a member let in, renamed or taken off -- with a Central token. The connection's usual network fills {network_id}.
 */
final class ZeroTier extends Plain
{
    private const DOCS = 'https://docs.zerotier.com/api/central/v1/';

    public function name(): string
    {
        return 'zerotier';
    }

    public function label(): string
    {
        return 'ZeroTier';
    }

    public function base(Connection $connection): string
    {
        return TunnelCall::ZEROTIER;
    }

    public function request(Connection $connection, array $endpoint): PendingRequest
    {
        return TunnelCall::zerotier($connection)->asJson();
    }

    public function fills(Connection $connection, array $endpoint): array
    {
        $network = trim((string) ($connection->settings['network'] ?? ''));

        return $network === '' ? [] : ['path' => ['network_id' => $network]];
    }

    public function endpoints(): array
    {
        $path = fn (string $name, string $label, array $more = []) => Fields::field($name, $label, 'path', ['required' => true, ...$more]);
        $query = fn (string $name, string $label, array $more = []) => Fields::field($name, $label, 'query', $more);
        $body = fn (string $name, string $label, array $more = []) => Fields::field($name, $label, 'body', $more);
        $op = fn (string $op, string $label, string $method, string $at, string $docs, array $fields = []) => Fields::endpoint($op, "ZeroTier API: {$label}", $method, $at, self::DOCS.$docs, $fields);

        return [
            $op('networks_list', 'list networks', 'GET', '/network', '#tag/network/operation/getNetworkList'),
            $op('network_get', 'get a network', 'GET', '/network/{network_id}', '#tag/network/operation/getNetworkByID', [$path('network_id', 'Network ID', ['required' => false])]),
            $op('members_list', 'list members', 'GET', '/network/{network_id}/member', '#tag/network-member/operation/getNetworkMemberList', [$path('network_id', 'Network ID', ['required' => false])]),
            $op('member_get', 'get a member', 'GET', '/network/{network_id}/member/{member_id}', '#tag/network-member/operation/getNetworkMember', [$path('network_id', 'Network ID', ['required' => false]), $path('member_id', 'Member ID')]),
            $op('member_update', 'change a member', 'POST', '/network/{network_id}/member/{member_id}', '#tag/network-member/operation/updateNetworkMember', [$path('network_id', 'Network ID', ['required' => false]), $path('member_id', 'Member ID'), $body('name', 'Name'), $body('config.authorized', 'Authorized', ['cast' => 'bool'])]),
            $op('member_delete', 'remove a member', 'DELETE', '/network/{network_id}/member/{member_id}', '#tag/network-member/operation/deleteNetworkMember', [$path('network_id', 'Network ID', ['required' => false]), $path('member_id', 'Member ID')]),
        ];
    }
}
