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

        $services[self::TELEGRAM] = [
            'label' => 'Telegram',
            'group' => self::MESSAGING,
            'hint' => 'A Telegram bot. Make one with @BotFather and paste the token it gives you.',
            'testable' => true,
            'settings' => [
                [
                    'name' => 'receive',
                    'label' => 'Receive messages by',
                    'type' => 'choice',
                    'required' => true,
                    'default' => 'poll',
                    'options' => [
                        'poll' => 'Asking Telegram for them (works without a public address)',
                        'webhook' => 'Telegram sending them here (needs a public HTTPS address)',
                    ],
                ],
            ],
            'secrets' => [
                ['name' => 'bot_token', 'label' => 'Bot token', 'type' => 'secret', 'required' => true, 'placeholder' => '123456789:AA…'],
            ],
        ];

        $services[self::LINE] = [
            'label' => 'LINE',
            'group' => self::MESSAGING,
            'hint' => 'A LINE Messaging API channel. Both values are on the channel\'s page in the LINE Developers console.',
            'testable' => true,
            'settings' => [],
            'secrets' => [
                ['name' => 'channel_access_token', 'label' => 'Channel access token', 'type' => 'secret', 'required' => true],
                ['name' => 'channel_secret', 'label' => 'Channel secret', 'type' => 'secret', 'required' => true],
            ],
        ];

        $services[self::LINKEDIN] = [
            'label' => 'LinkedIn',
            'group' => self::SOCIAL,
            'hint' => 'A LinkedIn member, for workflows to post as. Both values are on the Auth page of an app made at linkedin.com/developers, with the products "Share on LinkedIn" and "Sign In with LinkedIn using OpenID Connect" added. Save it, then sign in with LinkedIn.',
            'testable' => true,
            'settings' => [
                ['name' => 'client_id', 'label' => 'Client ID', 'type' => 'text', 'required' => true],
            ],
            'secrets' => [
                ['name' => 'client_secret', 'label' => 'Client secret', 'type' => 'secret', 'required' => true],
            ],
            'granted' => ['settings' => ['member', 'member_name', 'expires_at'], 'secrets' => ['access_token']],
            'signs_in' => 'Add it to the LinkedIn app\'s Auth page, under "Authorized redirect URLs", then sign in.',
        ];

        $services[self::FACEBOOK] = [
            'label' => 'Facebook',
            'group' => self::SOCIAL,
            'hint' => 'A Facebook Page, for workflows to post as: Facebook lets an app post as a Page, never as a person. Both values are under App settings → Basic of an app made at developers.facebook.com, with Facebook Login added. Save it, then sign in as someone who looks after the Page.',
            'testable' => true,
            'settings' => [
                ['name' => 'client_id', 'label' => 'App ID', 'type' => 'text', 'required' => true],
                ['name' => 'page', 'label' => 'Page', 'type' => 'text', 'required' => false, 'placeholder' => 'Its name: only when you look after several'],
            ],
            'secrets' => [
                ['name' => 'client_secret', 'label' => 'App secret', 'type' => 'secret', 'required' => true],
            ],
            'granted' => ['settings' => ['page_id', 'page_name', 'signer'], 'secrets' => ['page_token']],
            'signs_in' => 'Add it in the Meta app under Facebook Login → Settings → "Valid OAuth Redirect URIs", then sign in.',
        ];

        $services[self::INSTAGRAM] = [
            'label' => 'Instagram',
            'group' => self::SOCIAL,
            'hint' => 'An Instagram professional account (not a personal one), for workflows to post as. With Instagram, the ID and secret are the Instagram app\'s own, under Instagram → API setup with Instagram login. With Facebook, they are the Meta app\'s, under App settings → Basic, and the account has to be linked to a Facebook Page. Save it, then sign in.',
            'testable' => true,
            'settings' => [
                [
                    'name' => 'by',
                    'label' => 'Sign in with',
                    'type' => 'choice',
                    'required' => true,
                    'default' => 'instagram',
                    'options' => [
                        'instagram' => 'Instagram',
                        'facebook' => 'Facebook, as someone who looks after its Page (can delete posts)',
                    ],
                ],
                ['name' => 'client_id', 'label' => 'App ID', 'type' => 'text', 'required' => true],
            ],
            'secrets' => [
                ['name' => 'client_secret', 'label' => 'App secret', 'type' => 'secret', 'required' => true],
            ],
            'granted' => ['settings' => ['member', 'member_name', 'expires_at', 'via', 'scoped_id', 'signer'], 'secrets' => ['access_token']],
            'signs_in' => 'Add it in the Meta app under Instagram → API setup with Instagram login → Business login settings → "OAuth redirect URIs", then sign in.',
            // Set to sign in another way ("by"), it is told of somewhere else
            'signs_in_by' => [
                'facebook' => 'Add it in the Meta app under Facebook Login for Business → Settings → "Valid OAuth Redirect URIs", then sign in. The app needs these permissions: '.str_replace(',', ', ', InstagramSignIn::FACEBOOK_SCOPES).'.',
            ],
        ];

        $services[self::THREADS] = [
            'label' => 'Threads',
            'group' => self::SOCIAL,
            'hint' => 'A Threads profile, for workflows to post as. Both values are in a Meta app with the Threads use case, under Use cases → Access the Threads API → Settings: the Threads app\'s own ID and secret. Save it, then sign in with Threads.',
            'testable' => true,
            'settings' => [
                ['name' => 'client_id', 'label' => 'Threads app ID', 'type' => 'text', 'required' => true],
            ],
            'secrets' => [
                ['name' => 'client_secret', 'label' => 'Threads app secret', 'type' => 'secret', 'required' => true],
            ],
            'granted' => ['settings' => ['member', 'member_name', 'expires_at'], 'secrets' => ['access_token']],
            'signs_in' => 'Add it in the Meta app under the Threads use case → Settings → "Redirect Callback URLs", then sign in.',
        ];

        $services[self::WHATSAPP] = [
            'label' => 'WhatsApp',
            'group' => self::MESSAGING,
            'hint' => 'A WhatsApp Business number, by Meta\'s Cloud API. The number\'s ID and a token are in a Meta app under WhatsApp → API Setup (that token lasts a day; a system user\'s lasts). The app secret, under App settings → Basic, tells Meta\'s messages from anyone else\'s.',
            'testable' => true,
            'settings' => [
                ['name' => 'phone_number_id', 'label' => 'Phone number ID', 'type' => 'text', 'required' => true, 'placeholder' => '106540352242922'],
            ],
            'secrets' => [
                ['name' => 'access_token', 'label' => 'Access token', 'type' => 'secret', 'required' => true],
                ['name' => 'app_secret', 'label' => 'App secret', 'type' => 'secret', 'required' => true],
            ],
        ];

        $services[self::CHANNEL] = [
            'label' => 'Custom channel',
            'group' => self::MESSAGING,
            'hint' => 'Any messaging platform with an API of its own -- a shop\'s chat, a website\'s chat box, a service of your own. It sends each message to the hook address shown once this is saved; answers are posted to "Send to". Both ways are signed with the shared secret: an HMAC-SHA256 of the body, in hex, in the X-Zyrenn-Signature header as sha256=… -- give the same secret to the other side.',
            'testable' => false,
            'settings' => [
                ['name' => 'platform', 'label' => 'Platform', 'type' => 'text', 'required' => true, 'placeholder' => 'Shop chat', 'help' => 'What its chats are called: "Ada on Shop chat".'],
                ['name' => 'send_url', 'label' => 'Send to', 'type' => 'url', 'required' => false, 'placeholder' => 'https://api.example.com/zyrenn/messages', 'help' => 'Where answers are posted, as JSON: chat, text, file and place.'],
            ],
            'secrets' => [
                ['name' => 'secret', 'label' => 'Shared secret', 'type' => 'secret', 'required' => true, 'help' => 'Any long, random string, given to the other side too.'],
            ],
        ];

        $services[self::MCP] = [
            'label' => 'MCP server',
            'group' => self::AI,
            'hint' => 'A server speaking the Model Context Protocol over HTTP -- its address, and a token when it asks for one. Agents can then be given its tools, one by one.',
            'testable' => true,
            'settings' => [
                ['name' => 'url', 'label' => 'Address', 'type' => 'url', 'required' => true, 'placeholder' => 'https://example.com/mcp'],
            ],
            'secrets' => [
                ['name' => 'token', 'label' => 'Token', 'type' => 'secret', 'required' => false, 'help' => 'Sent as "Authorization: Bearer …". Left empty, none.'],
            ],
        ];

        $services[self::SERPAPI] = [
            'label' => 'SerpApi',
            'group' => self::SEARCH,
            'hint' => 'What Google, Google News, Google Maps, YouTube and other search engines find, as data. The key is at serpapi.com/manage-api-key. Each search counts against the plan\'s month; one made again within the hour is free.',
            'testable' => true,
            'settings' => [],
            'secrets' => [
                ['name' => 'api_key', 'label' => 'API key', 'type' => 'secret', 'required' => true],
            ],
        ];

        $services[self::TAVILY] = [
            'label' => 'Tavily',
            'group' => self::SEARCH,
            'hint' => 'A search of the web made for a model to read, and pages read whole. The key is at app.tavily.com. Each call spends the plan\'s credits.',
            'testable' => true,
            'settings' => [],
            'secrets' => [
                ['name' => 'api_key', 'label' => 'API key', 'type' => 'secret', 'required' => true, 'placeholder' => 'tvly-…'],
            ],
        ];

        $services[self::DUCKDNS] = [
            'label' => 'DuckDNS',
            'group' => self::CLOUD,
            'hint' => 'Free names under duckdns.org, kept pointing at an address that moves. Sign in at duckdns.org, add a name, and copy the token shown at the top. Nothing is tried ahead: the only call DuckDNS has moves a name.',
            'testable' => false,
            'settings' => [
                ['name' => 'domains', 'label' => 'Usual names', 'type' => 'text', 'required' => false, 'placeholder' => 'myhome', 'help' => 'The part before .duckdns.org; several with commas between. A step that names none points these.'],
            ],
            'secrets' => [
                ['name' => 'token', 'label' => 'Token', 'type' => 'secret', 'required' => true, 'placeholder' => 'a7c4d0ad-114e-40ef-ba1d-…'],
            ],
        ];

        $services[self::NOIP] = [
            'label' => 'No-IP',
            'group' => self::CLOUD,
            'hint' => 'Names kept pointing at an address that moves (ddns.net and others). Best is a DDNS key made for the name on No-IP\'s site (it can change only that name); the account\'s own username and password work too. A free name has to be confirmed on No-IP\'s site every 30 days. Nothing is tried ahead: the only call No-IP has moves a name.',
            'testable' => false,
            'settings' => [
                ['name' => 'hostname', 'label' => 'Usual name', 'type' => 'text', 'required' => false, 'placeholder' => 'myhome.ddns.net', 'help' => 'Several with commas between. A step that names none points these.'],
            ],
            'secrets' => [
                ['name' => 'username', 'label' => 'Username', 'type' => 'secret', 'required' => true, 'help' => 'The DDNS key\'s username, or the account\'s.'],
                ['name' => 'password', 'label' => 'Password', 'type' => 'secret', 'required' => true],
            ],
        ];

        $services[self::DYNU] = [
            'label' => 'Dynu',
            'group' => self::CLOUD,
            'hint' => 'Free names kept pointing at an address (dynu.net and others), by the account\'s username and its IP update password -- set one under Control Panel, My Account, rather than the account\'s own. Nothing is tried ahead: the only call it has moves a name.',
            'testable' => false,
            'settings' => [
                ['name' => 'hostname', 'label' => 'Usual name', 'type' => 'text', 'required' => false, 'placeholder' => 'myhome.freeddns.org', 'help' => 'Several with commas between. A step that names none points these.'],
            ],
            'secrets' => [
                ['name' => 'username', 'label' => 'Username', 'type' => 'secret', 'required' => true],
                ['name' => 'password', 'label' => 'IP update password', 'type' => 'secret', 'required' => true],
            ],
        ];

        $services[self::HE] = [
            'label' => 'Hurricane Electric',
            'group' => self::CLOUD,
            'hint' => 'A name on dns.he.net kept pointing at an address: mark its A (or AAAA) record "Enable entry for dynamic dns" and make it a key there. Nothing is tried ahead: the only call it has moves a name.',
            'testable' => false,
            'settings' => [
                ['name' => 'hostname', 'label' => 'Usual name', 'type' => 'text', 'required' => false, 'placeholder' => 'home.example.com', 'help' => 'Several with commas between. A step that names none points these.'],
            ],
            'secrets' => [
                ['name' => 'key', 'label' => 'DDNS key', 'type' => 'secret', 'required' => true, 'help' => 'The record\'s own key, not the account\'s password.'],
            ],
        ];

        $services[self::DYNDNS] = [
            'label' => 'DynDNS (any server)',
            'group' => self::CLOUD,
            'hint' => 'Any service that takes updates the dyndns2 way -- Dyn, ChangeIP and many routers\' own -- at its update address. Nothing is tried ahead: the only call it has moves a name.',
            'testable' => false,
            'settings' => [
                ['name' => 'server', 'label' => 'Update address', 'type' => 'url', 'required' => true, 'placeholder' => 'https://members.dyndns.org/nic/update'],
                ['name' => 'hostname', 'label' => 'Usual name', 'type' => 'text', 'required' => false, 'placeholder' => 'home.example.com', 'help' => 'Several with commas between. A step that names none points these.'],
            ],
            'secrets' => [
                ['name' => 'username', 'label' => 'Username', 'type' => 'secret', 'required' => true],
                ['name' => 'password', 'label' => 'Password or updater key', 'type' => 'secret', 'required' => true],
            ],
        ];

        $services[self::DESEC] = [
            'label' => 'deSEC',
            'group' => self::CLOUD,
            'hint' => 'A free name under dedyn.io (one an account) or a domain of your own on deSEC, by a token made at desec.io. At most two updates in two minutes. Nothing is tried ahead: the only call it has moves a name.',
            'testable' => false,
            'settings' => [
                ['name' => 'domain', 'label' => 'Domain', 'type' => 'text', 'required' => true, 'placeholder' => 'myhome.dedyn.io'],
            ],
            'secrets' => [
                ['name' => 'token', 'label' => 'Token', 'type' => 'secret', 'required' => true],
            ],
        ];

        $services[self::DYNV6] = [
            'label' => 'dynv6',
            'group' => self::CLOUD,
            'hint' => 'A free name under dynv6.net and others, by the token on dynv6.com\'s Keys page. Nothing is tried ahead: the only call it has moves a name.',
            'testable' => false,
            'settings' => [
                ['name' => 'zone', 'label' => 'Usual zone', 'type' => 'text', 'required' => false, 'placeholder' => 'myhome.dynv6.net'],
            ],
            'secrets' => [
                ['name' => 'token', 'label' => 'Token', 'type' => 'secret', 'required' => true],
            ],
        ];

        $services[self::FREEDNS] = [
            'label' => 'FreeDNS (afraid.org)',
            'group' => self::CLOUD,
            'hint' => 'A name on freedns.afraid.org, by its record\'s update token -- the end of its "Direct URL" under Dynamic DNS. It points the name at where the call comes from: this machine. Nothing is tried ahead: the only call it has moves a name.',
            'testable' => false,
            'settings' => [],
            'secrets' => [
                ['name' => 'token', 'label' => 'Update token', 'type' => 'secret', 'required' => true],
            ],
        ];

        $services[self::NAMECHEAP] = [
            'label' => 'Namecheap',
            'group' => self::CLOUD,
            'hint' => 'A host of a domain on Namecheap\'s DNS kept pointing at an address, by the domain\'s Dynamic DNS password (Advanced DNS, Dynamic DNS). IPv4 only. Nothing is tried ahead: the only call it has moves a name.',
            'testable' => false,
            'settings' => [
                ['name' => 'domain', 'label' => 'Domain', 'type' => 'text', 'required' => true, 'placeholder' => 'example.com'],
                ['name' => 'hostname', 'label' => 'Usual name', 'type' => 'text', 'required' => false, 'placeholder' => 'home.example.com', 'help' => 'Several with commas between. A step that names none points these.'],
            ],
            'secrets' => [
                ['name' => 'password', 'label' => 'Dynamic DNS password', 'type' => 'secret', 'required' => true],
            ],
        ];

        $services[self::CLOUDNS] = [
            'label' => 'ClouDNS',
            'group' => self::CLOUD,
            'hint' => 'A record on ClouDNS kept pointing at where the call comes from -- this machine -- by its own Dynamic URL (under the record, Dynamic URL). The free plan has one. Nothing is tried ahead: the only call it has moves a name.',
            'testable' => false,
            'settings' => [],
            'secrets' => [
                ['name' => 'url', 'label' => 'Dynamic URL', 'type' => 'secret', 'required' => true, 'help' => 'https://ipv4.cloudns.net/api/dynamicURL/?q=…'],
            ],
        ];

        $services[self::DIGITALOCEAN] = [
            'label' => 'DigitalOcean',
            'group' => self::CLOUD,
            'hint' => 'Droplets -- listed with their addresses, started, stopped, made -- and DNS names on DigitalOcean\'s DNS. Make a token at cloud.digitalocean.com/account/api/tokens, with read and write.',
            'testable' => true,
            'settings' => [
                ['name' => 'domain', 'label' => 'Usual domain', 'type' => 'text', 'required' => false, 'placeholder' => 'example.com', 'help' => 'For DNS steps that name none.'],
            ],
            'secrets' => [
                ['name' => 'api_token', 'label' => 'API token', 'type' => 'secret', 'required' => true],
            ],
        ];

        $services[self::HETZNER] = [
            'label' => 'Hetzner Cloud',
            'group' => self::CLOUD,
            'hint' => 'Servers -- listed with their addresses, started, stopped, made -- and DNS names on Hetzner\'s DNS, in one project. Make a token in the project, under Security, API tokens, with read and write.',
            'testable' => true,
            'settings' => [
                ['name' => 'domain', 'label' => 'Usual domain', 'type' => 'text', 'required' => false, 'placeholder' => 'example.com', 'help' => 'For DNS steps that name none.'],
            ],
            'secrets' => [
                ['name' => 'api_token', 'label' => 'API token', 'type' => 'secret', 'required' => true],
            ],
        ];

        $services[self::VULTR] = [
            'label' => 'Vultr',
            'group' => self::CLOUD,
            'hint' => 'Instances -- listed with their addresses, started, stopped, made -- and DNS names on Vultr\'s DNS. The API key is under Account, API; let this machine\'s address use it there.',
            'testable' => true,
            'settings' => [
                ['name' => 'domain', 'label' => 'Usual domain', 'type' => 'text', 'required' => false, 'placeholder' => 'example.com', 'help' => 'For DNS steps that name none.'],
            ],
            'secrets' => [
                ['name' => 'api_token', 'label' => 'API token', 'type' => 'secret', 'required' => true],
            ],
        ];

        $services[self::LINODE] = [
            'label' => 'Linode (Akamai)',
            'group' => self::CLOUD,
            'hint' => 'Linodes -- listed with their addresses, booted, shut down, made -- and DNS names on Linode\'s DNS. Make a personal access token at cloud.linode.com/profile/tokens, with Linodes and Domains read and write.',
            'testable' => true,
            'settings' => [
                ['name' => 'domain', 'label' => 'Usual domain', 'type' => 'text', 'required' => false, 'placeholder' => 'example.com', 'help' => 'For DNS steps that name none.'],
            ],
            'secrets' => [
                ['name' => 'api_token', 'label' => 'API token', 'type' => 'secret', 'required' => true],
            ],
        ];

        $services[self::NGROK] = [
            'label' => 'ngrok',
            'group' => self::CLOUD,
            'hint' => 'ngrok\'s endpoints that are online now -- a check that a tunnel is up. Make an API key at dashboard.ngrok.com/api-keys: not the agent\'s authtoken. How much has been sent is not told by ngrok\'s API, only on its dashboard.',
            'testable' => true,
            'settings' => [],
            'secrets' => [
                ['name' => 'api_key', 'label' => 'API key', 'type' => 'secret', 'required' => true],
            ],
        ];

        $services[self::ZEROTIER] = [
            'label' => 'ZeroTier',
            'group' => self::CLOUD,
            'hint' => 'A ZeroTier network\'s members -- which wait to be let in, which are online -- one let in or kept out. Make an API token at my.zerotier.com, under Account.',
            'testable' => true,
            'settings' => [
                ['name' => 'network', 'label' => 'Usual network', 'type' => 'text', 'required' => false, 'placeholder' => '8056c2e21c000001', 'help' => 'Its 16-character id.'],
            ],
            'secrets' => [
                ['name' => 'api_token', 'label' => 'API token', 'type' => 'secret', 'required' => true],
            ],
        ];

        $services[self::CLOUDFLARE] = [
            'label' => 'Cloudflare',
            'group' => self::CLOUD,
            'hint' => 'DNS names on a domain of your own -- a name kept pointing at an address, like DDNS -- the account\'s tunnels, and the cache. Make an API token at dash.cloudflare.com/profile/api-tokens with Zone: DNS Edit (and Zone: Cache Purge to clear the cache); for tunnels, Account: Cloudflare Tunnel Read and the account ID.',
            'testable' => true,
            'settings' => [
                ['name' => 'zone', 'label' => 'Usual domain', 'type' => 'text', 'required' => false, 'placeholder' => 'example.com', 'help' => 'Where a step that names no domain works.'],
                ['name' => 'account_id', 'label' => 'Account ID', 'type' => 'text', 'required' => false, 'help' => 'For tunnels: on the dashboard\'s home, under the account\'s name.'],
            ],
            'secrets' => [
                ['name' => 'api_token', 'label' => 'API token', 'type' => 'secret', 'required' => true],
            ],
        ];

        $services[self::TAILSCALE] = [
            'label' => 'Tailscale',
            'group' => self::CLOUD,
            'hint' => 'A tailnet\'s devices -- which are on, which wait to be let in -- and keys for new ones to join with. Make an API access token in the admin console, under Settings, Keys. It lasts at most 90 days.',
            'testable' => true,
            'settings' => [
                ['name' => 'tailnet', 'label' => 'Tailnet', 'type' => 'text', 'required' => false, 'placeholder' => 'example.com', 'help' => 'Empty, the one the token is for.'],
            ],
            'secrets' => [
                ['name' => 'api_key', 'label' => 'API access token', 'type' => 'secret', 'required' => true, 'placeholder' => 'tskey-api-…'],
            ],
        ];

        $services[self::ORACLE] = [
            'label' => 'Oracle Cloud',
            'group' => self::CLOUD,
            'hint' => 'Servers on Oracle Cloud (Always Free ones too): listed with their addresses, started, stopped, made. In the console, under your profile, API keys, add a key: paste its private half here, and the tenancy, user, fingerprint and region it shows beside it.',
            'testable' => true,
            'settings' => [
                ['name' => 'region', 'label' => 'Region', 'type' => 'text', 'required' => true, 'placeholder' => 'ap-singapore-1'],
                ['name' => 'tenancy', 'label' => 'Tenancy OCID', 'type' => 'text', 'required' => true, 'placeholder' => 'ocid1.tenancy.oc1..…'],
                ['name' => 'user', 'label' => 'User OCID', 'type' => 'text', 'required' => true, 'placeholder' => 'ocid1.user.oc1..…'],
                ['name' => 'fingerprint', 'label' => 'Key fingerprint', 'type' => 'text', 'required' => true, 'placeholder' => '12:34:56:…'],
                ['name' => 'compartment', 'label' => 'Compartment OCID', 'type' => 'text', 'required' => false, 'help' => 'Empty, the whole tenancy.'],
            ],
            'secrets' => [
                ['name' => 'private_key', 'label' => 'Private key (PEM)', 'type' => 'secret', 'required' => true, 'help' => 'The API key\'s private half, from -----BEGIN PRIVATE KEY----- to its END line.'],
            ],
        ];

        $services[self::GITHUB] = [
            'label' => 'GitHub',
            'group' => self::HTTP,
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

        $services[self::STRIPE] = [
            'label' => 'Stripe',
            'group' => self::HTTP,
            'hint' => 'A Stripe account, for workflows to take payments -- payment links, checkout pages, invoices, refunds -- and to start on what happens there, like a payment made. Use a restricted key (rk_…) made at dashboard.stripe.com/apikeys with only what the steps need, or a test key (sk_test_…) to try it out. For a workflow to start on what happens, add an endpoint under Developers → Webhooks with the address shown once this is saved, and give its signing secret here.',
            'testable' => true,
            'settings' => [],
            'secrets' => [
                ['name' => 'secret_key', 'label' => 'Secret or restricted key', 'type' => 'secret', 'required' => true, 'placeholder' => 'rk_live_… or sk_test_…'],
                ['name' => 'webhook_secret', 'label' => 'Webhook signing secret', 'type' => 'secret', 'required' => false, 'placeholder' => 'whsec_…', 'help' => 'The endpoint\'s signing secret, from Stripe. Needed only for a workflow that starts on what happens.'],
            ],
        ];

        $services[self::PROMPTX] = [
            'label' => 'PromptX',
            'group' => self::HTTP,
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

        $services[self::HTTP_HEADER] = [
            'label' => 'API key',
            'group' => self::HTTP,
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

        $services[self::SLACK] = [
            'label' => 'Slack',
            'group' => self::MESSAGING,
            'hint' => 'Posts to one Slack channel, by an incoming webhook: in Slack, make an app, turn on Incoming Webhooks, add one to the channel and copy its address. Anyone with the address can post there, so it is kept secret.',
            'testable' => false,
            'settings' => [],
            'secrets' => [
                ['name' => 'url', 'label' => 'Webhook address', 'type' => 'secret', 'required' => true, 'placeholder' => 'https://hooks.slack.com/services/…'],
            ],
        ];

        $services[self::DISCORD] = [
            'label' => 'Discord',
            'group' => self::MESSAGING,
            'hint' => 'Posts to one Discord channel, by its webhook: in the channel\'s settings, Integrations, Webhooks, New Webhook, Copy Webhook URL. Anyone with the address can post there, so it is kept secret.',
            'testable' => false,
            'settings' => [],
            'secrets' => [
                ['name' => 'url', 'label' => 'Webhook address', 'type' => 'secret', 'required' => true, 'placeholder' => 'https://discord.com/api/webhooks/…'],
            ],
        ];

        $services[self::DISCORD_BOT] = [
            'label' => 'Discord bot',
            'group' => self::MESSAGING,
            'hint' => 'A bot of your own on Discord: it reads and sends messages, reacts, writes to people and gives roles, in the servers it is invited to. On the developer portal (discord.com/developers/applications) make an application, and on its Bot page reset and copy the token, and turn on Message Content Intent to read what people write. Invite it from OAuth2, URL Generator: scope bot, with the permissions it needs.',
            'testable' => true,
            'settings' => [
                ['name' => 'guild', 'label' => 'Usual server', 'type' => 'text', 'required' => false, 'placeholder' => '1234567890123456789', 'help' => 'Its id: with Developer Mode on, right-click the server, Copy Server ID.'],
                ['name' => 'channel', 'label' => 'Usual channel', 'type' => 'text', 'required' => false, 'placeholder' => '1234567890123456789', 'help' => 'Its id, for steps that name none.'],
            ],
            'secrets' => [
                ['name' => 'token', 'label' => 'Bot token', 'type' => 'secret', 'required' => true],
            ],
        ];

        $services[self::SMTP] = [
            'label' => 'Email (SMTP)',
            'group' => self::MESSAGING,
            'hint' => 'Sends email through a mail server of your own: your provider\'s SMTP server, or a sending service\'s (Gmail: smtp.gmail.com with an app password; Mailgun, SendGrid, Amazon SES). It must be on the public internet.',
            'testable' => true,
            'settings' => [
                ['name' => 'host', 'label' => 'Server', 'type' => 'text', 'required' => true, 'placeholder' => 'smtp.gmail.com'],
                ['name' => 'port', 'label' => 'Port', 'type' => 'text', 'required' => false, 'default' => '587', 'placeholder' => '587', 'help' => '587, 465, 25 or 2525.'],
                ['name' => 'security', 'label' => 'Security', 'type' => 'choice', 'required' => true, 'default' => 'tls', 'options' => ['tls' => 'STARTTLS (port 587)', 'ssl' => 'TLS from the start (port 465)', 'none' => 'None']],
                ['name' => 'username', 'label' => 'User name', 'type' => 'text', 'required' => false, 'placeholder' => 'you@example.com'],
                ['name' => 'from', 'label' => 'Sent from', 'type' => 'text', 'required' => true, 'placeholder' => 'you@example.com'],
                ['name' => 'from_name', 'label' => 'Name it is sent as', 'type' => 'text', 'required' => false, 'placeholder' => 'Your shop'],
            ],
            'secrets' => [
                ['name' => 'password', 'label' => 'Password', 'type' => 'secret', 'required' => false, 'help' => 'For Gmail, an app password.'],
            ],
        ];

        $services[self::IMAP] = [
            'label' => 'Email (IMAP)',
            'group' => self::MESSAGING,
            'hint' => 'Reads a mailbox of your own, for workflows that start when an email comes in: Gmail (imap.gmail.com, with an app password), Outlook (outlook.office365.com), or your provider\'s IMAP server. It is looked at once a minute. It must be on the public internet.',
            'testable' => true,
            'settings' => [
                ['name' => 'host', 'label' => 'Server', 'type' => 'text', 'required' => true, 'placeholder' => 'imap.gmail.com'],
                ['name' => 'port', 'label' => 'Port', 'type' => 'text', 'required' => false, 'default' => '993', 'placeholder' => '993', 'help' => '993 (TLS from the start), or 143 (raised to TLS).'],
                ['name' => 'username', 'label' => 'User name', 'type' => 'text', 'required' => true, 'placeholder' => 'you@gmail.com', 'help' => 'Usually the whole address.'],
            ],
            'secrets' => [
                ['name' => 'password', 'label' => 'Password', 'type' => 'secret', 'required' => true, 'help' => 'For Gmail and Outlook, an app password, not the one you sign in with.'],
            ],
        ];

        // --- Thai payments (zyrenn-7d): slip checks, KBank, Krungsri ---
        $env = ['name' => 'env', 'label' => 'Where', 'type' => 'choice', 'required' => true, 'default' => 'sandbox', 'options' => ['sandbox' => 'The bank\'s sandbox, to try it', 'production' => 'For real']];

        $services[self::EASYSLIP] = [
            'label' => 'EasySlip',
            'group' => self::PAYMENTS,
            'hint' => 'Checks Thai bank and TrueMoney transfer slips, from any bank, by the QR code on them or their picture -- no bank account or agreement needed. The token is on the EasySlip Developer Portal (developer.easyslip.com). Each check counts against the plan\'s month.',
            'testable' => false,
            'settings' => [],
            'secrets' => [
                ['name' => 'access_token', 'label' => 'Access token', 'type' => 'secret', 'required' => true],
            ],
        ];

        $services[self::SLIPOK] = [
            'label' => 'SlipOK',
            'group' => self::PAYMENTS,
            'hint' => 'Checks Thai bank transfer slips by the QR code on them, and can check they were paid to your own account. The branch ID and API key are in SlipOK\'s dashboard (slipok.com). Each check counts against the plan.',
            'testable' => false,
            'settings' => [
                ['name' => 'branch_id', 'label' => 'Branch ID', 'type' => 'text', 'required' => true],
            ],
            'secrets' => [
                ['name' => 'api_key', 'label' => 'API key', 'type' => 'secret', 'required' => true],
            ],
        ];

        $services[self::RDCW] = [
            'label' => 'RDCW Slip Verify',
            'group' => self::PAYMENTS,
            'hint' => 'Checks Thai bank transfer slips by the QR code on them. The client ID and secret are in RDCW\'s dashboard (slip.rdcw.co.th).',
            'testable' => false,
            'settings' => [
                ['name' => 'client_id', 'label' => 'Client ID', 'type' => 'text', 'required' => true],
            ],
            'secrets' => [
                ['name' => 'client_secret', 'label' => 'Client secret', 'type' => 'secret', 'required' => true],
            ],
        ];

        $services[self::THUNDER] = [
            'label' => 'Thunder',
            'group' => self::PAYMENTS,
            'hint' => 'Checks Thai bank transfer slips by the QR code on them. The API key is in Thunder\'s dashboard (thunder.in.th).',
            'testable' => false,
            'settings' => [],
            'secrets' => [
                ['name' => 'api_key', 'label' => 'API key', 'type' => 'secret', 'required' => true],
            ],
        ];

        $services[self::TRUEMONEY] = [
            'label' => 'TrueMoney',
            'group' => self::PAYMENTS,
            'hint' => 'Looks up a TrueMoney Wallet transfer by the QR code on its slip, with an access token from TrueMoney\'s business services (truemoneyservices.com).',
            'testable' => false,
            'settings' => [],
            'secrets' => [
                ['name' => 'access_token', 'label' => 'Access token', 'type' => 'secret', 'required' => true],
            ],
        ];

        $services[self::KBANK] = [
            'label' => 'KBank (K API)',
            'group' => self::PAYMENTS,
            'hint' => 'Kasikornbank\'s K API, for a shop with a KBank account: checking transfer slips, and Thai QR payments made and followed. Make an app on apiportal.kasikornbank.com with the APIs it needs; its consumer ID and secret are there. QR payments also need the merchant and partner IDs KBank gives. Going live, KBank asks for its client certificate too.',
            'testable' => false,
            'settings' => [
                $env,
                ['name' => 'merchant_id', 'label' => 'Merchant ID', 'type' => 'text', 'required' => false, 'help' => 'For QR payments.'],
                ['name' => 'partner_id', 'label' => 'Partner ID', 'type' => 'text', 'required' => false, 'help' => 'For QR payments.'],
                ['name' => 'terminal_id', 'label' => 'Terminal ID', 'type' => 'text', 'required' => false],
            ],
            'secrets' => [
                ['name' => 'consumer_id', 'label' => 'Consumer ID', 'type' => 'secret', 'required' => true],
                ['name' => 'consumer_secret', 'label' => 'Consumer secret', 'type' => 'secret', 'required' => true],
                ['name' => 'partner_secret', 'label' => 'Partner secret', 'type' => 'secret', 'required' => false, 'help' => 'For QR payments.'],
                ['name' => 'certificate', 'label' => 'Client certificate (PEM)', 'type' => 'secret', 'required' => false, 'help' => 'For production: the certificate KBank signed for the app, as PEM text.'],
                ['name' => 'certificate_key', 'label' => 'Its private key (PEM)', 'type' => 'secret', 'required' => false],
            ],
        ];

        $services[self::KRUNGSRI] = [
            'label' => 'Krungsri',
            'group' => self::PAYMENTS,
            'hint' => 'Bank of Ayudhya\'s APIs (developers.krungsri.com), for a business with a Krungsri agreement: account details and transfers to any Thai bank or PromptPay. Krungsri gives the API\'s address and keys with the app it approves; give them as it names them.',
            'testable' => false,
            'settings' => [
                ['name' => 'base_url', 'label' => 'API address', 'type' => 'url', 'required' => true, 'placeholder' => 'https://…krungsri.com', 'help' => 'Its sandbox\'s, to try it, or its own, for real: as Krungsri gives it.'],
                ['name' => 'account', 'label' => 'Account number', 'type' => 'text', 'required' => false, 'help' => 'The account transfers are made from, when a step names none.'],
            ],
            'secrets' => [
                ['name' => 'api_key', 'label' => 'API key', 'type' => 'secret', 'required' => true, 'help' => 'Sent as the x-api-key header.'],
                ['name' => 'access_token', 'label' => 'Access token', 'type' => 'secret', 'required' => false, 'help' => 'Sent as a bearer token, when Krungsri gives one.'],
            ],
        ];

        $services[self::BOT] = [
            'label' => 'Bank of Thailand',
            'group' => self::PAYMENTS,
            'hint' => 'The Bank of Thailand\'s public APIs: the baht\'s daily exchange rates, and the days banks are shut. Free: sign up on the BoT\'s API portal (portal.api.bot.or.th), subscribe to each API, and give each one\'s token here.',
            'testable' => false,
            'settings' => [],
            'secrets' => [
                ['name' => 'rates_token', 'label' => 'Exchange rates token', 'type' => 'secret', 'required' => false, 'help' => 'Of "Daily Average Exchange Rate".'],
                ['name' => 'holidays_token', 'label' => 'Holidays token', 'type' => 'secret', 'required' => false, 'help' => 'Of "Financial Institutions\' Holidays".'],
            ],
        ];

        // --- SCB and Bangkok Bank: zyrenn-62's, here ---
        $services[self::SCB] = [
            'label' => 'SCB',
            'group' => self::PAYMENTS,
            'hint' => 'Siam Commercial Bank\'s partner API (developer.scb), for a shop with an SCB account: transfer slips checked, Thai QR codes made and the payments to them found, and payment links that open SCB EASY. Make an app on developer.scb; its API key and secret, biller ID and reference 3 prefix are on it. For a workflow to start on a payment, set the app\'s Payment Confirmation Endpoint to the address shown once this is saved.',
            'testable' => true,
            'settings' => [
                $env,
                ['name' => 'biller_id', 'label' => 'Biller ID', 'type' => 'text', 'required' => false, 'placeholder' => '15 digits', 'help' => 'On the app\'s merchant profile. QRs and payment links pay into it.'],
                ['name' => 'ref3_prefix', 'label' => 'Reference 3 prefix', 'type' => 'text', 'required' => false, 'help' => 'On the app\'s merchant profile: put before every third reference, so SCB knows where to send the confirmation.'],
                ['name' => 'merchant_id', 'label' => 'Merchant ID', 'type' => 'text', 'required' => false, 'help' => 'For card QRs (QR CS).'],
                ['name' => 'terminal_id', 'label' => 'Terminal ID', 'type' => 'text', 'required' => false, 'help' => 'For card QRs (QR CS).'],
            ],
            'secrets' => [
                ['name' => 'api_key', 'label' => 'API key', 'type' => 'secret', 'required' => true],
                ['name' => 'api_secret', 'label' => 'API secret', 'type' => 'secret', 'required' => true],
            ],
        ];

        $services[self::BBL] = [
            'label' => 'Bangkok Bank',
            'group' => self::PAYMENTS,
            'hint' => 'Bangkok Bank\'s QR Payment API (apiportal.bangkokbank.com), for a company with a Bangkok Bank agreement: Thai QR codes made and whether they were paid, and slips checked. The consumer key and secret come with the app on the portal. Every request is signed: make a key pair, give the bank its public key, and paste the private key here. For a workflow to start on a payment, give the bank the address shown once this is saved, with the username and password set here.',
            'testable' => true,
            'settings' => [
                $env,
                ['name' => 'biller_id', 'label' => 'Biller ID', 'type' => 'text', 'required' => false, 'placeholder' => '15 digits', 'help' => 'The tax ID and its suffix the bank registered.'],
                ['name' => 'merchant_name', 'label' => 'Shop name', 'type' => 'text', 'required' => false, 'placeholder' => 'ABC SHOP', 'help' => 'In English, as QRs show it.'],
            ],
            'secrets' => [
                ['name' => 'consumer_key', 'label' => 'Consumer key', 'type' => 'secret', 'required' => true],
                ['name' => 'consumer_secret', 'label' => 'Consumer secret', 'type' => 'secret', 'required' => true],
                ['name' => 'private_key', 'label' => 'Private key (PEM)', 'type' => 'secret', 'required' => true, 'help' => 'The private half of the key pair whose public key the bank has, from -----BEGIN PRIVATE KEY----- to its END line.'],
                ['name' => 'notify_username', 'label' => 'Notification username', 'type' => 'secret', 'required' => false, 'help' => 'Any name, given to the bank too: it signs in with it to say a QR was paid.'],
                ['name' => 'notify_password', 'label' => 'Notification password', 'type' => 'secret', 'required' => false, 'help' => 'Any long, random string, given to the bank with the username.'],
            ],
        ];

        // --- Payment gateways: zyrenn-62's ---
        $tryOut = ['name' => 'env', 'label' => 'Where', 'type' => 'choice', 'required' => true, 'default' => 'sandbox', 'options' => ['sandbox' => 'Test: nothing is really paid', 'production' => 'Live: payments are real']];

        $services[self::OPN] = [
            'label' => 'Opn Payments',
            'group' => self::PAYMENTS,
            'hint' => 'Opn Payments (formerly Omise), for a shop to take PromptPay, cards, TrueMoney, Rabbit LINE Pay, ShopeePay and bank apps, and to charge saved cards on a schedule. Sign up at dashboard.omise.co: a test secret key (skey_test_…) comes at once, and nothing paid with it is real -- every step says "test" while it is one. For a workflow to start on a payment, add the address shown once this is saved under Webhooks in the dashboard, and give its webhook secret here.',
            'testable' => true,
            'settings' => [],
            'secrets' => [
                ['name' => 'secret_key', 'label' => 'Secret key', 'type' => 'secret', 'required' => true, 'placeholder' => 'skey_test_…', 'help' => 'A test key (skey_test_…) to try it out; a live one (skey_…) once the account is approved.'],
                ['name' => 'webhook_secret', 'label' => 'Webhook secret', 'type' => 'secret', 'required' => false, 'help' => 'From the dashboard\'s Webhooks page. Without it, each event is fetched back from Opn before a workflow starts on it.'],
            ],
        ];

        $services[self::TWOC2P] = [
            'label' => '2C2P',
            'group' => self::PAYMENTS,
            'hint' => '2C2P\'s payment gateway, for a shop to take cards, PromptPay, TrueMoney, Rabbit LINE Pay, ShopeePay and bank apps, on a 2C2P page or straight away, and to charge cards on a schedule. The merchant ID and secret key are in 2C2P\'s merchant portal; its sandbox has its own. Refunds and stopping a schedule also need a key pair: upload the public key in the portal (Options → Merchant Public Keys), paste the private key here, with 2C2P\'s public key from the same page. For a workflow to start on a payment, nothing more is needed: each payment tells the address shown once this is saved.',
            'testable' => true,
            'settings' => [
                $tryOut,
                ['name' => 'merchant_id', 'label' => 'Merchant ID', 'type' => 'text', 'required' => true],
                ['name' => 'version', 'label' => 'API version', 'type' => 'text', 'required' => false, 'placeholder' => '4.3', 'help' => 'Empty, 4.3.'],
            ],
            'secrets' => [
                ['name' => 'secret_key', 'label' => 'Secret key', 'type' => 'secret', 'required' => true, 'help' => 'The SHA key, from the merchant portal.'],
                ['name' => 'private_key', 'label' => 'Merchant private key (PEM)', 'type' => 'secret', 'required' => false, 'help' => 'For refunds and stopping a schedule.'],
                ['name' => 'their_certificate', 'label' => '2C2P public key (PEM)', 'type' => 'secret', 'required' => false, 'help' => 'For refunds and stopping a schedule: 2C2P\'s certificate, from -----BEGIN CERTIFICATE-----.'],
            ],
        ];

        $services[self::GBPRIMEPAY] = [
            'label' => 'GB Prime Pay',
            'group' => self::PAYMENTS,
            'hint' => 'GB Prime Pay, for a shop to take PromptPay, Rabbit LINE Pay and ShopeePay, and to charge saved cards every month. Test keys come with an account on globalprimepay.com, live ones on gbprimepay.com: Profile → Show key. For a workflow to start on a payment, nothing more is needed: each payment tells the address shown once this is saved.',
            'testable' => true,
            'settings' => [
                [...$tryOut, 'options' => ['sandbox' => 'Test (globalprimepay.com): nothing is really paid', 'production' => 'Live (gbprimepay.com): payments are real']],
            ],
            'secrets' => [
                ['name' => 'public_key', 'label' => 'Public key', 'type' => 'secret', 'required' => true],
                ['name' => 'secret_key', 'label' => 'Secret key', 'type' => 'secret', 'required' => true],
                ['name' => 'token', 'label' => 'Token', 'type' => 'secret', 'required' => false, 'help' => 'The customer key, for PromptPay QRs: Profile → Generate token.'],
            ],
        ];

        $services[self::WEBHOOK_SECRET] = [
            'label' => 'Webhook secret',
            'group' => self::HTTP,
            'hint' => 'The secret another service signs what it sends with, so a webhook can tell its messages from anyone else\'s.',
            'testable' => false,
            'settings' => [],
            'secrets' => [
                ['name' => 'secret', 'label' => 'Secret', 'type' => 'secret', 'required' => true],
            ],
        ];

        return $services;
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
