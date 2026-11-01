<?php

namespace App\Support\Connections;

use App\Support\Outside\Imap\ImapMailboxes;
use App\Support\Outside\SmtpTransports;
use Illuminate\Validation\Rule;

/**
 * What can be connected to, and what each kind needs: what is said about it
 * (settings) and what must stay secret (secrets). The page draws its form
 * from this, and the same lists say what is accepted.
 *
 * The AI services all speak the chat-completions dialect that OpenAI made
 * common, so an AI kind is only a starting point: where it usually lives,
 * whether it wants a key, and whether the address is typed without its /v1.
 * Anything else is "custom".
 *
 * Each family of the other services is listed in its own file in Services/,
 * in the order all() gives them.
 *
 * @phpstan-type Field array{name: string, label: string, type: string, required: bool, placeholder?: string, help?: string, options?: array<string, string>, default?: string, spent?: bool}
 * A service whose member signs in on its own pages (LinkedIn) is given what
 * that brings -- a token, who it is, until when -- beside what is typed:
 * 'granted' names those, and they are kept through every change of the rest.
 * @phpstan-type Service array{label: string, group: string, hint: string, testable: bool, settings: list<Field>, secrets: list<Field>, url?: string, key_required?: bool, v1?: bool, granted?: array{settings: list<string>, secrets: list<string>}, signs_in?: string, signs_in_by?: array<string, string>}
 */
final class Services
{
    public const AI = 'ai';

    public const MESSAGING = 'messaging';

    public const HTTP = 'http';

    public const SOCIAL = 'social';

    public const SEARCH = 'search';

    /** Servers, tunnels and the names that point at them: DDNS, DNS, cloud accounts. */
    public const CLOUD = 'cloud';

    /** Banks and payment services: Thai banks' APIs, slip checks. */
    public const PAYMENTS = 'payments';

    /** A model run on a machine of the user's own. */
    public const OLLAMA = 'ollama';

    /** The hosted service that fronts many models behind one key. */
    public const OPENROUTER = 'openrouter';

    /** Any other host that speaks the same dialect: the user says where. */
    public const CUSTOM = 'custom';

    public const TELEGRAM = 'telegram';

    public const LINE = 'line';

    /** A member of LinkedIn, posted as; signed in on LinkedIn's own pages (LinkedInSignIn). */
    public const LINKEDIN = 'linkedin';

    /** A Facebook Page, an Instagram professional account, a Threads profile: each signed in on its own pages (SignIns). */
    public const FACEBOOK = 'facebook';

    public const INSTAGRAM = 'instagram';

    public const THREADS = 'threads';

    /** A WhatsApp Business number, by Meta's Cloud API. */
    public const WHATSAPP = 'whatsapp';

    /** A server speaking the Model Context Protocol, over HTTP: tools an agent may use. */
    public const MCP = 'mcp';

    /** Any messaging platform with an API of its own: its messages sent to a hook, answers posted back. */
    public const CHANNEL = 'channel';

    /** Search engines' results as data, by a key (serpapi.com). */
    public const SERPAPI = 'serpapi';

    /** Search made for a model to read, and pages read whole, by a key (tavily.com). */
    public const TAVILY = 'tavily';

    /** Repositories on GitHub: issues, pull requests, files, Actions, by a token; and what happens in them, by a webhook. */
    public const GITHUB = 'github';

    /** Payments on Stripe: links, checkout, customers, invoices, by a secret key; what happens there, by a webhook. */
    public const STRIPE = 'stripe';

    /** A free name under duckdns.org kept pointing at an address, by a token (duckdns.org). */
    public const DUCKDNS = 'duckdns';

    /** Names kept pointing at an address (ddns.net and others), by a username and password or a DDNS key (noip.com). */
    public const NOIP = 'noip';

    /** More services a DDNS name is kept on, each by its own way of signing in. */
    public const DYNU = 'dynu';

    public const HE = 'he';

    public const DYNDNS = 'dyndns';

    public const DESEC = 'desec';

    public const DYNV6 = 'dynv6';

    public const FREEDNS = 'freedns';

    public const NAMECHEAP = 'namecheap';

    public const CLOUDNS = 'cloudns';

    /** Servers rented by the hour, and DNS on them, each by an API token. */
    public const DIGITALOCEAN = 'digitalocean';

    public const HETZNER = 'hetzner';

    public const VULTR = 'vultr';

    public const LINODE = 'linode';

    /** ngrok's tunnels, by an API key (not the agent's authtoken). */
    public const NGROK = 'ngrok';

    /** A ZeroTier network's members, by a Central API token. */
    public const ZEROTIER = 'zerotier';

    /** DNS names, tunnels and the cache on Cloudflare, by an API token. */
    public const CLOUDFLARE = 'cloudflare';

    /** A Tailscale network's devices and keys, by an API access token. */
    public const TAILSCALE = 'tailscale';

    /** Servers on Oracle Cloud, by an API key (a key pair, its fingerprint and the user and tenancy it is for). */
    public const ORACLE = 'oracle';

    /** A PromptX account, for workflows to make, change and publish its flows and read their runs (PromptxSignIn). */
    public const PROMPTX = 'promptx';

    /** A header sent with requests to one address: an API's key or bearer token. */
    public const HTTP_HEADER = 'http_header';

    /** The secret another service signs what it sends with. */
    public const WEBHOOK_SECRET = 'webhook_secret';

    /** A Slack channel's incoming webhook: its address is its key. */
    public const SLACK = 'slack';

    /** A Discord channel's webhook: its address is its key. */
    public const DISCORD = 'discord';

    /** A Discord bot, by its token: messages read and sent, reactions, roles (DiscordCall). */
    public const DISCORD_BOT = 'discord_bot';

    /** A mail server of the user's own, sent through by SMTP. */
    public const SMTP = 'smtp';

    /** A mailbox of the user's own, read by IMAP: what starts "An email comes in". */
    public const IMAP = 'imap';

    /** Slip-checking services: Thai transfer slips looked up by their QR code. */
    public const EASYSLIP = 'easyslip';

    public const SLIPOK = 'slipok';

    public const RDCW = 'rdcw';

    public const THUNDER = 'thunder';

    public const TRUEMONEY = 'truemoney';

    /** Thai banks' own APIs, for a shop with an account and an agreement there. */
    public const KBANK = 'kbank';

    public const SCB = 'scb';

    public const BBL = 'bbl';

    public const KRUNGSRI = 'krungsri';

    /** The Bank of Thailand's public APIs: exchange rates, bank holidays. */
    public const BOT = 'bot';

    /** Payment gateways taking cards, PromptPay and wallets for a shop, with test keys on sign-up (zyrenn-62's). */
    public const OPN = 'opn';

    public const TWOC2P = 'twoc2p';

    public const GBPRIMEPAY = 'gbprimepay';

    /** What a Slack or Discord webhook's address looks like: nothing else is posted to. */
    public const WEBHOOKS = [
        self::SLACK => '#^https://hooks\.slack\.com/(services|workflows|triggers)/[A-Za-z0-9/_-]+$#',
        self::DISCORD => '#^https://(discord|discordapp|ptb\.discord|canary\.discord)\.com/api/webhooks/\d+/[A-Za-z0-9_-]+$#',
    ];

    /**
     * @var array<string, array{label: string, url: string, key_required: bool, v1: bool, hint: string}>
     */
    private const AI_PRESETS = [
        self::OLLAMA => [
            'label' => 'Ollama',
            'url' => 'http://localhost:11434',
            'key_required' => false,
            'v1' => true,
            'hint' => 'A model on your own machine. No key needed.',
        ],
        'lmstudio' => [
            'label' => 'LM Studio',
            'url' => 'http://localhost:1234',
            'key_required' => false,
            'v1' => true,
            'hint' => 'The local server of LM Studio. No key needed.',
        ],
        self::OPENROUTER => [
            'label' => 'OpenRouter',
            'url' => 'https://openrouter.ai/api/v1',
            'key_required' => true,
            'v1' => false,
            'hint' => 'Many hosted models behind one key of your own.',
        ],
        'openai' => [
            'label' => 'OpenAI',
            'url' => 'https://api.openai.com/v1',
            'key_required' => true,
            'v1' => false,
            'hint' => 'OpenAI\'s own models, with your key.',
        ],
        'groq' => [
            'label' => 'Groq',
            'url' => 'https://api.groq.com/openai/v1',
            'key_required' => true,
            'v1' => false,
            'hint' => 'Open models on Groq, with your key.',
        ],
        'gemini' => [
            'label' => 'Google Gemini',
            'url' => 'https://generativelanguage.googleapis.com/v1beta/openai',
            'key_required' => true,
            'v1' => false,
            'hint' => 'Gemini through its OpenAI-compatible address, with your key.',
        ],
        self::CUSTOM => [
            'label' => 'Other',
            'url' => '',
            'key_required' => false,
            'v1' => false,
            'hint' => 'Any host that speaks the OpenAI chat API: vLLM, llama.cpp, a company gateway, another provider. Give its address, up to and including /v1 if it has one.',
        ],
    ];

    /**
     * Every service, by its name.
     *
     * @return array<string, Service>
     */
    public static function all(): array
    {
        $services = [];

        foreach (self::AI_PRESETS as $name => $preset) {
            $services[$name] = [
                ...$preset,
                'group' => self::AI,
                'testable' => true,
                'settings' => [
                    [
                        'name' => 'base_url',
                        'label' => 'Host',
                        'type' => 'url',
                        // Only "other" has no usual address to fall back on
                        'required' => $preset['url'] === '',
                        'placeholder' => $preset['url'] ?: 'https://llm.example.com/v1',
                    ],
                    ['name' => 'default_model', 'label' => 'Usual model', 'type' => 'model', 'required' => false],
                ],
                'secrets' => [
                    ['name' => 'api_key', 'label' => 'Key', 'type' => 'secret', 'required' => $preset['key_required']],
                ],
            ];
        }

        return [
            ...$services,
            ...Services\Platforms::all(),
            ...Services\Tools::all(),
            ...Services\Cloud::all(),
            ...Services\Http::all(),
            ...Services\Messages::all(),
            ...Services\Payments::all(),
            self::WEBHOOK_SECRET => [
                'label' => 'Webhook secret',
                'group' => self::HTTP,
                'hint' => 'The secret another service signs what it sends with, so a webhook can tell its messages from anyone else\'s.',
                'testable' => false,
                'settings' => [],
                'secrets' => [
                    ['name' => 'secret', 'label' => 'Secret', 'type' => 'secret', 'required' => true],
                ],
            ],
        ];
    }

    /**
     * One service, or null when there is no such one.
     *
     * @return Service|null
     */
    public static function get(string $name): ?array
    {
        return self::all()[$name] ?? null;
    }

    /**
     * The names of the services that answer chats.
     *
     * @return list<string>
     */
    public static function ai(): array
    {
        return array_keys(self::AI_PRESETS);
    }

    /**
     * What is accepted for a service's settings and secrets. A secret left
     * blank is kept when the connection already has one, so a saved one never
     * has to come back to the page.
     *
     * @param  array<string, mixed>  $saved  the secrets it has now
     * @param  bool  $complete  false for a form being tried, where nothing is required yet
     * @return array<string, mixed>
     */
    public static function rules(string $name, array $saved = [], bool $complete = true): array
    {
        $service = self::get($name);

        if ($service === null) {
            return [];
        }

        $rules = ['settings' => ['nullable', 'array'], 'secrets' => ['nullable', 'array']];

        foreach ($service['settings'] as $field) {
            // A usual value -- an address, a header's name -- stands in for one left out
            $fallback = ($field['default'] ?? '') !== '' || ($field['type'] === 'url' && ($service['url'] ?? '') !== '');

            $rules["settings.{$field['name']}"] = [
                $complete && $field['required'] && ! $fallback ? 'required' : 'nullable',
                ...match ($field['type']) {
                    'url' => ['url:http,https', 'max:255'],
                    'choice' => [Rule::in(array_keys($field['options'] ?? []))],
                    default => ['string', 'max:255'],
                },
            ];
        }

        if ($name === self::HTTP_HEADER) {
            $rules['settings.header_name'][] = 'regex:/^[A-Za-z0-9-]+$/';
        }

        foreach ($service['secrets'] as $field) {
            // One spent on signing in is never saved: what it signed in to stands for it
            $has = ($field['spent'] ?? false) ? self::granted($service['granted']['secrets'] ?? [], $saved) !== [] : filled($saved[$field['name']] ?? null);

            $rules["secrets.{$field['name']}"] = [
                $complete && $field['required'] && ! $has ? 'required' : 'nullable',
                'string',
                'max:2000',
            ];
        }

        if ($name === self::TELEGRAM) {
            $rules['secrets.bot_token'][] = 'regex:/^\d+:[A-Za-z0-9_-]+$/';
        }

        if (isset(self::WEBHOOKS[$name])) {
            $rules['secrets.url'][] = 'regex:'.self::WEBHOOKS[$name];
        }

        if ($name === self::IMAP) {
            $rules['settings.host'][] = 'regex:/^[A-Za-z0-9.-]+$/';
            $rules['settings.port'][] = Rule::in(array_map('strval', ImapMailboxes::PORTS));
        }

        if ($name === self::SMTP) {
            $rules['settings.host'][] = 'regex:/^[A-Za-z0-9.-]+$/';
            $rules['settings.from'][] = 'email';
            $rules['settings.port'][] = Rule::in(array_map('strval', SmtpTransports::PORTS));
        }

        return $rules;
    }

    /**
     * What the fields are called in a message about them, e.g. "bot token"
     * rather than "secrets.bot_token".
     *
     * @return array<string, string>
     */
    public static function attributes(string $name): array
    {
        $service = self::get($name) ?? ['settings' => [], 'secrets' => []];
        $names = [];

        foreach (['settings', 'secrets'] as $where) {
            foreach ($service[$where] as $field) {
                $names["{$where}.{$field['name']}"] = mb_strtolower($field['label']);
            }
        }

        return $names;
    }

    /**
     * What is said when a value is not of the shape a service takes.
     *
     * @return array<string, string>
     */
    public static function messages(): array
    {
        return [
            'secrets.bot_token.regex' => 'That is not a bot token: it looks like 123456789:AA…, as @BotFather gives it.',
            'settings.header_name.regex' => 'A header name has only letters, digits and dashes, such as X-Api-Key.',
            'secrets.url.regex' => 'That is not a webhook\'s address: copy it whole, as Slack or Discord gives it.',
            'settings.host.regex' => 'Give the server\'s name alone, such as smtp.example.com.',
        ];
    }

    /**
     * The settings as they are kept: only the service's own, each defaulted
     * when it was left out and has a usual value -- and what signing in gave,
     * as it is saved.
     *
     * @param  array<string, mixed>  $given
     * @param  array<string, mixed>  $saved
     * @return array<string, string>
     */
    public static function settings(string $name, array $given, array $saved = []): array
    {
        $service = self::get($name) ?? ['settings' => []];
        $settings = [];

        foreach ($service['settings'] as $field) {
            $value = is_string($given[$field['name']] ?? null) ? trim($given[$field['name']]) : '';

            if ($field['type'] === 'url') {
                $value = rtrim($value, '/') ?: rtrim($service['url'] ?? '', '/');
            }

            $value = $value ?: ($field['default'] ?? '');

            if ($value !== '') {
                $settings[$field['name']] = $value;
            }
        }

        return [...$settings, ...self::granted($service['granted']['settings'] ?? [], $saved)];
    }

    /**
     * The secrets as they are kept: the ones given, the saved ones for any
     * left blank, and what signing in gave.
     *
     * @param  array<string, mixed>  $given
     * @param  array<string, mixed>  $saved
     * @return array<string, string>
     */
    public static function secrets(string $name, array $given, array $saved = []): array
    {
        $service = self::get($name) ?? ['secrets' => []];
        $secrets = [];

        foreach ($service['secrets'] as $field) {
            $value = $given[$field['name']] ?? null;
            $value = is_string($value) && $value !== '' ? $value : ($saved[$field['name']] ?? null);

            if (is_string($value) && $value !== '') {
                $secrets[$field['name']] = $value;
            }
        }

        return [...$secrets, ...self::granted($service['granted']['secrets'] ?? [], $saved)];
    }

    /**
     * What signing in gave, of what is saved: never typed, so never taken from a form.
     *
     * @param  list<string>  $names
     * @param  array<string, mixed>  $saved
     * @return array<string, string>
     */
    private static function granted(array $names, array $saved): array
    {
        return array_filter(
            array_intersect_key($saved, array_flip($names)),
            fn ($value) => is_string($value) && $value !== '',
        );
    }
}
