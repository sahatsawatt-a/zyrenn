<?php

namespace App\Support\Outside;

use GuzzleHttp\Psr7\Uri;
use GuzzleHttp\Psr7\UriResolver;
use Illuminate\Http\Client\ConnectionException;
use Illuminate\Http\Client\Response;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Sleep;
use Psr\Http\Message\StreamInterface;
use Symfony\Component\Mime\MimeTypes;

/**
 * Fetch from the public web: a file into a temporary file, for upload-file's
 * "source_url"; or the start of a page, for a link's preview.
 *
 * The server makes the request, so it must never be talked into fetching
 * from itself or its own network (the database, the collab server, a cloud
 * metadata address). Every hop's host is resolved here and has to be a
 * public address, and the connection is pinned to that address, so a second
 * DNS answer can't swap a private one in between the check and the fetch.
 * Redirects are followed by hand for the same reason.
 */
class RemoteDownload
{
    private const MAX_REDIRECTS = 5;

    private const CHUNK_BYTES = 1024 * 1024;

    /** The longest a "too many requests" is waited out before the one retry, in seconds. */
    public const MOST_RETRY_WAIT = 5;

    /**
     * Who is asking, as every request the app makes to the outside says: its
     * name, where it lives and who to write to. Sites such as Wikimedia turn
     * away a request that does not say (with a 429), and ask for exactly this.
     */
    public static function userAgent(): string
    {
        $contact = config('app.contact') ?: config('mail.from.address');
        $name = preg_replace('/[^A-Za-z0-9._-]+/', '', (string) config('app.name')) ?: 'Zyrenn';

        return trim(sprintf(
            '%s/1.0 (%s%s)',
            $name,
            config('app.url'),
            $contact ? "; {$contact}" : '',
        ));
    }

    /**
     * How long a "too many requests" asks to be left alone, in seconds, kept
     * within MOST_RETRY_WAIT: Retry-After as seconds or as a date, or a second.
     */
    private static function retryAfter(Response $response): int
    {
        $after = trim($response->header('Retry-After'));

        $seconds = match (true) {
            $after === '' => 1,
            ctype_digit($after) => (int) $after,
            default => max(0, (strtotime($after) ?: time()) - time()),
        };

        return min(self::MOST_RETRY_WAIT, max(0, $seconds));
    }

    /**
     * What answers for a host's addresses in place of the machine's resolver --
     * the tests' own, so that none of them waits on DNS.
     *
     * @var (\Closure(string): (list<string>|false))|null
     */
    private static ?\Closure $resolver = null;

    /**
     * @param  (\Closure(string): (list<string>|false))|null  $resolver  null for the machine's own again
     */
    public static function resolveUsing(?\Closure $resolver): void
    {
        self::$resolver = $resolver;
    }

    /**
     * A host's IPv4 addresses, as the resolver here answers for them: what
     * a name points at now (a DDNS name, before it is moved). None when it
     * points nowhere.
     *
     * @return list<string>
     */
    public static function addressesOf(string $host): array
    {
        $ips = self::$resolver ? (self::$resolver)($host) : gethostbynamel($host);

        return $ips ?: [];
    }

    /**
     * @param  array<string, string>  $headers  sent to the URL itself, never on to where it redirects
     * @return array{path: string, name: string, type: string} a temporary file the caller deletes, a name for it, and its Content-Type
     *
     * @throws RemoteDownloadFailed
     */
    public static function fetch(string $url, int $maxBytes, int $timeout = 300, array $headers = []): array
    {
        [$response, $url] = self::start($url, $timeout, $headers);

        return self::keep($response, $url, $maxBytes);
    }

    /**
     * An answer still arriving (asked for with 'stream'), copied into a
     * temporary file: for a download from an address already known to be
     * public, such as a service's own API.
     *
     * @return array{path: string, name: string, type: string} a temporary file the caller deletes, a name for it, and its Content-Type
     *
     * @throws RemoteDownloadFailed
     */
    public static function keep(Response $response, string $url, int $maxBytes): array
    {
        if ((int) $response->header('Content-Length') > $maxBytes) {
            throw new RemoteDownloadFailed(self::tooBig($maxBytes));
        }

        return [
            'path' => self::save($response->toPsrResponse()->getBody(), $maxBytes),
            'name' => self::nameFor($url, $response->header('Content-Type')),
            'type' => strtolower(trim(explode(';', $response->header('Content-Type'))[0])),
        ];
    }

    /**
     * The start of what a URL answers -- enough of a web page to read its
     * <head> -- without failing on a page larger than that.
     *
     * @return array{body: string, url: string, type: string} up to $maxBytes of it, where it ended up after redirects, and its Content-Type
     *
     * @throws RemoteDownloadFailed
     */
    public static function peek(string $url, int $maxBytes, int $timeout = 8): array
    {
        [$response, $url] = self::start($url, $timeout);
        $body = $response->toPsrResponse()->getBody();
        $read = '';

        try {
            while (! $body->eof() && strlen($read) < $maxBytes) {
                $read .= $body->read(min(self::CHUNK_BYTES, $maxBytes - strlen($read)));
            }
        } catch (\Throwable) {
            // What arrived before it broke off is still worth reading
        }

        $body->close();

        return [
            'body' => $read,
            'url' => $url,
            'type' => strtolower(trim(explode(';', $response->header('Content-Type'))[0])),
        ];
    }

    /**
     * A successful answer from a public address, after following redirects
     * by hand, and the URL it came from in the end; its body not yet read.
     *
     * @param  array<string, string>  $headers  sent to the URL itself, never on to where it redirects
     * @return array{Response, string}
     *
     * @throws RemoteDownloadFailed
     */
    public static function start(string $url, int $timeout = 300, array $headers = []): array
    {
        // A "too many requests" is waited out once, the whole fetch through
        $retried = false;

        for ($hop = 0; $hop <= self::MAX_REDIRECTS; $hop++) {
            [$host, $port, $ip] = self::publicTarget($url);

            $ask = fn () => Http::withoutRedirecting()
                ->connectTimeout(min(10, $timeout))
                ->timeout($timeout)
                ->withUserAgent(self::userAgent())
                ->withHeaders($hop === 0 ? $headers : [])
                ->withOptions([
                    'stream' => true,
                    // An IPv6 literal is already the address to connect to
                    'curl' => str_contains($ip, ':') ? [] : [CURLOPT_RESOLVE => ["{$host}:{$port}:{$ip}"]],
                ])
                ->get($url);

            try {
                $response = $ask();

                if ($response->status() === 429 && ! $retried) {
                    $retried = true;
                    Sleep::for(self::retryAfter($response))->seconds();
                    $response = $ask();
                }
            } catch (ConnectionException) {
                throw new RemoteDownloadFailed("Could not reach {$host}.");
            }

            if ($response->redirect()) {
                $location = $response->header('Location');

                if ($location === '') {
                    throw new RemoteDownloadFailed("{$host} answered with a redirect that goes nowhere.");
                }

                $url = (string) UriResolver::resolve(new Uri($url), new Uri($location));

                continue;
            }

            if ($response->status() === 429) {
                throw new RemoteDownloadFailed("{$host} answered 429: it is asking for fewer requests. Try again in a while.");
            }

            if (! $response->successful()) {
                throw new RemoteDownloadFailed("{$host} answered {$response->status()} for that URL.");
            }

            return [$response, $url];
        }

        throw new RemoteDownloadFailed('That URL redirects more than '.self::MAX_REDIRECTS.' times.');
    }

    /**
     * The URL's host and port, and the public address it resolves to -- for
     * anything else that must only reach the public internet, too (a
     * workflow's HTTP step), pinning its connection to that address.
     *
     * @return array{string, int, string}
     *
     * @throws RemoteDownloadFailed
     */
    public static function publicTarget(string $url): array
    {
        $parts = parse_url($url);
        $scheme = strtolower($parts['scheme'] ?? '');
        $host = $parts['host'] ?? '';

        if (! in_array($scheme, ['http', 'https'], true) || $host === '') {
            throw new RemoteDownloadFailed('Only an http:// or https:// URL can be fetched.');
        }

        $port = $parts['port'] ?? ($scheme === 'https' ? 443 : 80);
        $literal = trim($host, '[]');

        // Anything else gethostbynamel turns into an IPv4 address -- including
        // spellings like "2130706433" for 127.0.0.1 -- so it is checked as one
        $ips = filter_var($literal, FILTER_VALIDATE_IP) ? [$literal] : (self::$resolver ? (self::$resolver)($host) : gethostbynamel($host));

        if (! $ips) {
            throw new RemoteDownloadFailed("Could not find {$host}.");
        }

        foreach ($ips as $ip) {
            if (! filter_var($ip, FILTER_VALIDATE_IP, FILTER_FLAG_GLOBAL_RANGE)) {
                throw new RemoteDownloadFailed("{$host} is not on the public internet, so it can't be fetched from here.");
            }
        }

        return [$host, $port, $ips[0]];
    }

    /**
     * Copy the body to a temporary file, giving up as soon as it passes the
     * limit: a server can leave out Content-Length, or lie in it.
     */
    private static function save(StreamInterface $body, int $maxBytes): string
    {
        $path = (string) tempnam(sys_get_temp_dir(), 'mcp-fetch-');
        $out = fopen($path, 'wb');

        if ($out === false) {
            throw new RemoteDownloadFailed('There was nowhere to put the download.');
        }

        $bytes = 0;

        try {
            while (! $body->eof()) {
                $chunk = $body->read(self::CHUNK_BYTES);
                $bytes += strlen($chunk);

                if ($bytes > $maxBytes) {
                    throw new RemoteDownloadFailed(self::tooBig($maxBytes));
                }

                fwrite($out, $chunk);
            }
        } catch (\Throwable $e) {
            fclose($out);
            @unlink($path);

            throw $e instanceof RemoteDownloadFailed ? $e : new RemoteDownloadFailed('The download broke off part way.');
        }

        fclose($out);

        return $path;
    }

    /**
     * The last part of the URL's path, e.g. "cat.png", with an extension from
     * the Content-Type when it has none -- the extension decides how the
     * Drive serves the file back.
     */
    private static function nameFor(string $url, string $contentType): string
    {
        $name = basename(rawurldecode((string) parse_url($url, PHP_URL_PATH)));
        $name = $name === '' || $name === '.' || $name === '..' ? 'download' : $name;

        if (pathinfo($name, PATHINFO_EXTENSION) === '') {
            $mime = strtolower(trim(explode(';', $contentType)[0]));
            $ext = $mime === '' ? null : (MimeTypes::getDefault()->getExtensions($mime)[0] ?? null);
            $name .= $ext ? ".{$ext}" : '';
        }

        return mb_substr($name, 0, 255);
    }

    private static function tooBig(int $maxBytes): string
    {
        return 'That file is larger than the '.intdiv($maxBytes, 1024 * 1024).' MB limit.';
    }
}
