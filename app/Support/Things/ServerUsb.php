<?php

namespace App\Support\Things;

use App\Models\Thing\Thing;
use App\Models\User;
use Illuminate\Http\Client\ConnectionException;
use Illuminate\Http\Client\PendingRequest;
use Illuminate\Http\Client\Response;
use Illuminate\Support\Facades\Http;
use RuntimeException;

/**
 * Boards plugged into this machine's own USB (#170), for assistants over
 * MCP with no one at a browser: listed, a thing's program written to one,
 * and a line sent to one and what it prints read back. Through the compile
 * service (docker/arduino), which sees the machine's USB serial ports once
 * compose lets it. Admins only: whoever writes to a board on this machine
 * moves what is wired to it.
 */
final class ServerUsb
{
    /** The longest a listen may be, s. */
    public const MOST_LISTEN = 10;

    /** Who may use this machine's USB: its admins. */
    public static function allowed(User $user): bool
    {
        return (bool) $user->is_admin;
    }

    /**
     * @return list<array{port: string, id: string}>
     *
     * @throws RuntimeException
     */
    public static function boards(): array
    {
        $boards = [];

        foreach ((array) self::ask(fn ($http, string $url) => $http->get("{$url}/usb"))->json('boards') as $board) {
            if (is_array($board) && is_string($board['port'] ?? null)) {
                $boards[] = ['port' => $board['port'], 'id' => (string) ($board['id'] ?? '')];
            }
        }

        return $boards;
    }

    /**
     * A thing's program, compiled with its secret in, written to the board on
     * this port; it then starts again running it.
     *
     * @return array{ok: bool, said?: string, errors?: list<array{line: int, message: string}>}
     *
     * @throws RuntimeException
     */
    public static function flash(Thing $thing, Network $network, string $port): array
    {
        $made = ThingProgram::firmware($thing, $network);

        if (! $made['ok']) {
            return ['ok' => false, 'errors' => $made['errors'] ?? []];
        }

        $answer = self::ask(fn ($http, string $url) => $http->timeout(240)->post("{$url}/usb/flash", [
            'port' => $port,
            'board' => $made['board'],
            ...(isset($made['files']) ? ['files' => $made['files']] : ['hex' => $made['hex'] ?? '']),
        ]));

        return ['ok' => (bool) $answer->json('ok'), 'said' => (string) $answer->json('said')];
    }

    /**
     * A line sent to the board on this port (or none), then what it prints
     * for so many seconds. A Wi-Fi line's password is never given back.
     *
     * @return array{sent: string|null, lines: list<string>}
     *
     * @throws RuntimeException
     */
    public static function serial(string $port, ?string $send, float $seconds): array
    {
        $answer = self::ask(fn ($http, string $url) => $http->timeout(self::MOST_LISTEN + 10)->post("{$url}/usb/serial", [
            'port' => $port,
            'send' => $send,
            'seconds' => min(max($seconds, 0.2), self::MOST_LISTEN),
        ]));

        return [
            'sent' => $send === null ? null : self::shown($send),
            'lines' => array_values(array_map(fn (mixed $line) => self::shown((string) $line), (array) $answer->json('lines'))),
        ];
    }

    /** The line that gives a board its Wi-Fi, as the sketch Zyrenn makes takes it. */
    public static function joinLine(string $name, string $password): string
    {
        if (trim($name) === '' || strlen($name) > 32 || preg_match('/[|\r\n]/', $name)) {
            throw new ThingProblem('A Wi-Fi name is 1 to 32 letters, without | or a new line.');
        }

        if (strlen($password) > 63 || preg_match('/[\r\n]/', $password) || ($password !== '' && strlen($password) < 8)) {
            throw new ThingProblem('A Wi-Fi password is 8 to 63 letters on one line, or none for an open network.');
        }

        return 'join '.trim($name).' | '.$password;
    }

    /** A line as it may be shown: a Wi-Fi password never. */
    public static function shown(string $line): string
    {
        return (string) preg_replace('/^(join .*?\|)\s*.*$/', '$1 ••••••••', $line);
    }

    /**
     * @param  callable(PendingRequest, string): Response  $call
     *
     * @throws RuntimeException
     */
    private static function ask(callable $call): Response
    {
        $url = rtrim((string) config('services.arduino.url'), '/');

        if ($url === '') {
            throw new RuntimeException('There is no Arduino service on this machine');
        }

        try {
            $answer = $call(Http::timeout(30)->connectTimeout(5)->acceptJson(), $url);
        } catch (ConnectionException) {
            throw new RuntimeException('The Arduino service is not running');
        }

        if (! $answer->successful()) {
            $said = $answer->json('error');

            throw new RuntimeException(is_string($said) && $said !== '' ? $said : 'The Arduino service answered '.$answer->status());
        }

        return $answer;
    }
}
