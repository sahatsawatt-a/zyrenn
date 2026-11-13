<?php

namespace App\Support\Connections;

use App\Models\Connection;
use App\Support\Workflow\Inbound\Hooks;
use Illuminate\Http\Client\ConnectionException;
use Illuminate\Support\Carbon;

/**
 * How a Telegram bot's webhook stands (#160), as Telegram says it, for the
 * connection's page: where it sends its messages (any secret in the address
 * hidden), whether that is this app, how many messages wait to be taken, and
 * Telegram's last error and when. Read live each time; nothing is kept.
 */
final class TelegramHook
{
    /**
     * Null when Telegram can't be asked just now; what Telegram said when it
     * turned the bot down (a wrong token: "Unauthorized").
     *
     * @return array{receive: string, url: string|null, ours: bool, expected: string|null, pending: int, last_error: array{message: string, at: string|null}|null, max_connections: int|null}|string|null
     */
    public static function of(Connection $connection): array|string|null
    {
        try {
            $response = Telegram::get($connection, 'getWebhookInfo', timeout: 10);
        } catch (ConnectionException) {
            return null;
        }

        $info = $response->json('result');

        if (! is_array($info)) {
            return $response->clientError()
                ? trim((string) ($response->json('description') ?: $response->reason())) ?: 'Unauthorized'
                : null;
        }

        $url = (string) ($info['url'] ?? '');
        $expected = Hooks::url("telegram/{$connection->ref_id}");
        $error = trim((string) ($info['last_error_message'] ?? ''));
        $at = (int) ($info['last_error_date'] ?? 0);

        return [
            // The connection's own choice: Telegram sends its messages, or it asks for them
            'receive' => $connection->setting('receive') === 'webhook' ? 'webhook' : 'poll',
            'url' => $url === '' ? null : self::hidden($url),
            'ours' => $url !== '' && $expected !== null && rtrim($url, '/') === rtrim($expected, '/'),
            'expected' => $expected,
            'pending' => (int) ($info['pending_update_count'] ?? 0),
            'last_error' => $error === '' ? null : [
                'message' => $error,
                'at' => $at > 0 ? Carbon::createFromTimestamp($at)->toIso8601String() : null,
            ],
            'max_connections' => isset($info['max_connections']) ? (int) $info['max_connections'] : null,
        ];
    }

    /**
     * An address with what could be a secret in it hidden: a bot token, a
     * long token in its path, every value after "?".
     */
    public static function hidden(string $url): string
    {
        $parts = parse_url($url);

        if ($parts === false || ! isset($parts['host'])) {
            return '•••';
        }

        $path = preg_replace_callback('#/([^/]+)#', function (array $m) {
            $piece = $m[1];
            $secret = preg_match('/^\d{5,}:[\w-]{20,}$/', $piece) // a bot token
                || (strlen($piece) >= 24 && preg_match('/^[\w-]+$/', $piece) && preg_match('/\d/', $piece) && preg_match('/[A-Za-z]/', $piece));

            return '/'.($secret ? '•••'.substr($piece, -4) : $piece);
        }, $parts['path'] ?? '') ?? '';

        $query = '';

        if (isset($parts['query'])) {
            parse_str($parts['query'], $values);
            $query = '?'.implode('&', array_map(fn ($key) => "{$key}=•••", array_keys($values)));
        }

        return ($parts['scheme'] ?? 'https').'://'.$parts['host'].(isset($parts['port']) ? ":{$parts['port']}" : '').$path.$query;
    }
}
