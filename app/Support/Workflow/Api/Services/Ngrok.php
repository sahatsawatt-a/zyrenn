<?php

namespace App\Support\Workflow\Api\Services;

use App\Models\Connection;
use App\Support\Workflow\Api\Fields;
use App\Support\Workflow\Api\Plain;
use App\Support\Workflow\Steps\TunnelCall;
use Illuminate\Http\Client\PendingRequest;

/**
 * ngrok's API, one call to a step: endpoints (cloud ones made and changed), tunnels, the agents' sessions (restarted, stopped, updated), reserved domains and addresses, authtokens and API keys -- with an API key and the version it speaks. How much has been sent is not among them: only the dashboard says.
 */
final class Ngrok extends Plain
{
    private const DOCS = 'https://ngrok.com/docs/api/resources/';

    public function name(): string
    {
        return 'ngrok';
    }

    public function label(): string
    {
        return 'ngrok';
    }

    public function base(Connection $connection): string
    {
        return TunnelCall::NGROK;
    }

    public function request(Connection $connection, array $endpoint): PendingRequest
    {
        return TunnelCall::ngrok($connection)->asJson();
    }

    public function endpoints(): array
    {
        $path = fn (string $name, string $label, array $more = []) => Fields::field($name, $label, 'path', ['required' => true, ...$more]);
        $query = fn (string $name, string $label, array $more = []) => Fields::field($name, $label, 'query', $more);
        $body = fn (string $name, string $label, array $more = []) => Fields::field($name, $label, 'body', $more);
        $op = fn (string $op, string $label, string $method, string $at, string $docs, array $fields = []) => Fields::endpoint($op, "ngrok API: {$label}", $method, $at, self::DOCS.$docs, $fields);

        return [
            $op('endpoints_list', 'list endpoints', 'GET', '/endpoints', 'endpoints/#list', [$query('limit', 'At most', ['cast' => 'number']), $query('before_id', 'Before')]),
            $op('endpoint_get', 'get an endpoint', 'GET', '/endpoints/{id}', 'endpoints/#get', [$path('id', 'Endpoint ID')]),
            $op('tunnels_list', 'list tunnels', 'GET', '/tunnels', 'tunnels/#list', [$query('limit', 'At most', ['cast' => 'number'])]),
            $op('tunnel_sessions_list', 'list tunnel sessions', 'GET', '/tunnel_sessions', 'tunnel-sessions/#list', [$query('limit', 'At most', ['cast' => 'number'])]),
            $op('reserved_domains_list', 'list reserved domains', 'GET', '/reserved_domains', 'reserved-domains/#list', [$query('limit', 'At most', ['cast' => 'number'])]),
            $op('reserved_addrs_list', 'list reserved addresses', 'GET', '/reserved_addrs', 'reserved-addrs/#list', [$query('limit', 'At most', ['cast' => 'number'])]),
            $op('endpoint_create', 'create a cloud endpoint', 'POST', '/endpoints', 'endpoints/#create', [$body('url', 'Address', ['required' => true, 'placeholder' => 'https://app.example.com']), $body('type', 'Type', ['required' => true, 'options' => ['cloud' => 'Cloud'], 'default' => 'cloud']), $body('traffic_policy', 'Traffic policy', ['required' => true, 'help' => 'YAML or JSON, as ngrok\'s docs write one.']), $body('description', 'Description'), $body('bindings', 'Bindings', ['cast' => 'list', 'help' => 'public, internal or kubernetes.'])]),
            $op('endpoint_update', 'change a cloud endpoint', 'PATCH', '/endpoints/{id}', 'endpoints/#update', [$path('id', 'Endpoint ID'), $body('url', 'Address'), $body('traffic_policy', 'Traffic policy'), $body('description', 'Description')]),
            $op('endpoint_delete', 'delete a cloud endpoint', 'DELETE', '/endpoints/{id}', 'endpoints/#delete', [$path('id', 'Endpoint ID')]),
            $op('tunnel_get', 'get a tunnel', 'GET', '/tunnels/{id}', 'tunnels/#get', [$path('id', 'Tunnel ID')]),
            $op('tunnel_session_get', 'get an agent session', 'GET', '/tunnel_sessions/{id}', 'tunnel-sessions/#get', [$path('id', 'Session ID')]),
            $op('tunnel_session_restart', 'restart an agent', 'POST', '/tunnel_sessions/{id}/restart', 'tunnel-sessions/#restart', [$path('id', 'Session ID')]),
            $op('tunnel_session_stop', 'stop an agent', 'POST', '/tunnel_sessions/{id}/stop', 'tunnel-sessions/#stop', [$path('id', 'Session ID')]),
            $op('tunnel_session_update', 'update an agent', 'POST', '/tunnel_sessions/{id}/update', 'tunnel-sessions/#update', [$path('id', 'Session ID')]),
            $op('reserved_domain_create', 'reserve a domain', 'POST', '/reserved_domains', 'reserved-domains/#create', [$body('domain', 'Domain', ['required' => true, 'placeholder' => 'app.example.com']), $body('description', 'Description')]),
            $op('reserved_domain_get', 'get a reserved domain', 'GET', '/reserved_domains/{id}', 'reserved-domains/#get', [$path('id', 'Domain ID')]),
            $op('reserved_domain_delete', 'release a reserved domain', 'DELETE', '/reserved_domains/{id}', 'reserved-domains/#delete', [$path('id', 'Domain ID')]),
            $op('reserved_addr_create', 'reserve a TCP address', 'POST', '/reserved_addrs', 'reserved-addrs/#create', [$body('description', 'Description')]),
            $op('reserved_addr_delete', 'release a TCP address', 'DELETE', '/reserved_addrs/{id}', 'reserved-addrs/#delete', [$path('id', 'Address ID')]),
            $op('credentials_list', 'list authtokens', 'GET', '/credentials', 'credentials/#list', [$query('limit', 'At most', ['cast' => 'number'])]),
            $op('credential_create', 'create an authtoken', 'POST', '/credentials', 'credentials/#create', [$body('description', 'Description'), $body('acl', 'Allowed', ['cast' => 'list', 'help' => 'Rules like bind:app.example.com.'])]),
            $op('credential_delete', 'delete an authtoken', 'DELETE', '/credentials/{id}', 'credentials/#delete', [$path('id', 'Authtoken ID')]),
            $op('api_keys_list', 'list API keys', 'GET', '/api_keys', 'api-keys/#list', [$query('limit', 'At most', ['cast' => 'number'])]),
        ];
    }
}
