<?php

namespace App\Support\Workflow\Steps;

use App\Models\Connection;
use App\Support\Connections\Services;
use App\Support\Outside\RemoteDownload;
use App\Support\Workflow\References;
use Illuminate\Http\Client\ConnectionException;
use Illuminate\Http\Client\Response;
use Illuminate\Support\Facades\Http;

/**
 * Dynamic DNS: a name kept pointing at an address that moves. Each call a
 * service offers is a kind of step of its own (ServiceKinds names them;
 * this runs them): DuckDNS's name pointed, cleared or given a TXT record;
 * a name pointed on No-IP, Dynu, Hurricane Electric or any server that
 * speaks dyndns2 (their shared way: "good", "nochg" or what is wrong, a
 * line a name), on deSEC, dynv6, FreeDNS, Namecheap or ClouDNS.
 *
 * Unless told to send it anyway, a name already where it is to point is
 * left alone: looked up first, nothing sent -- these services block a
 * client that keeps sending what they have. A call that never reached them
 * is made again; one that was not answered in time is not, as it may have
 * moved the name already.
 */
final class DdnsCall implements Step
{
    private const DUCKDNS = 'https://www.duckdns.org/update';

    /** Where each speaker of dyndns2 is asked. */
    private const DYNDNS2 = [
        'noip' => 'https://dynupdate.no-ip.com/nic/update',
        'dynu' => 'https://api.dynu.com/nic/update',
        'he' => 'https://dyn.dns.he.net/nic/update',
    ];

    /** What dyndns2's answers that are not good say, in words: of the service. */
    private const SAYS = [
        'nohost' => 'has no such name on this account',
        'notfqdn' => 'was not given a whole name, like home.example.com',
        'numhost' => 'was given too many names at once',
        'badauth' => 'refused the username or password',
        'badagent' => 'refused this app as a client',
        '!donator' => 'needs a paid account for what was asked',
        'abuse' => 'has blocked this name for too many updates',
        'unknown' => 'could not read what was asked',
    ];

    public function run(StepContext $step): StepResult
    {
        return new StepResult(match ($step->node['type']) {
            'duckdns.update' => self::duckdns($step, clear: false),
            'duckdns.clear' => self::duckdns($step, clear: true),
            'duckdns.txt' => self::duckdnsTxt($step),
            'noip.update', 'dynu.update', 'he.update', 'dyndns.update',
            'desec.update', 'dynv6.update', 'freedns.update', 'namecheap.update', 'cloudns.update' => self::point($step, explode('.', $step->node['type'])[0]),

            default => throw new StepFailed("This app doesn't know the DDNS step \"{$step->node['type']}\"."),
        });
    }

    // --- DuckDNS ---

    /**
     * A DuckDNS name pointed at an address -- the one given, or where the
     * call comes from -- or its addresses cleared.
     *
     * @return array<string, mixed>
     */
    private static function duckdns(StepContext $step, bool $clear): array
    {
        [$connection, $domains] = self::duckdnsNames($step);
        $ip = trim($step->text('ip'));
        $ipv6 = trim($step->text('ipv6'));

        foreach (array_filter([$ip, $ipv6]) as $address) {
            self::address($address);
        }

        $lines = self::duckdnsAsk($connection, [
            'domains' => implode(',', $domains),
            ...$clear ? ['clear' => 'true'] : [],
            ...$ip === '' || $clear ? [] : ['ip' => $ip],
            ...$ipv6 === '' || $clear ? [] : ['ipv6' => $ipv6],
        ]);

        return [
            'ok' => true,
            'names' => array_map(fn (string $name) => "{$name}.duckdns.org", $domains),
            'ip' => ($lines[1] ?? '') !== '' ? $lines[1] : null,
            'ipv6' => ($lines[2] ?? '') !== '' ? $lines[2] : null,
            'changed' => ($lines[3] ?? '') === 'UPDATED',
            'reply' => implode("\n", $lines),
        ];
    }

    /**
     * A DuckDNS name's TXT record set, or cleared: what a certificate's DNS
     * check (Let's Encrypt's) asks to find there.
     *
     * @return array<string, mixed>
     */
    private static function duckdnsTxt(StepContext $step): array
    {
        [$connection, $domains] = self::duckdnsNames($step);
        $clear = $step->setting('do') === 'clear';
        $txt = trim($step->text('txt'));

        if (! $clear && $txt === '') {
            throw new StepFailed('There is no TXT record to set: what it says.');
        }

        $lines = self::duckdnsAsk($connection, [
            'domains' => implode(',', $domains),
            'txt' => $clear ? '' : $txt,
            ...$clear ? ['clear' => 'true'] : [],
        ]);

        return [
            'ok' => true,
            'names' => array_map(fn (string $name) => "{$name}.duckdns.org", $domains),
            'txt' => $clear ? null : (($lines[1] ?? '') !== '' ? $lines[1] : $txt),
            'changed' => ($lines[2] ?? '') === 'UPDATED',
            'reply' => implode("\n", $lines),
        ];
    }

    /**
     * The connection, and the names a step works on: its own, or the
     * connection's usual ones, each without ".duckdns.org".
     *
     * @return array{Connection, list<string>}
     */
    private static function duckdnsNames(StepContext $step): array
    {
        $connection = self::connection($step, Services::DUCKDNS);
        $written = trim($step->text('domains'));
        $domains = self::names($written !== '' ? $written : (string) ($connection->settings['domains'] ?? ''), '.duckdns.org');

        return $domains !== [] ? [$connection, $domains] : throw new StepFailed('There is no name to point: give the step one, or the connection a usual one.');
    }

    /**
     * DuckDNS's answer, line by line, asked to say more than OK -- or why it
     * gave none worth having.
     *
     * @param  array<string, string>  $query
     * @return list<string>
     *
     * @throws StepFailed
     */
    private static function duckdnsAsk(Connection $connection, array $query): array
    {
        $token = (string) $connection->secret('token');

        if ($token === '') {
            throw new StepFailed("\"{$connection->name}\" has no token: give it DuckDNS's.");
        }

        $response = self::get('DuckDNS', fn () => Http::timeout(20)->get(self::DUCKDNS, [...$query, 'token' => $token, 'verbose' => 'true']));
        $lines = array_map(trim(...), explode("\n", trim($response->body())));

        // KO says no more: a token that is not that account's, a name that is not its own
        return $response->successful() && $lines[0] === 'OK'
            ? $lines
            : throw new StepFailed($response->successful()
                ? 'DuckDNS refused it: the token is not this account\'s, or a name is not one of its own.'
                : "DuckDNS answered with {$response->status()}.", retryable: $response->serverError());
    }

    // --- The others: a name pointed, by each service's own call ---

    /**
     * A name pointed at an address -- the one given, or this machine's
     * public one -- by the service the step is of, unless it is there.
     *
     * @return array<string, mixed>
     */
    private static function point(StepContext $step, string $service): array
    {
        $connection = self::connection($step, $service);
        $label = (string) (Services::all()[$service]['label'] ?? $service);
        $written = trim($step->text('hostname'));
        $usual = (string) ($connection->settings['hostname'] ?? $connection->settings['domain'] ?? $connection->settings['zone'] ?? '');
        $names = self::names($written !== '' ? $written : $usual);
        // FreeDNS and ClouDNS name it by their token or link alone
        $named = ! in_array($service, ['freedns', 'cloudns'], true);

        if ($named && $names === []) {
            throw new StepFailed('There is no name to point: give the step one, or the connection a usual one.');
        }

        $ip = trim($step->text('ip'));
        $ipv6 = trim($step->text('ipv6'));

        foreach (array_filter([$ip, $ipv6]) as $address) {
            self::address($address);
        }

        $ip = $ip !== '' ? $ip : PublicAddress::ipv4();

        // Already where it is to point: nothing is sent
        if ($step->setting('always') !== 'yes' && $ipv6 === '' && $names !== []
            && count(array_filter($names, fn (string $name) => RemoteDownload::addressesOf($name) === [$ip])) === count($names)) {
            return ['ok' => true, 'names' => $names, 'ip' => $ip, 'changed' => false, 'sent' => false, 'reply' => null];
        }

        $reply = match ($service) {
            'noip', 'dynu', 'dyndns' => self::dyndns2($connection, $label, $service === 'dyndns' ? self::server($connection) : self::DYNDNS2[$service], (string) $connection->secret('username'), (string) $connection->secret('password'), $names, $ip, $ipv6),
            // Hurricane Electric: each name its own key, one family a call
            'he' => self::hurricane($connection, $names, $ip, $ipv6),
            'desec' => self::desec($connection, $names, $ip, $ipv6),
            'dynv6' => self::dynv6($connection, $names, $ip, $ipv6),
            'freedns' => self::plain($label, fn () => Http::timeout(20)->get('https://sync.afraid.org/u/'.rawurlencode(self::secret($connection, 'token', 'its update token')).'/'), fn (string $body) => ! str_contains($body, "Couldn't find"), 'FreeDNS does not know this token'),
            'namecheap' => self::namecheap($connection, $names, $ip),
            'cloudns' => self::plain($label, fn () => Http::timeout(20)->get(self::cloudnsLink($connection)), fn (string $body) => ! preg_match('/invalid|error|not found/i', $body), 'ClouDNS does not know this link'),
            default => throw new StepFailed("This app doesn't know the DDNS service \"{$service}\"."),
        };

        return [
            'ok' => true,
            'names' => $names,
            'ip' => $ip,
            // nochg says it was there; the rest only that it is now
            'changed' => ! preg_match('/^nochg|No IP change/m', $reply),
            'sent' => true,
            'reply' => $reply,
        ];
    }

    /**
     * Names pointed by dyndns2: their answer, a line a name, or what is
     * wrong in words.
     *
     * @param  list<string>  $names
     */
    private static function dyndns2(Connection $connection, string $label, string $url, string $username, string $password, array $names, string $ip, string $ipv6): string
    {
        if ($username === '' || $password === '') {
            throw new StepFailed("\"{$connection->name}\" needs its username and password, or a DDNS key's.");
        }

        $response = self::get($label, fn () => Http::timeout(20)
            ->withBasicAuth($username, $password)
            // Each asks a client to say what it is, and who to tell
            ->withUserAgent('Zyrenn/1.0 '.(string) config('mail.from.address'))
            ->get($url, ['hostname' => implode(',', $names), 'myip' => $ip, ...$ipv6 === '' ? [] : ['myipv6' => $ipv6]]));

        return self::understood($label, $response);
    }

    /** dyndns2's answer read: each line good or nochg, or why not. */
    private static function understood(string $label, Response $response): string
    {
        if (in_array($response->status(), [401, 403], true)) {
            throw new StepFailed("{$label} ".self::SAYS['badauth'].'.');
        }

        if (! $response->successful()) {
            throw new StepFailed("{$label} answered with {$response->status()}.", retryable: $response->serverError());
        }

        foreach (array_filter(array_map(trim(...), explode("\n", trim($response->body())))) as $line) {
            $word = (string) strtok($line, ' ');

            if (in_array($word, ['911', 'dnserr', 'servererror'], true)) {
                // They ask to be left half an hour
                throw new StepFailed("{$label} has a problem at its end ({$word}).", retryable: true, retryAfter: 1800);
            }

            if (! in_array($word, ['good', 'nochg'], true)) {
                throw new StepFailed(isset(self::SAYS[$word]) ? "{$label} ".self::SAYS[$word].'.' : "{$label} said: {$line}");
            }
        }

        return trim($response->body());
    }

    /**
     * @param  list<string>  $names
     */
    private static function hurricane(Connection $connection, array $names, string $ip, string $ipv6): string
    {
        $key = self::secret($connection, 'key', 'the name\'s DDNS key');
        $said = [];

        foreach ($names as $name) {
            foreach (array_filter([$ip, $ipv6]) as $address) {
                $said[] = self::understood('Hurricane Electric', self::get('Hurricane Electric', fn () => Http::timeout(20)
                    ->withBasicAuth($name, $key)
                    ->withUserAgent('Zyrenn/1.0 '.(string) config('mail.from.address'))
                    ->get(self::DYNDNS2['he'], ['hostname' => $name, 'myip' => $address])));
            }
        }

        return implode("\n", $said);
    }

    /**
     * deSEC: both families always sent -- one left out would be deleted --
     * IPv6 kept as it is unless given.
     *
     * @param  list<string>  $names
     */
    private static function desec(Connection $connection, array $names, string $ip, string $ipv6): string
    {
        $domain = trim((string) ($connection->settings['domain'] ?? '')) ?: $names[0];
        $response = self::get('deSEC', fn () => Http::timeout(20)
            ->withBasicAuth($domain, self::secret($connection, 'token', 'its token'))
            ->get('https://update.dedyn.io/', ['hostname' => implode(',', $names), 'myipv4' => $ip, 'myipv6' => $ipv6 !== '' ? $ipv6 : 'preserve']));

        return match (true) {
            $response->successful() => trim($response->body()) ?: 'good',
            $response->status() === 401 => throw new StepFailed('deSEC refused the domain and token.'),
            $response->status() === 404 => throw new StepFailed('deSEC has no such name on this account.'),
            $response->status() === 429 => throw new StepFailed('deSEC asked to wait: two updates in two minutes at most.', retryable: true, retryAfter: (int) ($response->header('Retry-After') ?: 120)),
            default => throw new StepFailed("deSEC answered with {$response->status()}.", retryable: $response->serverError()),
        };
    }

    /**
     * @param  list<string>  $names
     */
    private static function dynv6(Connection $connection, array $names, string $ip, string $ipv6): string
    {
        $token = self::secret($connection, 'token', 'its token');
        $said = [];

        foreach ($names as $zone) {
            $response = self::get('dynv6', fn () => Http::timeout(20)->get('https://dynv6.com/api/update', ['zone' => $zone, 'token' => $token, 'ipv4' => $ip, ...$ipv6 === '' ? [] : ['ipv6' => $ipv6]]));

            if ($response->status() === 401) {
                throw new StepFailed('dynv6 does not know this token.');
            }

            if (! $response->successful()) {
                throw new StepFailed("dynv6 answered with {$response->status()}: ".mb_strimwidth(trim($response->body()), 0, 120, '…'), retryable: $response->serverError());
            }

            $said[] = trim($response->body());
        }

        return implode("\n", $said);
    }

    /**
     * Namecheap: a host of a domain, its answer XML that says it is UTF-16
     * and is not.
     *
     * @param  list<string>  $names
     */
    private static function namecheap(Connection $connection, array $names, string $ip): string
    {
        $domain = trim((string) ($connection->settings['domain'] ?? ''));
        $password = self::secret($connection, 'password', 'the domain\'s Dynamic DNS password');
        $said = [];

        foreach ($names as $name) {
            // A name of the domain is its host: home.example.com is home; the domain itself, @
            $host = $domain !== '' && str_ends_with($name, ".{$domain}") ? substr($name, 0, -strlen(".{$domain}")) : ($name === $domain || $domain === '' ? '@' : $name);
            $response = self::get('Namecheap', fn () => Http::timeout(20)->get('https://dynamicdns.park-your-domain.com/update', ['host' => $host, 'domain' => $domain ?: $name, 'password' => $password, 'ip' => $ip]));
            $xml = @simplexml_load_string((string) preg_replace('/^<\?xml[^>]*\?>/', '', trim($response->body())));

            if (! $response->successful() || $xml === false) {
                throw new StepFailed("Namecheap answered with {$response->status()}.", retryable: $response->serverError());
            }

            if ((int) $xml->ErrCount > 0) {
                throw new StepFailed('Namecheap said: '.trim((string) ($xml->errors->Err1 ?? 'it could not')));
            }

            $said[] = "good {$host}.".($domain ?: $name);
        }

        return implode("\n", $said);
    }

    /**
     * A service that answers in words and says nothing changed by none:
     * FreeDNS, ClouDNS.
     *
     * @param  callable(): Response  $call
     * @param  callable(string): bool  $fine
     */
    private static function plain(string $label, callable $call, callable $fine, string $refused): string
    {
        $response = self::get($label, $call);
        $body = trim($response->body());

        if (! $response->successful() || ! $fine($body)) {
            throw $response->successful() ? new StepFailed("{$refused}.") : new StepFailed("{$label} answered with {$response->status()}.", retryable: $response->serverError());
        }

        return $body;
    }

    /** A dyndns2 server's update address, as its connection gives it. */
    private static function server(Connection $connection): string
    {
        $url = trim((string) ($connection->settings['server'] ?? ''));

        return str_starts_with($url, 'https://') ? $url : throw new StepFailed("\"{$connection->name}\" has no update address, starting https://.");
    }

    private static function cloudnsLink(Connection $connection): string
    {
        $link = self::secret($connection, 'url', 'its dynamic URL');

        return preg_match('#^https://ipv[46]\.cloudns\.net/api/dynamicURL/\?q=#', $link) === 1 ? $link : throw new StepFailed("\"{$connection->name}\"'s link is not a ClouDNS dynamic URL.");
    }

    private static function secret(Connection $connection, string $name, string $what): string
    {
        $value = trim((string) $connection->secret($name));

        return $value !== '' ? $value : throw new StepFailed("\"{$connection->name}\" has no {$what}.");
    }

    // --- Both ---

    private static function connection(StepContext $step, string $service): Connection
    {
        return References::connection($step->owner(), (string) $step->setting('connection'), [$service])
            ?? throw new StepFailed('Its connection is gone, or is not this workflow\'s.');
    }

    /**
     * Names written with commas between or one on a line, each once and in
     * small letters; `$within` taken off the end of each that has it.
     *
     * @return list<string>
     */
    private static function names(string $written, string $within = ''): array
    {
        $names = [];

        foreach (preg_split('/[\s,]+/', strtolower($written)) ?: [] as $name) {
            $name = trim((string) preg_replace('#^https?://|/.*$#', '', $name), '.');
            $name = $within !== '' && str_ends_with($name, $within) ? substr($name, 0, -strlen($within)) : $name;

            if ($name !== '' && ! in_array($name, $names, true)) {
                $names[] = $name;
            }
        }

        return $names;
    }

    /**
     * @throws StepFailed when it is no address
     */
    private static function address(string $address): void
    {
        if (! filter_var($address, FILTER_VALIDATE_IP)) {
            throw new StepFailed("\"{$address}\" is not an IP address.");
        }
    }

    /**
     * @param  callable(): Response  $call
     *
     * @throws StepFailed
     */
    private static function get(string $label, callable $call): Response
    {
        try {
            return $call();
        } catch (ConnectionException $e) {
            throw preg_match('/cURL error (6|7|35)\b/', $e->getMessage()) === 1
                ? new StepFailed("Could not reach {$label}.", retryable: true)
                : new StepFailed("{$label} did not answer in time. It is not asked again unasked, since it may have moved the name already.");
        }
    }
}
