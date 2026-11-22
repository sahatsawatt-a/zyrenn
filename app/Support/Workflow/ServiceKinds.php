<?php

namespace App\Support\Workflow;

/**
 * The kinds of step that are one call to a service each -- SerpApi, Tavily,
 * PromptX, Telegram, LINE, WhatsApp, LinkedIn, Facebook, Instagram, Threads -- beside the ones
 * NodeTypes lists itself: every call a service offers is a step of its own,
 * in that service's group. Run by that service's ...Call class. Each
 * service's (or family's) are in its own file in Kinds/; this lists them
 * in order.
 *
 * @phpstan-import-type Setting from NodeTypes
 * @phpstan-import-type NodeType from NodeTypes
 */
final class ServiceKinds
{
    /**
     * @return list<NodeType>
     */
    public static function all(): array
    {
        return [
            ...Kinds\SerpApi::all(),
            ...Kinds\Tavily::all(),
            ...Kinds\Dpt::all(),
            ...Kinds\Ddns::all(),
            ...Kinds\Cloudflare::all(),
            ...Kinds\Tailscale::all(),
            ...Kinds\Oracle::all(),
            ...Kinds\Hosting::all(),
            ...Kinds\Tunnels::all(),
            ...Kinds\Discord::all(),
            ...Kinds\Code::all(),
            ...Kinds\Github::all(),
            ...Kinds\Stripe::all(),
            ...Kinds\Promptx::all(),
            ...Kinds\Telegram::all(),
            ...Kinds\Line::all(),
            ...Kinds\WhatsApp::all(),
            ...Kinds\Channel::all(),
            ...Kinds\LinkedIn::all(),
            ...Kinds\Facebook::all(),
            ...Kinds\Instagram::all(),
            ...Kinds\Threads::all(),
            ...Kinds\ThaiPay::all(),
            ...Kinds\Scb::all(),
            ...Kinds\Bbl::all(),
            ...Kinds\Gateways::all(),
            ...self::pure(),
        ];
    }

    /**
     * The pure steps of every service in Api\Apis: one step, one call --
     * each endpoint's fields as its own settings, "More" for anything else
     * it takes, and its answer given out as it came. Shown in an "API" part
     * of the service's group, after its friendlier steps.
     *
     * @return list<NodeType>
     */
    private static function pure(): array
    {
        $kinds = [];

        foreach (Api\Apis::all() as $service) {
            foreach ($service->endpoints() as $endpoint) {
                $sends = $endpoint['method'] !== 'GET';
                /** @var list<Setting> $settings */
                $settings = [
                    ['name' => 'connection', 'label' => $service->label(), 'type' => 'connection', 'required' => true, 'services' => $service->services()],
                    ...array_map(fn (array $field) => array_filter([
                        'name' => Api\Apis::setting($field['name']),
                        'label' => $field['label'] ?? $field['name'],
                        // JSON may be a list (LINE's messages), which a json setting would refuse: decoded when it runs
                        'type' => isset($field['options']) ? 'choice' : 'template',
                        // Required ones are checked when it runs: a field may come from a formula
                        'required' => isset($field['options']) && ($field['required'] ?? false),
                        'options' => $field['options'] ?? null,
                        'default' => $field['default'] ?? null,
                        'placeholder' => $field['placeholder'] ?? null,
                        'help' => trim(($field['required'] ?? false ? 'Needed. ' : '').($field['help'] ?? '').' ('.$field['in'].': '.$field['name'].')'),
                    ], fn ($part) => $part !== null), $endpoint['fields'] ?? []),
                    ['name' => 'more', 'label' => 'More', 'type' => 'json', 'required' => false, 'help' => 'Anything else the call takes, as its API names it, merged into what is sent.'],
                ];

                $kinds[] = Kinds\Kind::of(
                    Api\Apis::type($service, $endpoint['op']),
                    Steps\ApiCall::class,
                    $endpoint['label'],
                    'braces',
                    trim(($endpoint['description'] ?? '').' One call to '.$service->label().": {$endpoint['method']} {$endpoint['path']}. Gives out status and body: what it answered, as it answered.".(isset($endpoint['docs']) ? " Its documentation: {$endpoint['docs']}." : '')),
                    $settings,
                    sends: $sends,
                );
            }
        }

        return $kinds;
    }
}
