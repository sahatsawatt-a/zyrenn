<?php

namespace App\Support\Workflow\Kinds;

use App\Support\Workflow\NodeTypes;
use App\Support\Workflow\Steps;

/**
 * Steps on the web: a webhook's answer, the machine's public address, and
 * any HTTP request.
 *
 * @phpstan-import-type NodeType from NodeTypes
 */
final class Web
{
    /**
     * @return list<NodeType>
     */
    public static function all(): array
    {
        return [
            [
                'type' => 'http.respond',
                'runs' => Steps\WebhookAnswer::class,
                'version' => 1,
                'label' => 'Answer the webhook',
                'group' => 'web',
                'icon' => 'reply',
                'description' => 'What a webhook set to answer "With what the run gives" sends back to its caller: a status and a body. A body that is a record or a list goes as JSON. Gives out status and body.',
                'trigger' => false,
                'inputs' => [NodeTypes::IN],
                'outputs' => [NodeTypes::OUT],
                'config' => [
                    ['name' => 'status', 'label' => 'Status', 'type' => 'number', 'required' => false, 'default' => 200],
                    ['name' => 'body', 'label' => 'Body', 'type' => 'template', 'required' => false, 'placeholder' => '{{ node("flows") }}', 'help' => 'Text, or a value worked out here: a record or a list goes as JSON.'],
                ],
            ],
            [
                'type' => 'http.public_ip',
                'runs' => Steps\PublicAddress::class,
                'version' => 1,
                'label' => 'Public address',
                'group' => 'web',
                'icon' => 'router',
                'description' => 'Asks the internet which address this machine is seen from: what a DDNS name is pointed at. Gives out ip and, when asked for, ipv6 (empty when the network has none). Behind a carrier\'s shared address (CGNAT) it is the carrier\'s, which the outside cannot reach this machine by.',
                'trigger' => false,
                'inputs' => [NodeTypes::IN],
                'outputs' => [NodeTypes::OUT],
                'config' => [
                    ['name' => 'ipv6', 'label' => 'IPv6 too', 'type' => 'choice', 'required' => true, 'default' => 'no', 'options' => ['no' => 'No', 'yes' => 'Yes, when there is one']],
                ],
            ],
            [
                'type' => 'http.request',
                'runs' => Steps\HttpRequest::class,
                'version' => 1,
                'label' => 'HTTP request',
                'group' => 'web',
                'icon' => 'globe',
                'description' => 'Calls an address on the internet and gives out status, headers and body. Never one inside this network.',
                'trigger' => false,
                'inputs' => [NodeTypes::IN],
                'outputs' => [NodeTypes::OUT],
                'config' => [
                    [
                        'name' => 'method',
                        'label' => 'Method',
                        'type' => 'choice',
                        'required' => true,
                        'default' => 'GET',
                        'options' => ['GET' => 'GET', 'POST' => 'POST', 'PUT' => 'PUT', 'PATCH' => 'PATCH', 'DELETE' => 'DELETE'],
                    ],
                    ['name' => 'url', 'label' => 'Address', 'type' => 'template', 'required' => true, 'placeholder' => 'https://api.example.com/orders/{{ trigger.id }}'],
                    ['name' => 'auth', 'label' => 'Key', 'type' => 'connection', 'required' => false, 'services' => ['http_header'], 'help' => 'Sent only to the address the key was saved for.'],
                    ['name' => 'query', 'label' => 'Query', 'type' => 'fields', 'required' => false, 'default' => []],
                    ['name' => 'headers', 'label' => 'Headers', 'type' => 'fields', 'required' => false, 'default' => []],
                    [
                        'name' => 'body_type',
                        'label' => 'Body',
                        'type' => 'choice',
                        'required' => true,
                        'default' => 'none',
                        'options' => ['none' => 'None', 'json' => 'JSON', 'form' => 'Form', 'text' => 'Text'],
                    ],
                    ['name' => 'body', 'label' => 'Body', 'type' => 'template', 'required' => false, 'placeholder' => '{{ input }}', 'help' => 'For JSON, a single {{ formula }} is sent as it is; for a form, a record.', 'when' => ['body_type' => true]],
                    [
                        'name' => 'errors',
                        'label' => 'An answer of 400 or more',
                        'type' => 'choice',
                        'required' => true,
                        'default' => 'fail',
                        'options' => ['fail' => 'Fails the step', 'continue' => 'Is given out like any other'],
                    ],
                    ['name' => 'timeout', 'label' => 'Waits for an answer', 'type' => 'number', 'required' => false, 'default' => 30, 'help' => 'Seconds, from 1 to '.Steps\HttpRequest::LONGEST_TIMEOUT.'.'],
                    [...Kind::UNSURE, 'help' => 'Only for a request that changes something (not GET), when its worker stops partway.'],
                ],
            ],
        ];
    }
}
