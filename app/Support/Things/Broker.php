<?php

namespace App\Support\Things;

use App\Models\Thing\Thing;
use App\Models\User;
use Illuminate\Contracts\Encryption\DecryptException;
use Illuminate\Http\Client\ConnectionException;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Crypt;
use Illuminate\Support\Facades\Http;

/**
 * The only way to the MQTT broker (docker/mqtt) and back. The broker asks
 * the app whether a login is good -- a thing's ref and secret, or a
 * browser's short-lived token for one thing -- and what it may publish and
 * subscribe to; the app publishes to a thing through the broker's own HTTP.
 * Both sides carry the shared key (config things.broker_key).
 */
final class Broker
{
    /** The username a browser logs in with; its password is a token(). */
    public const BROWSER = 'web';

    /** Whether there is a broker to send to. */
    public static function configured(): bool
    {
        return filled(config('things.broker_url')) && filled(config('things.broker_key'));
    }

    /** Whether a request comes from the broker: it carries the shared key. */
    public static function asks(Request $request): bool
    {
        $key = (string) config('things.broker_key');
        $given = $request->header('X-Things-Key');

        return $key !== '' && is_string($given) && hash_equals($key, $given);
    }

    /**
     * Tell a thing something: one JSON message on things/<ref>/in.
     *
     * @param  array<string, mixed>  $message
     *
     * @throws ThingUnreached
     */
    public static function publish(Thing $thing, array $message): void
    {
        if (! self::configured()) {
            throw new ThingUnreached('There is no MQTT broker on this machine: THINGS_BROKER_URL is not set.');
        }

        try {
            $response = Http::withHeaders(['X-Things-Key' => (string) config('things.broker_key')])
                ->connectTimeout(3)->timeout(5)
                ->post(rtrim((string) config('things.broker_url'), '/').'/publish', [
                    'topic' => $thing->topic(Thing::IN),
                    'message' => (object) $message,
                ]);
        } catch (ConnectionException) {
            throw new ThingUnreached('The MQTT broker could not be reached.');
        }

        if (! $response->successful()) {
            throw new ThingUnreached("The MQTT broker would not take it ({$response->status()}).");
        }
    }

    /**
     * A browser's login to the broker for one thing, good for a short while:
     * it hears what the thing says, and tells it what to do when $tell.
     *
     * @return array{path: string, username: string, password: string, expires_at: string, tell: bool}
     */
    public static function token(User $user, Thing $thing, bool $tell): array
    {
        $expires = now()->addSeconds(max(30, (int) config('things.token_seconds')));

        return [
            'path' => (string) config('things.websocket_path'),
            'username' => self::BROWSER,
            'password' => Crypt::encryptString(json_encode(['u' => $user->id, 't' => $thing->id, 'e' => $expires->getTimestamp()], JSON_THROW_ON_ERROR)),
            'expires_at' => $expires->toIso8601String(),
            'tell' => $tell,
        ];
    }

    /**
     * Whether a login is good, and what it may do: a thing publishes what it
     * says and subscribes to what it is told; a browser the other way round,
     * and publishes only when its person may tell the thing what to do.
     *
     * @return array{ok: true, who: 'thing'|'browser', ref: string, publish: list<string>, subscribe: list<string>}|array{ok: false}
     */
    public static function login(string $username, string $password): array
    {
        if ($username === self::BROWSER) {
            return self::browser($password);
        }

        $thing = Thing::query()->where('ref_id', $username)->first();

        if ($thing === null || ! hash_equals($thing->secret, $password)) {
            return ['ok' => false];
        }

        return ['ok' => true, 'who' => 'thing', 'ref' => $thing->ref_id, 'publish' => [$thing->topic(Thing::OUT)], 'subscribe' => [$thing->topic(Thing::IN)]];
    }

    /**
     * @return array{ok: true, who: 'browser', ref: string, publish: list<string>, subscribe: list<string>}|array{ok: false}
     */
    private static function browser(string $token): array
    {
        try {
            $read = json_decode(Crypt::decryptString($token), true, 4, JSON_THROW_ON_ERROR);
        } catch (DecryptException|\JsonException) {
            return ['ok' => false];
        }

        if (! is_array($read) || ! is_int($read['e'] ?? null) || $read['e'] < now()->getTimestamp()) {
            return ['ok' => false];
        }

        $user = is_int($read['u'] ?? null) ? User::query()->find($read['u']) : null;
        $thing = is_int($read['t'] ?? null) ? Thing::query()->find($read['t']) : null;

        // Asked again as it logs in: someone taken off the project since hears nothing
        if ($user === null || $thing === null || ! $thing->seenBy($user)) {
            return ['ok' => false];
        }

        return [
            'ok' => true,
            'who' => 'browser',
            'ref' => $thing->ref_id,
            'publish' => $thing->toldBy($user) ? [$thing->topic(Thing::IN)] : [],
            'subscribe' => [$thing->topic(Thing::OUT)],
        ];
    }
}
