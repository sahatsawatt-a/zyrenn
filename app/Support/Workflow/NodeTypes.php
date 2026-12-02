<?php

namespace App\Support\Workflow;

/**
 * Every kind of step a workflow can have: what it is called, where it can
 * be connected, and what it is set up with. The editor draws its palette and
 * forms from this, and a definition is checked against it, so the two never
 * disagree about what a step is.
 *
 * A step's version changes when what it is set up with, or what it gives
 * out, changes in a way an older run would not understand. A run keeps the
 * versions it started with.
 *
 * Settings come in a few kinds:
 *   text      written as it is
 *   template  text with {{ formulas }} worked out when the step runs
 *   formula   one formula, e.g. input.total > 100
 *   json      a JSON object, written out
 *   choice    one of a few options
 *   fields    named values, each a template
 *   number    a whole number
 *   cron      when, as a cron expression: "0 9 * * 1-5"
 *   token     a random secret made once, e.g. a webhook's address
 *   connection  one of the owner's connections, of the services listed
 *   room      a chat room: chosen, or a template naming one ({{ node("find").room }})
 *   table     one of the owner's tables
 *   folder    a folder of the owner's Drive, by its path; a template too, and made when not there
 *   column    a column of the step's table
 *   project   a project whose tickets these are: left empty, the workflow's own
 *   model     a model the step's AI connection offers (any other may be typed)
 *   timezone  a time zone, e.g. Asia/Bangkok
 *
 * A "fields" setting with 'names' => 'columns' names each value by one of
 * the step's table's columns; with 'labels', a name is any words -- what a
 * button says -- rather than something a formula can read. A setting with
 * 'when' => [other => value] matters only while that other setting is so
 * (one of several, given a list; or, given true, set at all), and the
 * editor shows it only then. A room setting with 'linked' also
 * offers "any chat linked to Telegram / LINE"; a connection setting with
 * 'linked', "the chat's own" -- the one the run's chat is linked through.
 * A folder setting left empty is the top of the Drive -- or, with
 * 'anywhere', every folder.
 *
 * A step whose output later steps read by part may say what it gives out
 * when empty ('empty'): failing with "carry on", it gives that, with its
 * error, so node("who").name reads as nothing rather than failing too.
 *
 * A step that sends something outside is not "repeatable": when its worker
 * dies partway it may have gone out already, so it is not simply run again
 * (its "unsure" setting says what happens instead).
 *
 * Every call a service offers -- SerpApi, Tavily, Telegram, LINE, WhatsApp,
 * LinkedIn, Facebook, Instagram, Threads -- is a kind of its own, in that service's
 * group. The kinds themselves are in Kinds/, a file for each group or family
 * of them; ServiceKinds lists the services'.
 *
 * @phpstan-type Setting array{name: string, label: string, type: string, required: bool, default?: mixed, help?: string, placeholder?: string, options?: array<string, string>, services?: list<string>, names?: string, when?: array<string, string|bool|list<string>>, html?: array<string, string>, linked?: bool, ways?: bool, anywhere?: bool, labels?: bool, drive?: string, does?: list<array<string, string>>, places?: array{by: string, picture: string, layouts: array<string, list<array{int, int, int, int}>>}}
 * @phpstan-type NodeType array{type: string, version: int, label: string, group: string, icon: string, description: string, trigger: bool, inputs: list<string>, outputs: list<string>, config: list<Setting>, repeatable?: bool, oldest?: int, empty?: array<string, mixed>, runs: class-string<Steps\Step>, kept?: array<int, class-string<Steps\Step>>}
 */
final class NodeTypes
{
    /** The one handle of a step with a single way in or out. */
    public const IN = 'in';

    public const OUT = 'out';

    /** The way a step carries on when what it was to send could not go, for another to send it. */
    public const UNSENT = 'unsent';

    /** A Switch's way when none of its others is taken. */
    public const OTHERWISE = 'otherwise';

    /**
     * The way a failed step goes, when it is set to (onError "branch"). It has
     * a mark no Switch's way may have (Definition::settingProblems), so it is
     * never taken for one, and no step can choose it: only a failure takes it.
     */
    public const ERROR = 'on-error';

    /** The longest a webhook keeps its caller waiting for a run's answer, in seconds. */
    public const MOST_ANSWER_WAIT = 55;

    /**
     * Every kind of step, by its type.
     *
     * @return array<string, NodeType>
     */
    public static function all(): array
    {
        return self::$all ??= self::build();
    }

    /**
     * Every kind of step, as the browser and MCP are shown them: without the
     * class that runs it.
     *
     * @return list<array<string, mixed>>
     */
    public static function shown(): array
    {
        return array_values(array_map(fn (array $type) => array_diff_key($type, ['runs' => true, 'kept' => true]), self::all()));
    }

    /**
     * @var array<string, NodeType>|null
     */
    private static ?array $all = null;

    /**
     * @return array<string, NodeType>
     */
    private static function build(): array
    {
        return array_column([
            ...Kinds\Flow::all(),
            ...Kinds\Triggers::all(),
            ...Kinds\Zyrenn::all(),
            ...Kinds\Things::all(),
            ...Kinds\Ai::all(),
            ...Kinds\Web::all(),
            // A few services' first steps, where they were listed before the rest
            ...Kinds\Telegram::getFile(),
            ...Kinds\WhatsApp::getFile(),
            ...Kinds\Telegram::sends(),
            ...Kinds\LinkedIn::post(),
            ...Kinds\Line::basics(),
            ...ServiceKinds::all(),
            ...Kinds\Common::all(),
        ], null, 'type');
    }

    /**
     * One kind of step, or null when there is none of that type.
     *
     * @return NodeType|null
     */
    public static function get(string $type): ?array
    {
        return self::all()[$type] ?? null;
    }

    /**
     * The ways out of one step: its kind's, or for a Switch its own -- one
     * for each way it names, in order, then "otherwise".
     *
     * @param  array{type: string, config?: array<string, mixed>}  $node
     * @return list<string>
     */
    public static function outputsOf(array $node): array
    {
        if ($node['type'] === 'logic.switch') {
            $named = array_values(array_filter(array_map(
                fn ($way) => is_array($way) && is_string($way['name'] ?? null) ? $way['name'] : '',
                (array) ($node['config']['ways'] ?? []),
            ), fn (string $name) => $name !== '' && $name !== self::OTHERWISE));

            return [...array_values(array_unique($named)), self::OTHERWISE];
        }

        return self::get($node['type'])['outputs'] ?? [self::OUT];
    }

    /**
     * The ways out that may be joined: its own, and its error path when it is
     * set to have one.
     *
     * @param  array{type: string, config?: array<string, mixed>, onError?: string}  $node
     * @return list<string>
     */
    public static function waysOutOf(array $node): array
    {
        return [...self::outputsOf($node), ...(($node['onError'] ?? null) === 'branch' ? [self::ERROR] : [])];
    }

    /**
     * The groups the palette shows them in, in order: by what they work
     * with -- a service's trigger beside its steps -- not by what they do.
     *
     * @return array<string, string>
     */
    public static function groups(): array
    {
        return [
            'flow' => 'Flow',
            'data' => 'Data',
            'chat' => 'Chat',
            'table' => 'Tables',
            'drive' => 'Drive',
            'pictures' => 'Pictures',
            'tickets' => 'Tickets',
            'planner' => 'Planner',
            'notes' => 'Notes',
            'designs' => 'Designs',
            'browser' => 'Browser checks',
            'thing' => 'Things',
            'ai' => 'AI',
            'web' => 'Web',
            'code' => 'Code',
            'serpapi' => 'SerpApi',
            'tavily' => 'Tavily',
            'dpt' => 'DPT town plan',
            'duckdns' => 'DuckDNS',
            'noip' => 'No-IP',
            'dynu' => 'Dynu',
            'he' => 'Hurricane Electric',
            'dyndns' => 'DynDNS',
            'desec' => 'deSEC',
            'dynv6' => 'dynv6',
            'freedns' => 'FreeDNS',
            'namecheap' => 'Namecheap',
            'cloudns' => 'ClouDNS',
            'cloudflare' => 'Cloudflare',
            'tailscale' => 'Tailscale',
            'oracle' => 'Oracle Cloud',
            'digitalocean' => 'DigitalOcean',
            'hetzner' => 'Hetzner',
            'vultr' => 'Vultr',
            'linode' => 'Linode',
            'ngrok' => 'ngrok',
            'zerotier' => 'ZeroTier',
            'github' => 'GitHub',
            'stripe' => 'Stripe',
            // Thai payments: what needs no account, PromptPay, slip checks, the banks
            'payments' => 'Payments',
            'promptpay' => 'PromptPay',
            'easyslip' => 'EasySlip',
            'slipok' => 'SlipOK',
            'rdcw' => 'RDCW',
            'thunder' => 'Thunder',
            'truemoney' => 'TrueMoney',
            'kbank' => 'KBank',
            'scb' => 'SCB',
            'bbl' => 'Bangkok Bank',
            'krungsri' => 'Krungsri',
            'bot' => 'Bank of Thailand',
            // Payment gateways (zyrenn-62's)
            'opn' => 'Opn Payments',
            'twoc2p' => '2C2P',
            'gbprimepay' => 'GB Prime Pay',
            'promptx' => 'PromptX',
            'telegram' => 'Telegram',
            'line' => 'LINE',
            'whatsapp' => 'WhatsApp',
            'channel' => 'Custom channel',
            'slack' => 'Slack',
            'discord' => 'Discord',
            'mail' => 'Email',
            'linkedin' => 'LinkedIn',
            'facebook' => 'Facebook',
            'instagram' => 'Instagram',
            'threads' => 'Threads',
        ];
    }

    /**
     * The heading the palette lists each group under: what works on any data
     * and runs the flow ("general"), what works on the app's own things
     * ("zyrenn"), in this order. Every other group -- a new service among
     * them -- is a service.
     *
     * @return array<string, 'general'|'zyrenn'>
     */
    public static function headings(): array
    {
        return [
            'flow' => 'general',
            'data' => 'general',
            'ai' => 'general',
            'web' => 'general',
            'code' => 'general',
            'chat' => 'zyrenn',
            'table' => 'zyrenn',
            'drive' => 'zyrenn',
            'pictures' => 'zyrenn',
            'notes' => 'zyrenn',
            'tickets' => 'zyrenn',
            'planner' => 'zyrenn',
            'designs' => 'zyrenn',
            'browser' => 'zyrenn',
            'thing' => 'zyrenn',
        ];
    }

    /**
     * The groups that are services, in the palette's order: every one not
     * under a heading -- what a person may choose to show or hide.
     *
     * @return list<string>
     */
    public static function services(): array
    {
        return array_values(array_diff(array_keys(self::groups()), array_keys(self::headings())));
    }

    /**
     * A group with many kinds, set out in parts: each part's name, and its
     * kinds in the order shown. A kind of that group in no part comes
     * before them all.
     *
     * @return array<string, array<string, list<string>>>
     */
    public static function sections(): array
    {
        return self::withApi([
            'serpapi' => [
                'Searches' => ['serpapi.google', 'serpapi.news', 'serpapi.images', 'serpapi.maps', 'serpapi.youtube', 'serpapi.search'],
                'Places and allowance' => ['serpapi.locations', 'serpapi.account'],
            ],
            'cloudflare' => [
                'DNS names' => ['cloudflare.dns_point', 'cloudflare.dns_records', 'cloudflare.dns_remove'],
                'Tunnels and cache' => ['cloudflare.tunnels', 'cloudflare.purge'],
            ],
            'tailscale' => [
                'Devices' => ['tailscale.devices', 'tailscale.device_authorize', 'tailscale.device_remove'],
                'Keys' => ['tailscale.key_create'],
            ],
            'oracle' => [
                'Servers' => ['oracle.servers', 'oracle.server', 'oracle.server_action', 'oracle.server_create'],
            ],
            'digitalocean' => [
                'Servers' => ['digitalocean.servers', 'digitalocean.server_action', 'digitalocean.server_create'],
                'DNS' => ['digitalocean.dns_point'],
            ],
            'hetzner' => [
                'Servers' => ['hetzner.servers', 'hetzner.server_action', 'hetzner.server_create'],
                'DNS' => ['hetzner.dns_point'],
            ],
            'vultr' => [
                'Servers' => ['vultr.servers', 'vultr.server_action', 'vultr.server_create'],
                'DNS' => ['vultr.dns_point'],
            ],
            'linode' => [
                'Servers' => ['linode.servers', 'linode.server_action', 'linode.server_create'],
                'DNS' => ['linode.dns_point'],
            ],
            'tavily' => [
                'Search and read' => ['tavily.search', 'tavily.extract'],
                'A whole site' => ['tavily.crawl', 'tavily.map'],
                'Allowance' => ['tavily.usage'],
            ],
            'kbank' => [
                'Slips' => ['kbank.verify_slip'],
                'QR payments' => ['trigger.kbank', 'kbank.qr_create', 'kbank.qr_check', 'kbank.qr_cancel', 'kbank.qr_void'],
            ],
            'krungsri' => [
                'Transfers' => ['krungsri.transfer', 'krungsri.transfer_confirm', 'krungsri.transfer_status', 'krungsri.transfer_advice'],
                'Any call' => ['krungsri.request'],
            ],
            'mail' => [
                'Receive' => ['trigger.mail', 'mail.find', 'mail.attachments', 'mail.mark', 'mail.move'],
                'Send' => ['mail.send'],
            ],
            'stripe' => [
                'Payments' => ['trigger.stripe', 'stripe.payment_link_create', 'stripe.checkout_create', 'stripe.checkout', 'stripe.payment', 'stripe.payments', 'stripe.refund_create'],
                'Customers' => ['stripe.customer_create', 'stripe.customer_find', 'stripe.customer', 'stripe.customer_update'],
                'Invoices' => ['stripe.invoice_create', 'stripe.invoices'],
                'Products and subscriptions' => ['stripe.product_create', 'stripe.prices', 'stripe.subscriptions', 'stripe.subscription_cancel'],
                'The account' => ['stripe.balance', 'stripe.request'],
            ],
            // zyrenn-62's
            'scb' => [
                'Payments' => ['trigger.scb', 'scb.qr_create', 'scb.qr_payment', 'scb.app_link', 'scb.app_payment'],
                'Slips' => ['scb.slip_verify'],
                'Anything else' => ['scb.request'],
            ],
            'bbl' => [
                'Payments' => ['trigger.bbl', 'bbl.qr_create', 'bbl.qr_payment', 'bbl.qr_lookup'],
                'Slips' => ['bbl.slip_verify'],
                'Anything else' => ['bbl.request'],
            ],
            'opn' => [
                'Payments' => ['trigger.opn', 'opn.charge_create', 'opn.link_create', 'opn.charge', 'opn.charges', 'opn.refund_create', 'opn.mark'],
                'Customers and schedules' => ['opn.customer_create', 'opn.customer', 'opn.schedule_create', 'opn.schedules', 'opn.schedule_cancel'],
                'Anything else' => ['opn.request'],
            ],
            'twoc2p' => [
                'Payments' => ['trigger.twoc2p', 'twoc2p.page_create', 'twoc2p.pay_create', 'twoc2p.payment', 'twoc2p.refund_create'],
                'On a schedule' => ['twoc2p.recurring_create', 'twoc2p.recurring_stop'],
            ],
            'gbprimepay' => [
                'Payments' => ['trigger.gbprimepay', 'gbprimepay.qr_create', 'gbprimepay.wallet_create', 'gbprimepay.status', 'gbprimepay.payments', 'gbprimepay.refund_create'],
                'On a schedule' => ['gbprimepay.recurring_create', 'gbprimepay.recurring_cancel'],
                'Anything else' => ['gbprimepay.request'],
            ],
            'github' => [
                'Issues' => ['trigger.github', 'github.issue_create', 'github.issue_update', 'github.issue', 'github.issues', 'github.comment', 'github.comments', 'github.labels_add'],
                'Pull requests' => ['github.pull_create', 'github.pull', 'github.pulls', 'github.merge'],
                'Code' => ['github.file', 'github.file_save', 'github.repo_read', 'github.commits', 'github.branch_create'],
                'Actions and releases' => ['github.dispatch', 'github.runs', 'github.release_create', 'github.release_latest'],
                'Anything else' => ['github.request', 'github.me'],
            ],
            'promptx' => [
                'Flows' => ['promptx.flows', 'promptx.flow_create', 'promptx.flow', 'promptx.flow_import', 'promptx.flow_publish', 'promptx.flow_status', 'promptx.flow_versions', 'promptx.flow_restore', 'promptx.flow_delete'],
                'Steps' => ['promptx.step_update', 'promptx.step_add', 'promptx.step_delete', 'promptx.step_move', 'promptx.trigger_update'],
                'Runs' => ['promptx.flow_run', 'promptx.flow_test', 'promptx.runs', 'promptx.run', 'promptx.run_retry', 'promptx.runs_cancel', 'promptx.run_resume'],
                'Project' => ['promptx.projects', 'promptx.connections', 'promptx.folders', 'promptx.folder_create', 'promptx.tables', 'promptx.table_records', 'promptx.table_add'],
            ],
            'telegram' => [
                'Messages' => ['trigger.telegram', 'telegram.send', 'telegram.send_file', 'telegram.album', 'telegram.sticker', 'telegram.location', 'telegram.contact', 'telegram.poll', 'telegram.forward', 'telegram.copy', 'telegram.action', 'telegram.file'],
                'A message sent' => ['telegram.edit', 'telegram.edit_buttons', 'telegram.delete', 'telegram.pin', 'telegram.unpin', 'telegram.react'],
                'Buttons and commands' => ['telegram.answer_button', 'telegram.answer_inline', 'telegram.commands'],
                'Payments' => ['telegram.invoice', 'telegram.answer_checkout'],
                'Chats and people' => ['telegram.chat', 'telegram.member', 'telegram.member_count', 'telegram.topic', 'telegram.restrict', 'telegram.ban', 'telegram.unban'],
            ],
            'line' => [
                'Messages' => ['trigger.line', 'line.reply', 'line.send', 'line.multicast', 'line.broadcast', 'line.loading', 'line.read', 'line.file'],
                'People and groups' => ['line.profile', 'line.group', 'line.group_count', 'line.leave'],
                'Rich menus' => ['line.richmenu_make', 'line.richmenu_default', 'line.richmenu_default_off', 'line.richmenu', 'line.richmenu_off', 'line.richmenu_many', 'line.richmenu_many_off', 'line.richmenu_of', 'line.richmenus', 'line.richmenu_alias', 'line.richmenu_alias_off', 'line.richmenu_delete'],
                'Allowance' => ['line.quota', 'line.consumption'],
            ],
            'whatsapp' => [
                'Messages' => ['trigger.whatsapp', 'whatsapp.send', 'whatsapp.send_file', 'whatsapp.template', 'whatsapp.location', 'whatsapp.react', 'whatsapp.read', 'whatsapp.file'],
            ],
            'facebook' => [
                'Posts' => ['facebook.post', 'facebook.delete', 'facebook.posts'],
                'Comments and likes' => ['facebook.comment', 'facebook.like', 'facebook.unlike', 'facebook.comments'],
                'The Page' => ['facebook.me'],
            ],
            'instagram' => [
                'Posts' => ['instagram.post', 'instagram.delete', 'instagram.posts'],
                'Comments' => ['trigger.instagram', 'instagram.comment', 'instagram.reply', 'instagram.comment_delete', 'instagram.comments'],
                'Messages' => ['trigger.instagram_message', 'instagram.send', 'instagram.send_file', 'instagram.message_commenter', 'instagram.react', 'instagram.profile'],
                'The account' => ['instagram.me'],
            ],
            'threads' => [
                'Posts' => ['trigger.threads', 'threads.post', 'threads.repost', 'threads.delete', 'threads.posts', 'threads.replies'],
                'The profile' => ['threads.me'],
            ],
            'linkedin' => [
                'Posts' => ['linkedin.post', 'linkedin.repost', 'linkedin.delete'],
                'Comments and likes' => ['linkedin.comment', 'linkedin.comment_delete', 'linkedin.like', 'linkedin.unlike'],
                'The member' => ['linkedin.me'],
            ],
        ]);
    }

    /**
     * Each service's pure steps (Api\Apis), one call each, in an "API" part
     * after its friendlier ones.
     *
     * @param  array<string, array<string, list<string>>>  $sections
     * @return array<string, array<string, list<string>>>
     */
    private static function withApi(array $sections): array
    {
        foreach (Api\Apis::all() as $service) {
            $name = $service->name();
            $pure = array_map(fn (array $endpoint) => Api\Apis::type($service, $endpoint['op']), $service->endpoints());

            // A group set out in parts only now: its friendlier steps first, as one part
            if (! isset($sections[$name])) {
                $sections[$name] = ['Steps' => array_values(array_diff(
                    array_keys(array_filter(self::all(), fn (array $type) => $type['group'] === $name)),
                    $pure,
                ))];
            }

            $sections[$name]['API'] = $pure;
        }

        return $sections;
    }
}
