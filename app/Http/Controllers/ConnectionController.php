<?php

namespace App\Http\Controllers;

use App\Http\Controllers\Concerns\ActsForOwner;
use App\Models\Connection;
use App\Models\Owner;
use App\Models\Project;
use App\Support\Ai\AiClient;
use App\Support\Ai\AiFailed;
use App\Support\Audit\Audit;
use App\Support\Connections\ConnectionCheck;
use App\Support\Connections\InstagramSignIn;
use App\Support\Connections\Meta;
use App\Support\Connections\PromptxSignIn;
use App\Support\Connections\Services;
use App\Support\Connections\SignIns;
use App\Support\Connections\TelegramHook;
use App\Support\Connections\ThreadsSignIn;
use App\Support\Workflow\Inbound\Hooks;
use App\Support\Workflow\Steps\GbPrimePayCall;
use App\Support\Workflow\Steps\GithubCall;
use App\Support\Workflow\Steps\KbankCall;
use App\Support\Workflow\Steps\ScbCall;
use App\Support\Workflow\Steps\TwoC2PCall;
use App\Support\Workflow\Steps\WhatsAppApi;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\RedirectResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Gate;
use Illuminate\Support\Facades\Validator;
use Illuminate\Validation\Rule;
use Illuminate\Validation\ValidationException;
use Inertia\Inertia;
use Inertia\Response;

/**
 * Where chats and workflows reach outside: a user's own connections in their
 * settings, a project's in the project's. A project's are seen by all its
 * members -- by name only -- and kept by its owners and editors. A secret
 * goes in and is used, and never comes back out.
 */
class ConnectionController extends Controller
{
    use ActsForOwner;

    /**
     * Show the owner's connections.
     */
    public function index(Request $request): Response
    {
        $owner = $this->owner($request);
        $project = $owner instanceof Project ? $owner : null;
        $manage = $project === null || Gate::allows('contribute', $project);

        return Inertia::render($project ? 'projects/Connections' : 'settings/Connections', [
            'connections' => $owner->connections()->with('creator:id,name')->orderBy('name')->get()
                ->map(fn (Connection $connection) => $this->describe($connection, $manage))
                ->values(),
            'services' => Services::all(),
            'can' => ['manage' => $manage],
            'project' => $project?->only(['ref_id', 'name']),
            // Who added, changed or removed one lately
            'activity' => Audit::forOwner($project === null ? $request->user()->id : null, $project?->id, 'connection', 20),
            'urls' => [
                'store' => self::ownerRoute($owner, 'connections.store'),
                'check' => self::ownerRoute($owner, 'connections.check'),
            ],
        ]);
    }

    /**
     * Add a connection.
     */
    public function store(Request $request): RedirectResponse
    {
        $owner = $this->owner($request, 'contribute');

        $validated = $request->validate([
            'name' => ['required', 'string', 'max:60'],
            'service' => ['required', Rule::in(array_keys(Services::all()))],
            ...Services::rules((string) $request->input('service')),
        ], Services::messages(), Services::attributes((string) $request->input('service')));

        $connection = new Connection([
            'name' => $validated['name'],
            'service' => $validated['service'],
            'settings' => Services::settings($validated['service'], $validated['settings'] ?? []),
        ]);
        $connection->secrets = Services::secrets($validated['service'], $validated['secrets'] ?? []) ?: null;
        PromptxSignIn::spend($connection);
        $connection->ownedBy($owner, $request->user())->save();
        self::rememberTry($request, $connection);
        Audit::record($connection, 'connection.added', $request->user(), ['service' => $connection->service]);

        Inertia::flash('toast', ['type' => 'success', 'message' => __('Connection added.')]);

        return redirect(self::ownerRoute($owner, 'connections.index'));
    }

    /**
     * Change a connection. A secret left blank is kept. An AI connection may
     * become another AI service, keeping its key; anything else stays the
     * service it is, since its secrets mean nothing to another.
     */
    public function update(Request $request, Connection $connection): RedirectResponse
    {
        Gate::authorize('update', $connection);

        $service = (string) $request->input('service');
        $sameKind = $service === $connection->service || ($connection->isAi() && in_array($service, Services::ai(), true));
        $saved = $sameKind ? ($connection->secrets ?? []) : [];

        $validated = $request->validate([
            'name' => ['required', 'string', 'max:60'],
            'service' => ['required', Rule::in($connection->isAi() ? Services::ai() : [$connection->service])],
            ...Services::rules($service, $saved),
        ], Services::messages(), Services::attributes($service));

        $before = [
            'name' => $connection->name,
            'service' => $connection->service,
            'settings' => $connection->settings ?? [],
            'secrets' => $connection->secrets ?? [],
        ];

        $connection->fill([
            'name' => $validated['name'],
            'service' => $validated['service'],
            'settings' => Services::settings($validated['service'], $validated['settings'] ?? [], $sameKind ? $before['settings'] : []),
        ]);
        $connection->secrets = Services::secrets($validated['service'], $validated['secrets'] ?? [], $saved) ?: null;
        PromptxSignIn::spend($connection);
        $connection->save();
        self::rememberTry($request, $connection);

        // Which fields changed, never what they hold
        $changed = [
            ...($before['name'] !== $connection->name ? ['name'] : []),
            ...($before['service'] !== $connection->service ? ['service'] : []),
            ...self::changedKeys($before['settings'], $connection->settings ?? []),
            ...self::changedKeys($before['secrets'], $connection->secrets ?? []),
        ];

        if ($changed !== []) {
            Audit::record($connection, 'connection.changed', $request->user(), ['fields' => $changed]);
        }

        Inertia::flash('toast', ['type' => 'success', 'message' => __('Connection saved.')]);

        return redirect(self::ownerRoute($connection->owner(), 'connections.index'));
    }

    /**
     * Remove a connection; the chats that used it stay, without an agent.
     */
    public function destroy(Request $request, Connection $connection): RedirectResponse
    {
        Gate::authorize('delete', $connection);

        Audit::record($connection, 'connection.removed', $request->user(), ['service' => $connection->service]);
        $connection->delete();

        Inertia::flash('toast', ['type' => 'success', 'message' => __('Connection removed.')]);

        return redirect(self::ownerRoute($connection->owner(), 'connections.index'));
    }

    /**
     * Whether a saved connection still works.
     */
    public function test(Connection $connection, ConnectionCheck $check): JsonResponse
    {
        Gate::authorize('update', $connection);

        $result = $check->run($connection);
        $connection->rememberCheck($result);

        return response()->json($result);
    }

    /**
     * How a Telegram bot's webhook stands (#160), as Telegram says it now:
     * where it sends, how many messages wait, its last error and when.
     */
    public function webhook(Connection $connection): JsonResponse
    {
        Gate::authorize('update', $connection);

        if ($connection->service !== Services::TELEGRAM) {
            return response()->json(['message' => __('Only a Telegram bot has a webhook to show.')], 422);
        }

        $state = TelegramHook::of($connection);

        if ($state === null) {
            return response()->json(['message' => __('Telegram couldn\'t be asked just now. Try again in a moment.')], 502);
        }

        if (is_string($state)) {
            return response()->json(['message' => __('Telegram turned the bot down (:said): check its token under Edit.', ['said' => $state])], 422);
        }

        return response()->json($state);
    }

    /**
     * The form tries what was typed before saving it: that try, for exactly
     * the values saved, is the connection's first test. Only what it showed
     * the person is kept -- whether it worked and what was said.
     */
    private static function rememberTry(Request $request, Connection $connection): void
    {
        $tried = Validator::make($request->only('tried'), [
            'tried' => ['nullable', 'array'],
            'tried.ok' => ['required_with:tried', 'boolean'],
            'tried.message' => ['nullable', 'string', 'max:300'],
        ]);

        if ($tried->fails() || ! is_array($request->input('tried'))) {
            return;
        }

        $connection->rememberCheck([
            'ok' => (bool) $request->boolean('tried.ok'),
            'message' => (string) $request->input('tried.message', ''),
        ]);
    }

    /**
     * The models a saved AI connection offers, for choosing one in a chat.
     */
    public function models(Connection $connection, AiClient $ai): JsonResponse
    {
        Gate::authorize('view', $connection);

        if (! $connection->isAi()) {
            return response()->json(['message' => 'This connection does not answer chats.'], 422);
        }

        try {
            return response()->json($ai->catalog($connection));
        } catch (AiFailed $e) {
            return response()->json(['message' => $e->getMessage()], 422);
        }
    }

    /**
     * Try what is typed in the form before it is saved. Nothing is kept. A
     * secret left blank while changing a saved connection is that
     * connection's own, so it need not be typed again. A value of the wrong
     * shape is an answer to the question asked, like a host that fails, so it
     * comes back as ok: false rather than as an error.
     */
    public function check(Request $request, ConnectionCheck $check): JsonResponse
    {
        $owner = $this->owner($request, 'contribute');

        $request->validate([
            'service' => ['required', Rule::in(array_keys(Services::all()))],
            // A saved connection is only ever one of this owner's
            'connection' => ['nullable', 'string'],
        ]);

        $service = (string) $request->input('service');
        $fields = Validator::make(
            $request->only(['settings', 'secrets']),
            Services::rules($service, complete: false),
            Services::messages(),
            Services::attributes($service),
        );

        if ($fields->fails()) {
            return response()->json(['ok' => false, 'message' => $fields->errors()->first()]);
        }

        $validated = [...$fields->validated(), 'service' => $service, 'connection' => $request->input('connection')];

        $saved = $this->saved($owner, $validated['connection'] ?? null);

        $tried = new Connection([
            'service' => $validated['service'],
            'settings' => Services::settings($validated['service'], $validated['settings'] ?? [], $saved->settings ?? []),
        ]);
        $tried->secrets = Services::secrets($validated['service'], $validated['secrets'] ?? [], $saved->secrets ?? []);

        return response()->json($check->run($tried));
    }

    /**
     * @throws ValidationException when the owner has no such connection
     */
    private function saved(Owner $owner, ?string $refId): ?Connection
    {
        if ($refId === null) {
            return null;
        }

        return $owner->connections()->where('ref_id', $refId)->first()
            ?? throw ValidationException::withMessages(['connection' => 'There is no such connection.']);
    }

    /**
     * What the page is told of a connection: its settings, and which secrets
     * it holds -- never what they are. Only one that is given to the service
     * by hand, like GitHub's webhook secret, is shown, to whoever may manage it.
     *
     * @return array<string, mixed>
     */
    private function describe(Connection $connection, bool $manage): array
    {
        return [
            ...$connection->only(['ref_id', 'name', 'service']),
            'settings' => (object) ($connection->settings ?? []),
            'saved_secrets' => array_keys($connection->secrets ?? []),
            'added_by' => $connection->creator?->name,
            'created_at' => $connection->created_at,
            'hook' => self::hookOf($connection, $manage),
            'sign_in' => SignIns::describe($connection),
            // How its last test went; null before it was ever tested
            'check' => $connection->checked_at === null ? null : [
                'ok' => (bool) $connection->check_ok,
                'message' => $connection->check_message,
                'at' => $connection->checked_at->toIso8601String(),
            ],
        ];
    }

    /**
     * Where a bot or channel sends what it is told, for its page to show:
     * LINE's is pasted into LINE's console; Telegram's is set by the app when
     * a workflow using the bot is switched on. The address is null while
     * nothing outside can reach the app (WORKFLOWS_PUBLIC_URL).
     *
     * @return array{url: string|null, set: string, hint?: string, secret?: string}|null
     */
    private static function hookOf(Connection $connection, bool $manage): ?array
    {
        return match (true) {
            $connection->service === Services::WHATSAPP => [
                'url' => Hooks::url("whatsapp/{$connection->ref_id}"),
                'set' => 'by_hand',
                'hint' => 'In the Meta app, under WhatsApp → Configuration → Webhook: paste it as the Callback URL, with the verify token '.WhatsAppApi::verifyToken($connection).', then subscribe to "messages".',
            ],
            // Signed in, an account's comments and messages and a profile's replies can start a workflow: where Meta is told to send them
            $connection->service === Services::INSTAGRAM && ! InstagramSignIn::byFacebook($connection) && InstagramSignIn::signedIn($connection) !== null => [
                'url' => Hooks::url("instagram/{$connection->ref_id}"),
                'set' => 'by_hand',
                'hint' => 'For a workflow to start on a comment or a message: in the Meta app, under Instagram → API setup with Instagram login → Configure webhooks, paste it as the Callback URL, with the verify token '.Meta::verifyToken($connection).', then subscribe to "comments" and "mentions", and for messages to "messages", "messaging_postbacks" and "message_reactions". Meta sends only once the app is live: from one not published yet, nothing but its own test arrives.',
            ],
            $connection->service === Services::THREADS && ThreadsSignIn::signedIn($connection) !== null => [
                'url' => Hooks::url("threads/{$connection->ref_id}"),
                'set' => 'by_hand',
                'hint' => 'For a workflow to start on a reply: in the Meta app, under the Threads use case → Settings, with webhooks added, paste it as the Callback URL, with the verify token '.Meta::verifyToken($connection).', then subscribe to "replies". Meta sends only once the app is live.',
            ],
            $connection->service === Services::CHANNEL => [
                'url' => Hooks::url("channel/{$connection->ref_id}"),
                'set' => 'by_hand',
                'hint' => 'The platform posts each message here as JSON, signed with the shared secret: {"id": its own id, "chat": {"id", "title"}, "sender": {"id", "name", "picture"}, "text", "files": [addresses], "location": {"lat", "lng", "title", "address"}} -- or several as {"messages": […]}. Only chat.id is needed, and one of text, files or location.',
            ],
            $connection->service === Services::STRIPE => [
                'url' => Hooks::url("stripe/{$connection->ref_id}"),
                'set' => 'by_hand',
                'hint' => 'For a workflow to start on what happens in Stripe: in the Dashboard, under Developers → Webhooks → Add endpoint, paste it as the Endpoint URL and pick the events to send (checkout.session.completed, payment_intent.succeeded…), then copy the endpoint\'s Signing secret (whsec_…) into this connection.',
            ],
            $connection->service === Services::SCB => [
                'url' => Hooks::url('scb/'.$connection->ref_id.'/'.ScbCall::hookToken($connection)),
                'set' => 'by_hand',
                'hint' => 'For a workflow to start on a payment: on developer.scb, in the app\'s merchant profile, paste it as the Payment Confirmation Endpoint. SCB sends there the payments to QRs and app payment links whose third reference begins with the app\'s prefix. Keep the address to yourself: SCB does not sign what it sends, so the address is the secret.',
            ],
            $connection->service === Services::BBL => [
                'url' => Hooks::url("bbl/{$connection->ref_id}"),
                'set' => 'by_hand',
                'hint' => 'For a workflow to start on a payment: give the bank this address as the notification URL, with the connection\'s notification username and password, which it signs in with.',
            ],
            $connection->service === Services::KBANK => [
                'url' => Hooks::url("kbank/{$connection->ref_id}/".KbankCall::hookToken($connection)),
                'set' => 'by_hand',
                'hint' => 'For a workflow to start when a QR payment is paid: give KBank this address as the app\'s payment notification (callback) URL, on the K API portal or through KBank. It carries a key of this connection\'s own, so keep it to KBank.',
            ],
            $connection->service === Services::OPN => [
                'url' => Hooks::url("opn/{$connection->ref_id}"),
                'set' => 'by_hand',
                'hint' => 'For a workflow to start on a payment: in Opn\'s dashboard, under Webhooks, paste it as the endpoint, and give the connection its webhook secret. Test and live each have their own.',
            ],
            $connection->service === Services::TWOC2P => [
                'url' => TwoC2PCall::hookUrl($connection),
                'set' => 'by_app',
                'hint' => 'Each payment a 2C2P step asks for tells 2C2P this address: nothing needs setting up.',
            ],
            $connection->service === Services::GBPRIMEPAY => [
                'url' => GbPrimePayCall::hookUrl($connection),
                'set' => 'by_app',
                'hint' => 'Each payment a GB Prime Pay step asks for tells GB Prime Pay this address: nothing needs setting up.',
            ],
            $connection->service === Services::GITHUB => [
                'url' => Hooks::url("github/{$connection->ref_id}"),
                'set' => 'by_hand',
                'hint' => 'For a workflow to start on what happens in a repository: in its Settings → Webhooks → Add webhook (or an organisation\'s, for all of its repositories), paste it as the Payload URL, choose application/json, paste the secret as the Secret, and pick the events the workflow starts on -- Pull requests and Pull request reviews, say. GitHub then sends a ping: a green tick under Recent Deliveries means the two match.',
                ...$manage ? ['secret' => GithubCall::webhookSecret($connection)] : [],
            ],
            $connection->service === 'line' => ['url' => Hooks::url("line/{$connection->ref_id}"), 'set' => 'by_hand'],
            $connection->service === 'telegram' && $connection->setting('receive') !== 'poll' => ['url' => Hooks::url("telegram/{$connection->ref_id}"), 'set' => 'by_app'],
            default => null,
        };
    }

    /**
     * The fields of two sets that differ, by name.
     *
     * @param  array<string, mixed>  $was
     * @param  array<string, mixed>  $is
     * @return list<string>
     */
    private static function changedKeys(array $was, array $is): array
    {
        return array_values(array_filter(
            array_unique([...array_keys($was), ...array_keys($is)]),
            fn (string $key) => ($was[$key] ?? null) !== ($is[$key] ?? null),
        ));
    }
}
