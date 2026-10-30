<?php

namespace App\Support\Connections;

use App\Models\Connection;
use App\Support\Agents\Toolbox;
use App\Support\Ai\AiClient;
use App\Support\Ai\AiFailed;
use App\Support\Outside\Imap\ImapFailed;
use App\Support\Outside\Imap\ImapMailboxes;
use App\Support\Outside\RemoteDownload;
use App\Support\Outside\RemoteDownloadFailed;
use App\Support\Outside\SmtpTransports;
use App\Support\Workflow\Steps\BblCall;
use App\Support\Workflow\Steps\CloudflareCall;
use App\Support\Workflow\Steps\DiscordCall;
use App\Support\Workflow\Steps\GbPrimePayCall;
use App\Support\Workflow\Steps\GithubCall;
use App\Support\Workflow\Steps\HostingCall;
use App\Support\Workflow\Steps\OpnCall;
use App\Support\Workflow\Steps\OracleCall;
use App\Support\Workflow\Steps\ScbCall;
use App\Support\Workflow\Steps\StepFailed;
use App\Support\Workflow\Steps\StripeCall;
use App\Support\Workflow\Steps\TailscaleCall;
use App\Support\Workflow\Steps\TunnelCall;
use App\Support\Workflow\Steps\TwoC2PCall;
use Illuminate\Http\Client\ConnectionException;
use Illuminate\Http\Client\Response;
use Illuminate\Support\Facades\Http;
use Symfony\Component\Mailer\Exception\TransportExceptionInterface;
use Symfony\Component\Mailer\Transport\Smtp\SmtpTransport;

/**
 * Whether a connection works, asked of the service itself in the cheapest
 * way it offers: the models a host lists, the bot Telegram says a token is,
 * the channel LINE says a token opens, the member or the Page a sign-in is
 * of, the number WhatsApp says a token speaks for, what is left of a search
 * key's allowance, the way into a PromptX account's flows. A failure is an
 * answer too, so it comes back as ok: false rather than as an error. A token
 * is never repeated in what comes back, even when the service says it.
 */
class ConnectionCheck
{
    public function __construct(private AiClient $ai) {}

    /**
     * @return array{ok: bool, message: string, models?: list<string>, free?: list<string>|null}
     */
    public function run(Connection $connection): array
    {
        if ($connection->isAi()) {
            return $this->ai($connection);
        }

        return match ($connection->service) {
            Services::TELEGRAM => $this->telegram($connection),
            Services::LINE => $this->line($connection),
            Services::LINKEDIN => $this->linkedin($connection),
            Services::FACEBOOK => $this->signedIn($connection, fn () => Http::timeout(10)->acceptJson()->withToken($connection->secret('page_token') ?? '')
                ->get(Meta::FACEBOOK.'/'.$connection->setting('page_id'), ['fields' => 'name']), 'name'),
            Services::INSTAGRAM => $this->signedIn($connection, fn () => Http::timeout(10)->acceptJson()
                ->get(InstagramSignIn::account($connection), ['fields' => 'username', 'access_token' => $connection->secret('access_token')]), 'username'),
            Services::THREADS => $this->signedIn($connection, fn () => Http::timeout(10)->acceptJson()
                ->get(Meta::THREADS.'/me', ['fields' => 'username', 'access_token' => $connection->secret('access_token')]), 'username'),
            Services::WHATSAPP => $this->whatsapp($connection),
            Services::SERPAPI => $this->serpapi($connection),
            Services::TAVILY => $this->tavily($connection),
            Services::CLOUDFLARE => $this->cloud(fn () => $this->cloudflare($connection)),
            Services::TAILSCALE => $this->cloud(fn () => $this->tailscale($connection)),
            Services::ORACLE => $this->cloud(fn () => $this->oracle($connection)),
            Services::DIGITALOCEAN => $this->cloud(fn () => ['ok' => true, 'message' => 'Works, as '.(HostingCall::ask('digitalocean', $connection, 'GET', '/account')['account']['email'] ?? 'the token\'s account').'.']),
            Services::HETZNER => $this->cloud(fn () => ['ok' => true, 'message' => 'Works: '.count((array) (HostingCall::ask('hetzner', $connection, 'GET', '/servers')['servers'] ?? [])).' servers in the project.']),
            Services::VULTR => $this->cloud(fn () => ['ok' => true, 'message' => 'Works, as '.(HostingCall::ask('vultr', $connection, 'GET', '/account')['account']['email'] ?? 'the key\'s account').'.']),
            Services::LINODE => $this->cloud(fn () => ['ok' => true, 'message' => 'Works, as '.(HostingCall::ask('linode', $connection, 'GET', '/profile')['username'] ?? 'the token\'s user').'.']),
            Services::DISCORD_BOT => $this->cloud(fn () => ['ok' => true, 'message' => 'Works, as '.(DiscordCall::ask($connection, 'GET', '/users/@me')['username'] ?? 'the bot').', in '.count(DiscordCall::ask($connection, 'GET', '/users/@me/guilds')).' servers.']),
            Services::NGROK => $this->tunnelCheck(fn () => TunnelCall::ngrok($connection)->get(TunnelCall::NGROK.'/endpoints'), fn (array $body) => count((array) ($body['endpoints'] ?? [])).' endpoints online'),
            Services::ZEROTIER => $this->tunnelCheck(fn () => TunnelCall::zerotier($connection)->get(TunnelCall::ZEROTIER.'/network'), fn (array $body) => count($body).' networks'),
            Services::GITHUB => $this->github($connection),
            Services::STRIPE => $this->stripe($connection),
            Services::SCB => $this->bankToken(fn () => ScbCall::token($connection), $connection),
            Services::BBL => $this->bankToken(fn () => BblCall::token($connection), $connection),
            Services::OPN => $this->gateway(fn () => OpnCall::ask($connection, 'GET', '/account'), OpnCall::testing($connection)),
            Services::TWOC2P => $this->gateway(fn () => TwoC2PCall::payment($connection, 'ZYCHECK'.now()->format('ymdHis')), TwoC2PCall::testing($connection)),
            Services::GBPRIMEPAY => $this->gateway(fn () => GbPrimePayCall::status($connection, 'ZYCHECK'.now()->format('ymdHi')), GbPrimePayCall::testing($connection)),
            Services::PROMPTX => $this->promptx($connection),
            Services::MCP => $this->mcp($connection),
            Services::IMAP => $this->imap($connection),
            Services::SMTP => $this->smtp($connection),
            default => ['ok' => true, 'message' => 'Nothing to try ahead: it is checked when it is used.'],
        };
    }

    /**
     * @return array{ok: bool, message: string, models?: list<string>, free?: list<string>|null}
     */
    private function ai(Connection $connection): array
    {
        if (($connection->setting('base_url') ?? '') === '') {
            return ['ok' => false, 'message' => 'Give the address of the host.'];
        }

        try {
            $catalog = $this->ai->catalog($connection);
        } catch (AiFailed $e) {
            return ['ok' => false, 'message' => $e->getMessage()];
        }

        $count = count($catalog['models']);

        return ['ok' => true, 'message' => "Works: {$count} ".($count === 1 ? 'model' : 'models').' available.', ...$catalog];
    }

    /**
     * Connected and signed in, as "Send an email" will be -- and nothing
     * sent.
     *
     * @return array{ok: bool, message: string}
     */
    private function smtp(Connection $connection): array
    {
        $host = (string) $connection->setting('host');

        try {
            $transport = app(SmtpTransports::class)->for(
                $host,
                (int) ($connection->setting('port') ?: 587),
                (string) ($connection->setting('security') ?: 'tls'),
                $connection->setting('username'),
                $connection->secret('password'),
            );
            if ($transport instanceof SmtpTransport) {
                $transport->start();
                $transport->stop();
            }
        } catch (RemoteDownloadFailed $e) {
            return ['ok' => false, 'message' => $e->getMessage()];
        } catch (TransportExceptionInterface $e) {
            $said = (string) preg_replace('/\s+/', ' ', $e->getMessage());

            return ['ok' => false, 'message' => match (true) {
                str_contains($said, 'Connection could not be established') => "Could not reach {$host} on port {$connection->setting('port')}: is it the mail server's own name? Gmail's is smtp.gmail.com.",
                (bool) preg_match('/535|Username and Password not accepted|authentication failed/i', $said) => preg_match('/(^|\.)gmail\.com$/i', $host)
                    ? 'Gmail refused the password: it takes an app password (Google Account, Security, App passwords), not the one you sign in with.'
                    : "{$host} refused the user name or password.",
                default => mb_strimwidth($said, 0, 300, '…'),
            }];
        }

        return ['ok' => true, 'message' => 'Works: connected and signed in. Nothing was sent.'];
    }

    /**
     * Signed in, and the inbox opened: what "An email comes in" will do.
     *
     * @return array{ok: bool, message: string}
     */
    private function imap(Connection $connection): array
    {
        try {
            $mailbox = app(ImapMailboxes::class)->of($connection);

            try {
                $mailbox->open('INBOX');
            } finally {
                $mailbox->close();
            }
        } catch (ImapFailed $e) {
            return ['ok' => false, 'message' => $e->getMessage()];
        }

        return ['ok' => true, 'message' => 'Works: signed in, and the inbox opened.'];
    }

    /**
     * @return array{ok: bool, message: string}
     */
    private function telegram(Connection $connection): array
    {
        try {
            $response = Telegram::http(10)->withoutRedirecting()->acceptJson()->get(Telegram::method($connection, 'getMe'));
        } catch (ConnectionException) {
            return ['ok' => false, 'message' => 'Could not reach Telegram.'];
        }

        if ($response->successful() && $response->json('ok') === true) {
            $name = $response->json('result.username');

            return ['ok' => true, 'message' => is_string($name) ? "Works: this is @{$name}." : 'Works.'];
        }

        return ['ok' => false, 'message' => in_array($response->status(), [401, 404], true)
            ? 'Telegram does not know this token.'
            : "Telegram answered with {$response->status()}."];
    }

    /**
     * @return array{ok: bool, message: string}
     */
    private function line(Connection $connection): array
    {
        try {
            $response = Line::http($connection, 10)->withoutRedirecting()->acceptJson()->get(Line::api('info'));
        } catch (ConnectionException) {
            return ['ok' => false, 'message' => 'Could not reach LINE.'];
        }

        if ($response->successful()) {
            $name = $response->json('displayName');

            return ['ok' => true, 'message' => is_string($name) ? "Works: this is “{$name}”." : 'Works.'];
        }

        return ['ok' => false, 'message' => $response->status() === 401
            ? 'LINE refused the channel access token.'
            : "LINE answered with {$response->status()}."];
    }

    /**
     * Its client id and secret can only be tried by signing in, so until
     * then there is nothing to ask; after, LinkedIn says who the sign-in is of.
     *
     * @return array{ok: bool, message: string}
     */
    private function linkedin(Connection $connection): array
    {
        $until = LinkedInSignIn::until($connection);

        if ($until === null) {
            return ['ok' => true, 'message' => 'Nothing to try yet: once it is saved, sign in with LinkedIn.'];
        }

        if ($until->isPast()) {
            return ['ok' => false, 'message' => "Its sign-in ran out on {$until->toFormattedDayDateString()}: sign in with LinkedIn again."];
        }

        try {
            $response = LinkedInSignIn::who($connection->secret('access_token') ?? '');
        } catch (ConnectionException) {
            return ['ok' => false, 'message' => 'Could not reach LinkedIn.'];
        }

        if ($response->successful()) {
            $name = $response->json('name');

            return ['ok' => true, 'message' => (is_string($name) ? "Works: signed in as {$name}" : 'Works')." until {$until->toFormattedDayDateString()}."];
        }

        return ['ok' => false, 'message' => $response->status() === 401
            ? 'LinkedIn no longer takes this sign-in: sign in with LinkedIn again.'
            : "LinkedIn answered with {$response->status()}."];
    }

    /**
     * One signed in on its service's own pages (SignIns): nothing to ask
     * until it is, then the service says who the sign-in is of. One near its
     * end that can be made new is, first.
     *
     * @param  callable(): Response  $ask
     * @return array{ok: bool, message: string}
     */
    private function signedIn(Connection $connection, callable $ask, string $named): array
    {
        /** @var class-string<SignsIn> $signIn */
        $signIn = SignIns::for($connection->service);
        $service = $connection->label();

        if (is_subclass_of($signIn, ProfileSignIn::class)) {
            $signIn::refresh($connection);
        }

        $who = $signIn::signedIn($connection);
        $until = $who['until'] ?? null;

        if ($who === null) {
            return ['ok' => true, 'message' => "Nothing to try yet: once it is saved, sign in with {$service}."];
        }

        if ($until?->isPast()) {
            return ['ok' => false, 'message' => "Its sign-in ran out on {$until->toFormattedDayDateString()}: sign in with {$service} again."];
        }

        try {
            $response = $ask();
        } catch (ConnectionException) {
            return ['ok' => false, 'message' => "Could not reach {$service}."];
        }

        if (! $response->successful()) {
            return ['ok' => false, 'message' => "{$service} no longer takes this sign-in ({$response->status()}): sign in with {$service} again."];
        }

        $name = $response->json($named);

        return ['ok' => true, 'message' => (is_string($name) ? "Works: signed in as {$name}" : 'Works').($until === null ? '.' : " until {$until->toFormattedDayDateString()}.")];
    }

    /**
     * @return array{ok: bool, message: string}
     */
    private function whatsapp(Connection $connection): array
    {
        try {
            $response = Http::timeout(10)->acceptJson()->withToken($connection->secret('access_token') ?? '')
                ->get(Meta::FACEBOOK.'/'.rawurlencode((string) $connection->setting('phone_number_id')), ['fields' => 'display_phone_number,verified_name']);
        } catch (ConnectionException) {
            return ['ok' => false, 'message' => 'Could not reach WhatsApp.'];
        }

        if ($response->successful()) {
            $number = $response->json('display_phone_number');
            $name = $response->json('verified_name');

            return ['ok' => true, 'message' => 'Works'.(is_string($number) ? ": this is {$number}".(is_string($name) && $name !== '' ? " ({$name})" : '') : '').'.'];
        }

        return ['ok' => false, 'message' => in_array($response->status(), [401, 403], true) || $response->json('error.code') === 190
            ? 'WhatsApp refused the access token: the one from API Setup lasts a day.'
            : 'WhatsApp said: '.Meta::said($response)];
    }

    /**
     * Whether a payment gateway answers the connection's keys -- asked
     * after its account, or a payment that is not there -- and whether it
     * is a test one.
     *
     * @param  callable(): mixed  $ask
     * @return array{ok: bool, message: string}
     */
    private function gateway(callable $ask, bool $testing): array
    {
        try {
            $ask();
        } catch (StepFailed $e) {
            return ['ok' => false, 'message' => $e->getMessage()];
        }

        return ['ok' => true, 'message' => $testing ? 'Works: in test mode, so nothing is really paid.' : 'Works: live, so payments are real.'];
    }

    /**
     * Whether a bank gives the app a token (SCB, Bangkok Bank): its key
     * and secret are right, and it is set to the right place.
     *
     * @param  callable(): string  $token
     * @return array{ok: bool, message: string}
     */
    private function bankToken(callable $token, Connection $connection): array
    {
        try {
            $token();
        } catch (StepFailed $e) {
            return ['ok' => false, 'message' => $e->getMessage()];
        }

        return ['ok' => true, 'message' => $connection->setting('env') === 'production'
            ? 'Works: for real, so payments are real.'
            : 'Works: the bank\'s sandbox, so nothing is really paid.'];
    }

    /**
     * The balance, which every key may read: whether the key works, and
     * whether it is live or for trying out.
     *
     * @return array{ok: bool, message: string}
     */
    private function stripe(Connection $connection): array
    {
        try {
            $response = StripeCall::http($connection)->get(StripeCall::API.'/balance');
        } catch (ConnectionException) {
            return ['ok' => false, 'message' => 'Could not reach Stripe.'];
        }

        if (! $response->successful()) {
            return ['ok' => false, 'message' => match ($response->status()) {
                401 => 'Stripe does not know this key.',
                403 => 'Works, but this restricted key may not read the balance: give it Balance read, or the steps may fail the same way.',
                default => "Stripe answered with {$response->status()}.",
            }];
        }

        return ['ok' => true, 'message' => $response->json('livemode') ? 'Works: a live key, so payments are real.' : 'Works: a test key, so nothing is really charged.'];
    }

    /**
     * Who the token is, and how many calls it has left this hour -- or, with
     * none, that it only hears what GitHub sends.
     *
     * @return array{ok: bool, message: string}
     */
    private function github(Connection $connection): array
    {
        if (blank($connection->secret('token'))) {
            return ['ok' => true, 'message' => 'No token: it starts workflows on what GitHub sends, and steps that act on GitHub need one.'];
        }

        try {
            $response = Http::timeout(10)->acceptJson()->withToken($connection->secret('token'))
                ->withHeaders(['X-GitHub-Api-Version' => '2022-11-28'])->withUserAgent(RemoteDownload::userAgent())
                ->get(GithubCall::API.'/user');
        } catch (ConnectionException) {
            return ['ok' => false, 'message' => 'Could not reach GitHub.'];
        }

        if (! $response->successful()) {
            return ['ok' => false, 'message' => $response->status() === 401 ? 'GitHub does not know this token, or it has run out.' : "GitHub answered with {$response->status()}."];
        }

        $left = $response->header('X-RateLimit-Remaining');

        return ['ok' => true, 'message' => 'Works: signed in as '.$response->json('login').(is_numeric($left) ? ', '.number_format((int) $left).' calls left this hour' : '').'.'];
    }

    /**
     * Asking of its account is free, and says how many searches are left.
     *
     * @return array{ok: bool, message: string}
     */
    private function serpapi(Connection $connection): array
    {
        try {
            $response = Http::timeout(10)->acceptJson()->get('https://serpapi.com/account.json', ['api_key' => $connection->secret('api_key') ?? '']);
        } catch (ConnectionException) {
            return ['ok' => false, 'message' => 'Could not reach SerpApi.'];
        }

        if (! $response->successful()) {
            return ['ok' => false, 'message' => $response->status() === 401 ? 'SerpApi does not know this key.' : "SerpApi answered with {$response->status()}."];
        }

        $left = $response->json('total_searches_left');
        $plan = $response->json('plan_name');

        return ['ok' => true, 'message' => 'Works'.(is_numeric($left) ? ': '.number_format((int) $left).((int) $left === 1 ? ' search' : ' searches').' left'.(is_string($plan) && $plan !== '' ? " ({$plan})" : '') : '').'.'];
    }

    /**
     * A password typed is tried by signing in with it, and nothing is kept;
     * without one, the sign-in it holds. Either way PromptX is asked for the
     * way into its flows, which every step needs.
     *
     * @return array{ok: bool, message: string}
     */
    private function promptx(Connection $connection): array
    {
        $password = $connection->secret('password');

        if ($password !== null) {
            $signedIn = PromptxSignIn::signIn((string) $connection->setting('login'), $password);

            if (is_string($signedIn)) {
                return ['ok' => false, 'message' => $signedIn];
            }

            $token = $signedIn['access_token'];
        } else {
            $token = PromptxSignIn::accountToken($connection);

            if ($token === null) {
                return ['ok' => false, 'message' => $connection->secret('refresh_token') === null ? 'Type the password to sign in.' : 'PromptX no longer takes its sign-in: type the password to sign in again.'];
            }
        }

        try {
            $response = Http::timeout(25)->acceptJson()->withToken($token)->get(PromptxSignIn::ACCOUNT.'/workflow-api/v1/get-user');
        } catch (ConnectionException) {
            return ['ok' => false, 'message' => 'Could not reach PromptX.'];
        }

        if (! $response->successful() || blank($response->json('wfAuth.accessToken'))) {
            return ['ok' => false, 'message' => "PromptX signed in, but gave no way into its flows: it answered with {$response->status()}."];
        }

        $claims = PromptxSignIn::claims($token);
        $name = trim(($claims['firstname'] ?? '').' '.($claims['lastname'] ?? '')) ?: ($claims['email'] ?? '');

        return ['ok' => true, 'message' => $name !== '' ? "Works: signed in as {$name}." : 'Works.'];
    }

    /**
     * Asking what it has used is free, and says what is left of its credits.
     *
     * @return array{ok: bool, message: string}
     */
    private function tavily(Connection $connection): array
    {
        try {
            $response = Http::timeout(10)->acceptJson()->withToken($connection->secret('api_key') ?? '')->get('https://api.tavily.com/usage');
        } catch (ConnectionException) {
            return ['ok' => false, 'message' => 'Could not reach Tavily.'];
        }

        if (! $response->successful()) {
            return ['ok' => false, 'message' => $response->status() === 401 ? 'Tavily does not know this key.' : "Tavily answered with {$response->status()}."];
        }

        $used = $response->json('account.plan_usage');
        $limit = $response->json('account.plan_limit');
        $plan = $response->json('account.current_plan');

        return ['ok' => true, 'message' => 'Works'.(is_numeric($used) && is_numeric($limit) ? ': '.number_format((int) $used).' of '.number_format((int) $limit).' credits used'.(is_string($plan) && $plan !== '' ? " ({$plan})" : '') : '').'.'];
    }

    /**
     * A cloud account's check, its own refusal said as it is.
     *
     * @param  callable(): array{ok: bool, message: string}  $check
     * @return array{ok: bool, message: string}
     */
    private function cloud(callable $check): array
    {
        try {
            return $check();
        } catch (StepFailed $e) {
            return ['ok' => false, 'message' => $e->getMessage()];
        }
    }

    /**
     * A tunnel service's key tried by a call that only asks.
     *
     * @param  callable(): Response  $call
     * @param  callable(array<mixed>): string  $says
     * @return array{ok: bool, message: string}
     */
    private function tunnelCheck(callable $call, callable $says): array
    {
        try {
            $response = $call();
        } catch (ConnectionException) {
            return ['ok' => false, 'message' => 'Could not reach it.'];
        } catch (StepFailed $e) {
            return ['ok' => false, 'message' => $e->getMessage()];
        }

        return $response->successful()
            ? ['ok' => true, 'message' => 'Works: '.$says((array) $response->json()).'.']
            : ['ok' => false, 'message' => in_array($response->status(), [401, 403], true) ? 'The key was refused.' : "It answered with {$response->status()}."];
    }

    /**
     * Cloudflare: the token is live, and the domains it may work on.
     *
     * @return array{ok: bool, message: string}
     */
    private function cloudflare(Connection $connection): array
    {
        $account = (string) ($connection->settings['account_id'] ?? '');

        // A token made for an account is checked there; one made for a user, at the user's
        try {
            $token = CloudflareCall::ask($connection, 'GET', '/user/tokens/verify');
        } catch (StepFailed $e) {
            $token = $account !== '' ? CloudflareCall::ask($connection, 'GET', "/accounts/{$account}/tokens/verify") : throw $e;
        }

        if (($token['status'] ?? null) !== 'active') {
            return ['ok' => false, 'message' => 'Cloudflare says the token is '.($token['status'] ?? 'not active').'.'];
        }

        $zones = array_filter(array_map(fn ($zone) => is_array($zone) ? ($zone['name'] ?? null) : null, CloudflareCall::ask($connection, 'GET', '/zones', ['per_page' => 50])), is_string(...));

        return ['ok' => true, 'message' => $zones === [] ? 'Works, but it can see no domain.' : 'Works: '.implode(', ', array_slice($zones, 0, 5)).(count($zones) > 5 ? ' and '.(count($zones) - 5).' more' : '').'.'];
    }

    /**
     * Tailscale: the token reads the tailnet, and how many devices are on it.
     *
     * @return array{ok: bool, message: string}
     */
    private function tailscale(Connection $connection): array
    {
        try {
            $response = TailscaleCall::http($connection)->get(TailscaleCall::API.'/tailnet/'.rawurlencode(TailscaleCall::tailnet($connection)).'/devices');
        } catch (ConnectionException) {
            return ['ok' => false, 'message' => 'Could not reach Tailscale.'];
        }

        if (! $response->successful()) {
            return ['ok' => false, 'message' => $response->status() === 401 ? 'Tailscale does not know this token, or it has run out.' : "Tailscale answered with {$response->status()}."];
        }

        $count = count((array) $response->json('devices', []));

        return ['ok' => true, 'message' => "Works: {$count} ".($count === 1 ? 'device' : 'devices').' on the tailnet.'];
    }

    /**
     * Oracle Cloud: the API key signs, and whose it is.
     *
     * @return array{ok: bool, message: string}
     */
    private function oracle(Connection $connection): array
    {
        $user = OracleCall::ask($connection, 'GET', OracleCall::base($connection, 'identity').'/users/'.rawurlencode((string) ($connection->settings['user'] ?? '')));

        return ['ok' => true, 'message' => 'Works, as '.($user['name'] ?? 'the key\'s user').'.'];
    }

    /**
     * An MCP server: reached, and how many tools it offers.
     *
     * @return array{ok: bool, message: string}
     */
    private function mcp(Connection $connection): array
    {
        try {
            $client = Toolbox::client($connection);
            $count = $client->tools()->count();
            $client->disconnect();

            return ['ok' => true, 'message' => "Works: it offers {$count} ".($count === 1 ? 'tool' : 'tools').'.'];
        } catch (\Throwable $e) {
            return ['ok' => false, 'message' => 'It could not be asked: '.mb_strimwidth($e->getMessage(), 0, 200, '…')];
        }
    }
}
