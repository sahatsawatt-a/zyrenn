<?php

namespace App\Support\Connections\Services;

use App\Support\Connections\Services;

/**
 * Services called over HTTP by a key: GitHub, Stripe, PromptX -- and a
 * header of any API's own.
 *
 * @phpstan-import-type Service from Services
 */
final class Http
{
    /**
     * @return array<string, Service>
     */
    public static function all(): array
    {
        $services = [];

        $services[Services::GITHUB] = [
            'label' => 'GitHub',
            'group' => Services::HTTP,
            'hint' => 'Repositories on GitHub, for workflows to start on what happens in them -- and to work their issues, pull requests, files, Actions and releases. To start on what happens, nothing more is needed: the webhook address and its secret are shown once this is saved, to be given to GitHub. To act on GitHub, add a fine-grained token made at github.com/settings/personal-access-tokens, for the repositories it may touch, with the permissions the steps need (Issues, Pull requests, Contents, Actions: read and write).',
            'testable' => true,
            'settings' => [
                ['name' => 'repo', 'label' => 'Usual repository', 'type' => 'text', 'required' => false, 'placeholder' => 'owner/name', 'help' => 'Where a step works when it names no repository of its own.'],
            ],
            'secrets' => [
                ['name' => 'token', 'label' => 'Token', 'type' => 'secret', 'required' => false, 'placeholder' => 'github_pat_…', 'help' => 'Only for steps that act on GitHub. A workflow that only starts on what happens there needs none.'],
                ['name' => 'webhook_secret', 'label' => 'Webhook secret', 'type' => 'secret', 'required' => false, 'help' => 'Left empty, the connection makes one, shown with its webhook address to be given to GitHub. Fill it only to use one of your own, given to GitHub as the webhook\'s Secret too.'],
            ],
        ];

        $services[Services::STRIPE] = [
            'label' => 'Stripe',
            'group' => Services::HTTP,
            'hint' => 'A Stripe account, for workflows to take payments -- payment links, checkout pages, invoices, refunds -- and to start on what happens there, like a payment made. Use a restricted key (rk_…) made at dashboard.stripe.com/apikeys with only what the steps need, or a test key (sk_test_…) to try it out. For a workflow to start on what happens, add an endpoint under Developers → Webhooks with the address shown once this is saved, and give its signing secret here.',
            'testable' => true,
            'settings' => [],
            'secrets' => [
                ['name' => 'secret_key', 'label' => 'Secret or restricted key', 'type' => 'secret', 'required' => true, 'placeholder' => 'rk_live_… or sk_test_…'],
                ['name' => 'webhook_secret', 'label' => 'Webhook signing secret', 'type' => 'secret', 'required' => false, 'placeholder' => 'whsec_…', 'help' => 'The endpoint\'s signing secret, from Stripe. Needed only for a workflow that starts on what happens.'],
            ],
        ];

        $services[Services::PROMPTX] = [
            'label' => 'PromptX',
            'group' => Services::HTTP,
            'hint' => 'A PromptX account, for workflows to make, change and publish its flows and read how their runs went. The password is used once, to sign in, and never kept: the sign-in renews itself from then on.',
            'testable' => true,
            'settings' => [
                ['name' => 'login', 'label' => 'Email', 'type' => 'text', 'required' => true, 'placeholder' => 'you@example.com'],
            ],
            'secrets' => [
                ['name' => 'password', 'label' => 'Password', 'type' => 'secret', 'required' => true, 'spent' => true],
            ],
            'granted' => ['settings' => [], 'secrets' => ['access_token', 'refresh_token']],
        ];

        $services[Services::HTTP_HEADER] = [
            'label' => 'API key',
            'group' => Services::HTTP,
            'hint' => 'A header sent with requests to one address, such as an API key or a bearer token. It is never sent anywhere else.',
            'testable' => false,
            'settings' => [
                [
                    'name' => 'base_url',
                    'label' => 'Only for addresses starting with',
                    'type' => 'url',
                    'required' => true,
                    'placeholder' => 'https://api.example.com/',
                ],
                [
                    'name' => 'header_name',
                    'label' => 'Header',
                    'type' => 'text',
                    'required' => true,
                    'default' => 'Authorization',
                    'placeholder' => 'Authorization',
                ],
            ],
            'secrets' => [
                ['name' => 'header_value', 'label' => 'Value', 'type' => 'secret', 'required' => true, 'placeholder' => 'Bearer …'],
            ],
        ];

        return $services;
    }
}
