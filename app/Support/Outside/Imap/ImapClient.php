<?php

namespace App\Support\Outside\Imap;

/**
 * A mailbox spoken to in IMAP4rev1 (RFC 3501), as little of it as a
 * workflow needs: sign in, open a folder, the UIDs after one, a message's
 * size and bytes, a flag, a move, sign out. Over TLS only -- from the start
 * on 993, raised by STARTTLS on 143 -- with the server's certificate checked
 * against its name while the address connected to is the one checked.
 *
 * What the server sends is read a response at a time: a line, and the
 * literals ({n} then n bytes) a line ends in, kept apart from its words.
 */
final class ImapClient implements Mailbox
{
    /** A literal larger than this is not read into memory at all. */
    private const MOST_BYTES = 64 * 1024 * 1024;

    private int $tag = 0;

    /** Whether the server moves a message itself (MOVE), and expunges one by UID (UIDPLUS). */
    private bool $moves = false;

    private bool $uidplus = false;

    /**
     * @param  resource  $stream
     */
    private function __construct(private $stream, private string $host) {}

    /**
     * Connected to $ip, as $host, and signed in.
     *
     * @throws ImapFailed
     */
    public static function connect(string $host, string $ip, int $port, string $username, string $password): self
    {
        $address = str_contains($ip, ':') ? "[{$ip}]" : $ip;
        $context = stream_context_create(['ssl' => [
            'peer_name' => $host,
            'verify_peer' => true,
            'verify_peer_name' => true,
            'SNI_enabled' => true,
        ]]);
        $stream = @stream_socket_client(($port === 993 ? 'ssl' : 'tcp')."://{$address}:{$port}", $code, $error, 20, STREAM_CLIENT_CONNECT, $context);

        if ($stream === false) {
            throw new ImapFailed("Could not reach {$host} on port {$port}".($error !== '' ? ": {$error}" : '.'));
        }

        stream_set_timeout($stream, 30);

        return self::over($stream, $host, $port, $username, $password);
    }

    /**
     * Signed in over a stream already open: what connect() does once it
     * has one, and what a test does with a server it speaks for.
     *
     * @param  resource  $stream
     *
     * @throws ImapFailed
     */
    public static function over($stream, string $host, int $port, string $username, string $password): self
    {
        $client = new self($stream, $host);

        try {
            $greeting = $client->response()['text'];

            if (! preg_match('/^\* (OK|PREAUTH)\b/i', $greeting)) {
                throw new ImapFailed("{$host} did not answer as a mail server: ".self::plain($greeting));
            }

            if ($port === 143) {
                $client->command(['STARTTLS']);

                if (! @stream_socket_enable_crypto($stream, true, STREAM_CRYPTO_METHOD_TLSv1_2_CLIENT | STREAM_CRYPTO_METHOD_TLSv1_3_CLIENT)) {
                    throw new ImapFailed("{$host} could not be spoken to over TLS, or its certificate is not for that name.");
                }
            }

            try {
                $client->command(['LOGIN ', self::astring($username), ' ', self::astring($password)], 'Signing in');
            } catch (ImapFailed $e) {
                throw new ImapFailed(self::signInSaid($host, $username, $e->getMessage()));
            }
            $said = strtoupper(implode(' ', array_column($client->command(['CAPABILITY']), 'text')));
            $client->moves = (bool) preg_match('/\bMOVE\b/', $said);
            $client->uidplus = (bool) preg_match('/\bUIDPLUS\b/', $said);
        } catch (ImapFailed $e) {
            @fclose($stream);

            throw $e;
        }

        return $client;
    }

    public function open(string $folder): array
    {
        $said = $this->command(['SELECT ', self::astring(self::folderName($folder))], "Opening {$folder}");
        $words = implode("\n", array_column($said, 'text'));
        $validity = preg_match('/\[UIDVALIDITY (\d+)\]/i', $words, $m) ? (int) $m[1] : 0;
        $next = preg_match('/\[UIDNEXT (\d+)\]/i', $words, $n) ? (int) $n[1] : 0;

        // A server that doesn't say: one past the newest there is
        if ($next === 0) {
            $next = max([0, ...$this->after(0)]) + 1;
        }

        return ['validity' => $validity, 'next' => $next];
    }

    public function after(int $uid): array
    {
        $uids = [];

        foreach ($this->command(['UID SEARCH UID '.($uid + 1).':*']) as $response) {
            if (preg_match('/^\* SEARCH\b(.*)$/i', $response['text'], $m)) {
                foreach (preg_split('/\s+/', trim($m[1])) ?: [] as $each) {
                    // "n:*" is the newest message when there is none after n
                    if (ctype_digit($each) && (int) $each > $uid) {
                        $uids[] = (int) $each;
                    }
                }
            }
        }

        sort($uids);

        return array_values(array_unique($uids));
    }

    public function search(array $wanted): array
    {
        $parts = [];
        $wide = false;

        foreach (['from' => 'FROM', 'subject' => 'SUBJECT', 'text' => 'TEXT'] as $key => $word) {
            $value = trim((string) ($wanted[$key] ?? ''));

            if ($value !== '') {
                $parts[] = " {$word} ";
                $parts[] = self::astring($value);
                $wide = $wide || preg_match('/[^\x20-\x7e]/', $value) === 1;
            }
        }

        if (($wanted['days'] ?? 0) > 0) {
            $parts[] = ' SINCE '.now()->subDays((int) $wanted['days'])->format('j-M-Y');
        }

        // Nothing asked: every message
        $uids = [];

        foreach ($this->command(['UID SEARCH'.($wide ? ' CHARSET UTF-8' : ''), ...($parts ?: [' ALL'])], 'Searching') as $response) {
            if (preg_match('/^\* SEARCH\b(.*)$/i', $response['text'], $m)) {
                foreach (preg_split('/\s+/', trim($m[1])) ?: [] as $each) {
                    if (ctype_digit($each)) {
                        $uids[] = (int) $each;
                    }
                }
            }
        }

        sort($uids);

        return array_values(array_unique($uids));
    }

    public function heads(array $uids): array
    {
        $heads = [];

        foreach (array_chunk(array_values(array_unique($uids)), 200) as $some) {
            foreach ($this->command(['UID FETCH '.implode(',', $some).' (BODY.PEEK[HEADER.FIELDS (FROM SUBJECT DATE)])'], 'Reading') as $response) {
                if (preg_match('/\bUID (\d+)\b/', $response['text'], $m) && isset($response['literals'][0])) {
                    $heads[(int) $m[1]] = $response['literals'][0];
                }
            }
        }

        return $heads;
    }

    public function size(int $uid): int
    {
        foreach ($this->command(["UID FETCH {$uid} (RFC822.SIZE)"]) as $response) {
            if (preg_match('/\bUID '.$uid.'\b/', $response['text']) && preg_match('/RFC822\.SIZE (\d+)/i', $response['text'], $m)) {
                return (int) $m[1];
            }
        }

        throw new ImapFailed("There is no message {$uid} in the folder any more.");
    }

    public function message(int $uid, int $maxBytes): array
    {
        $whole = $this->size($uid) <= $maxBytes;
        $part = $whole ? 'BODY.PEEK[]' : 'BODY.PEEK[HEADER]';

        foreach ($this->command(["UID FETCH {$uid} ({$part})"]) as $response) {
            if (! preg_match('/\bBODY\[/i', $response['text'])) {
                continue;
            }

            // As a literal, as almost every server sends it; an empty one as ""
            return ['raw' => $response['literals'][0] ?? '', 'whole' => $whole];
        }

        throw new ImapFailed("There is no message {$uid} in the folder any more.");
    }

    public function flag(int $uid, string $flag, bool $on): void
    {
        if (! in_array($flag, ['\\Seen', '\\Flagged', '\\Deleted'], true)) {
            throw new ImapFailed("A message can't be marked {$flag}.");
        }

        $this->command(["UID STORE {$uid} ".($on ? '+' : '-')."FLAGS.SILENT ({$flag})"], 'Marking it');
    }

    public function move(int $uid, string $folder): void
    {
        $to = self::astring(self::folderName($folder));

        if ($this->moves) {
            $this->command(["UID MOVE {$uid} ", $to], "Moving it to {$folder}");

            return;
        }

        // Copied, and the one here marked deleted: gone from here at once
        // only where the server expunges one message by its UID -- else when
        // the mailbox is next tidied, never with anything else marked so
        $this->command(["UID COPY {$uid} ", $to], "Moving it to {$folder}");
        $this->flag($uid, '\\Deleted', true);

        if ($this->uidplus) {
            $this->command(["UID EXPUNGE {$uid}"]);
        }
    }

    public function close(): void
    {
        try {
            $this->command(['LOGOUT']);
        } catch (ImapFailed) {
            // Gone already
        }

        @fclose($this->stream);
    }

    // ------------------------------------------------------------- Speaking

    /**
     * Send a command -- its words, and any part sent as a literal -- and
     * read until it is answered: the untagged responses it brought.
     *
     * @param  list<string|array{literal: string}>  $parts
     * @return list<array{text: string, literals: list<string>}>
     *
     * @throws ImapFailed when it is not done, said with what was being done
     */
    private function command(array $parts, string $doing = ''): array
    {
        $tag = 'z'.(++$this->tag);
        $this->write("{$tag} ");

        foreach ($parts as $part) {
            if (is_string($part)) {
                $this->write($part);

                continue;
            }

            // A literal: its length, the server's go-ahead, then its bytes
            $this->write('{'.strlen($part['literal'])."}\r\n");

            do {
                $ahead = $this->response();
            } while (str_starts_with($ahead['text'], '* '));

            if (! str_starts_with($ahead['text'], '+')) {
                throw new ImapFailed(trim("{$doing}: ").self::plain($ahead['text']));
            }

            $this->write($part['literal']);
        }

        $this->write("\r\n");
        $untagged = [];

        while (true) {
            $response = $this->response();

            if (str_starts_with($response['text'], "{$tag} ")) {
                $said = substr($response['text'], strlen($tag) + 1);

                if (! preg_match('/^OK\b/i', $said)) {
                    $why = self::plain((string) preg_replace('/^(NO|BAD)\s*/i', '', $said));

                    throw new ImapFailed(($doing !== '' ? "{$doing}, " : '')."{$this->host} said: ".($why !== '' ? $why : 'no.'));
                }

                return $untagged;
            }

            // Saying goodbye, as it does to LOGOUT and to nothing else asked
            if ($parts !== ['LOGOUT'] && preg_match('/^\* BYE\b/i', $response['text'])) {
                throw new ImapFailed("{$this->host} closed the connection: ".self::plain(substr($response['text'], 6)));
            }

            $untagged[] = $response;
        }
    }

    /**
     * One response: its line, and each literal it carries, read whole.
     *
     * @return array{text: string, literals: list<string>}
     */
    private function response(): array
    {
        $text = '';
        $literals = [];

        while (true) {
            $line = $this->line();

            if (! preg_match('/\{(\d+)\}$/', $line, $m)) {
                return ['text' => $text.$line, 'literals' => $literals];
            }

            $length = (int) $m[1];

            if ($length > self::MOST_BYTES) {
                throw new ImapFailed("{$this->host} sent more than this reads at once.");
            }

            // The marker stays in the words, the bytes go apart
            $text .= $line;
            $literals[] = $this->bytes($length);
        }
    }

    private function line(): string
    {
        $line = stream_get_line($this->stream, 1024 * 1024, "\r\n");

        if ($line === false) {
            $this->stalled();

            throw new ImapFailed("{$this->host} closed the connection.");
        }

        return $line;
    }

    private function bytes(int $length): string
    {
        $read = '';

        while (strlen($read) < $length) {
            $chunk = fread($this->stream, max(1, min(65536, $length - strlen($read))));

            if ($chunk === false || ($chunk === '' && feof($this->stream))) {
                throw new ImapFailed("{$this->host} closed the connection.");
            }

            if ($chunk === '') {
                $this->stalled();
            }

            $read .= $chunk;
        }

        return $read;
    }

    private function write(string $bytes): void
    {
        while ($bytes !== '') {
            $wrote = @fwrite($this->stream, $bytes);

            if ($wrote === false || $wrote === 0) {
                throw new ImapFailed("{$this->host} closed the connection.");
            }

            $bytes = substr($bytes, $wrote);
        }
    }

    private function stalled(): void
    {
        if (stream_get_meta_data($this->stream)['timed_out']) {
            throw new ImapFailed("{$this->host} stopped answering.");
        }
    }

    // ------------------------------------------------------------- Writing

    /**
     * A string as IMAP takes it: quoted when it is plain, a literal when it
     * has letters beyond ASCII. Never with a line break in it.
     *
     * @return string|array{literal: string}
     */
    private static function astring(string $value): string|array
    {
        if (str_contains($value, "\r") || str_contains($value, "\n") || str_contains($value, "\0")) {
            throw new ImapFailed('A name or password can\'t have a line break in it.');
        }

        if (preg_match('/[^\x20-\x7e]/', $value)) {
            return ['literal' => $value];
        }

        return '"'.addcslashes($value, '"\\').'"';
    }

    /** A folder's name as IMAP spells it: modified UTF-7 (RFC 3501 5.1.3). */
    private static function folderName(string $folder): string
    {
        $folder = trim($folder) !== '' ? trim($folder) : 'INBOX';

        return strcasecmp($folder, 'INBOX') === 0 ? 'INBOX' : (string) mb_convert_encoding($folder, 'UTF7-IMAP', 'UTF-8');
    }

    /**
     * A sign-in refused, said as what to do about it where the server's own
     * words are a code: Gmail's for an address it doesn't know, or a
     * password that isn't an app password; Outlook.com's, which takes no
     * password at all.
     */
    private static function signInSaid(string $host, string $username, string $said): string
    {
        $gmail = (bool) preg_match('/(^|\.)(gmail|googlemail)\.com$/i', $host);

        if ($gmail && str_contains($said, 'Lookup failed')) {
            return "Gmail doesn't know \"{$username}\": sign in with a Gmail (or Google Workspace) address. Another provider's mail is read at its own IMAP server.";
        }

        if ($gmail && preg_match('/Invalid credentials|Application-specific password required/i', $said)) {
            return 'Gmail refused the password: it takes an app password (Google Account, Security, App passwords, with 2-Step Verification on), not the one you sign in with.';
        }

        if (preg_match('/(^|\.)(outlook\.office365|office365|outlook)\.com$/i', $host) && preg_match('/AUTHENTICATE failed|LOGIN failed/i', $said)) {
            return 'Outlook refused the password: Outlook.com mail is read only with "Sign in with Microsoft", not a password.';
        }

        return $said;
    }

    /** What a server said, without the codes in brackets, to show. */
    private static function plain(string $said): string
    {
        return trim((string) preg_replace('/^\[[^\]]*\]\s*/', '', mb_strimwidth(trim($said), 0, 300, '…')));
    }
}
