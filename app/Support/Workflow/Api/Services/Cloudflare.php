<?php

namespace App\Support\Workflow\Api\Services;

use App\Models\Connection;
use App\Support\Workflow\Api\Fields;
use App\Support\Workflow\Api\Plain;
use App\Support\Workflow\Steps\CloudflareCall;
use Illuminate\Http\Client\PendingRequest;

/**
 * Cloudflare's API, one call to a step: domains, DNS records, tunnels and
 * their connectors, the cache, the token -- signed in as CloudflareCall
 * signs in. The connection's account ID fills {account_id}.
 */
final class Cloudflare extends Plain
{
    private const DOCS = 'https://developers.cloudflare.com/api/resources';

    public function name(): string
    {
        return 'cloudflare';
    }

    public function label(): string
    {
        return 'Cloudflare';
    }

    public function base(Connection $connection): string
    {
        return CloudflareCall::API;
    }

    public function request(Connection $connection, array $endpoint): PendingRequest
    {
        return CloudflareCall::http($connection)->asJson();
    }

    public function fills(Connection $connection, array $endpoint): array
    {
        $account = (string) ($connection->settings['account_id'] ?? '');

        return $account === '' ? [] : ['path' => ['account_id' => $account]];
    }

    public function refusal(array $body): ?string
    {
        $said = $body['errors'][0]['message'] ?? null;

        return ($body['success'] ?? true) === false ? (is_string($said) ? $said : 'it did not succeed') : null;
    }

    public function endpoints(): array
    {
        $path = fn (string $name, string $label, array $more = []) => Fields::field($name, $label, 'path', ['required' => true, ...$more]);
        $query = fn (string $name, string $label, array $more = []) => Fields::field($name, $label, 'query', $more);
        $body = fn (string $name, string $label, array $more = []) => Fields::field($name, $label, 'body', $more);
        $op = fn (string $op, string $label, string $method, string $at, string $docs, array $fields = []) => Fields::endpoint($op, "Cloudflare API: {$label}", $method, $at, self::DOCS.$docs, $fields);
        $zone = $path('zone_id', 'Domain\'s zone ID');
        $record = $path('dns_record_id', 'Record ID');
        $tunnel = $path('tunnel_id', 'Tunnel ID');
        $page = [$query('page', 'Page', ['cast' => 'number']), $query('per_page', 'At most', ['cast' => 'number'])];
        $types = ['A' => 'A', 'AAAA' => 'AAAA', 'CNAME' => 'CNAME', 'TXT' => 'TXT', 'MX' => 'MX', 'NS' => 'NS', 'SRV' => 'SRV', 'CAA' => 'CAA'];
        $recordFields = fn (bool $required) => [
            $body('type', 'Type', ['required' => $required, 'options' => $types]),
            $body('name', 'Name', ['required' => $required, 'placeholder' => 'home.example.com']),
            $body('content', 'Content', ['required' => $required]),
            $body('ttl', 'TTL', ['cast' => 'number', 'help' => '1 for automatic.']),
            $body('proxied', 'Proxied', ['cast' => 'bool']),
            $body('comment', 'Comment'),
        ];
        $a = '/accounts/{account_id}';

        return [
            $op('token_verify', 'check the token', 'GET', '/user/tokens/verify', '/user/subresources/tokens/methods/verify/'),
            $op('accounts_list', 'list accounts', 'GET', '/accounts', '/accounts/methods/list/', $page),
            // Domains and DNS
            $op('zones_list', 'list domains', 'GET', '/zones', '/zones/methods/list/', [$query('name', 'Domain'), $query('status', 'Status'), ...$page]),
            $op('zone_get', 'get a domain', 'GET', '/zones/{zone_id}', '/zones/methods/get/', [$zone]),
            $op('dns_records_list', 'list DNS records', 'GET', '/zones/{zone_id}/dns_records', '/dns/subresources/records/methods/list/', [$zone, $query('type', 'Type', ['options' => $types]), $query('name', 'Name'), $query('content', 'Content'), ...$page]),
            $op('dns_record_get', 'get a DNS record', 'GET', '/zones/{zone_id}/dns_records/{dns_record_id}', '/dns/subresources/records/methods/get/', [$zone, $record]),
            $op('dns_record_create', 'create a DNS record', 'POST', '/zones/{zone_id}/dns_records', '/dns/subresources/records/methods/create/', [$zone, ...$recordFields(true)]),
            $op('dns_record_edit', 'change a DNS record', 'PATCH', '/zones/{zone_id}/dns_records/{dns_record_id}', '/dns/subresources/records/methods/edit/', [$zone, $record, ...$recordFields(false)]),
            $op('dns_record_delete', 'delete a DNS record', 'DELETE', '/zones/{zone_id}/dns_records/{dns_record_id}', '/dns/subresources/records/methods/delete/', [$zone, $record]),
            $op('cache_purge', 'purge the cache', 'POST', '/zones/{zone_id}/purge_cache', '/cache/methods/purge/', [$zone, $body('purge_everything', 'Everything', ['cast' => 'bool']), $body('files', 'Addresses', ['cast' => 'list']), $body('tags', 'Cache tags', ['cast' => 'list']), $body('prefixes', 'Prefixes', ['cast' => 'list'])]),
            // Tunnels
            $op('tunnels_list', 'list tunnels', 'GET', "{$a}/cfd_tunnel", '/zero_trust/subresources/tunnels/subresources/cloudflared/methods/list/', [$query('name', 'Name'), $query('is_deleted', 'Deleted ones', ['cast' => 'bool']), $query('status', 'Status', ['options' => ['inactive' => 'Inactive', 'degraded' => 'Degraded', 'healthy' => 'Healthy', 'down' => 'Down']]), ...$page]),
            $op('tunnel_get', 'get a tunnel', 'GET', "{$a}/cfd_tunnel/{tunnel_id}", '/zero_trust/subresources/tunnels/subresources/cloudflared/methods/get/', [$tunnel]),
            $op('tunnel_create', 'create a tunnel', 'POST', "{$a}/cfd_tunnel", '/zero_trust/subresources/tunnels/subresources/cloudflared/methods/create/', [$body('name', 'Name', ['required' => true]), $body('config_src', 'Configured', ['options' => ['cloudflare' => 'On Cloudflare', 'local' => 'Locally'], 'default' => 'cloudflare'])]),
            $op('tunnel_delete', 'delete a tunnel', 'DELETE', "{$a}/cfd_tunnel/{tunnel_id}", '/zero_trust/subresources/tunnels/subresources/cloudflared/methods/delete/', [$tunnel]),
            $op('tunnel_token', 'get a tunnel\'s token', 'GET', "{$a}/cfd_tunnel/{tunnel_id}/token", '/zero_trust/subresources/tunnels/subresources/cloudflared/subresources/token/methods/get/', [$tunnel]),
            $op('tunnel_connections', 'list a tunnel\'s connectors', 'GET', "{$a}/cfd_tunnel/{tunnel_id}/connections", '/zero_trust/subresources/tunnels/subresources/cloudflared/subresources/connections/methods/get/', [$tunnel]),
            $op('tunnel_config_get', 'get a tunnel\'s routes', 'GET', "{$a}/cfd_tunnel/{tunnel_id}/configurations", '/zero_trust/subresources/tunnels/subresources/cloudflared/subresources/configurations/methods/get/', [$tunnel]),
            $op('tunnel_config_put', 'set a tunnel\'s routes', 'PUT', "{$a}/cfd_tunnel/{tunnel_id}/configurations", '/zero_trust/subresources/tunnels/subresources/cloudflared/subresources/configurations/methods/update/', [$tunnel, $body('config', 'Routes', ['required' => true, 'cast' => 'json', 'help' => '{"ingress":[{"hostname":"app.example.com","service":"http://web:8080"},{"service":"http_status:404"}]}'])]),
        ];
    }
}
