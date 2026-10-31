<?php

namespace App\Support\Exercise;

use Illuminate\Http\Request;
use Illuminate\Support\Facades\Cookie as Cookies;
use Illuminate\Support\Str;
use Symfony\Component\HttpFoundation\Cookie;

/**
 * Someone doing a shared exercise without signing in: the name they gave,
 * and a secret of their own, kept in a cookie on their browser (encrypted,
 * out of reach of the page's scripts) -- their tries are theirs by it, so
 * on the same browser they come back to them and their best.
 */
final readonly class Guest
{
    public const COOKIE = 'exercise_guest';

    public const MAX_NAME = 80;

    /** A year: long enough to come back to a course's exercises. */
    private const MINUTES = 60 * 24 * 365;

    public function __construct(public string $key, public string $name) {}

    /** The guest this browser is, if it has given a name before. */
    public static function of(Request $request): ?self
    {
        $cookie = $request->cookie(self::COOKIE);
        $kept = is_string($cookie) ? json_decode($cookie, true) : null;

        if (! is_array($kept) || ! is_string($kept['key'] ?? null) || ! preg_match('/^[A-Za-z0-9]{40}$/', $kept['key'])) {
            return null;
        }

        $name = self::cleanName($kept['name'] ?? '');

        return $name === '' ? null : new self($kept['key'], $name);
    }

    /** Named: the same guest under a new name, or a new one. */
    public static function named(string $name, ?self $was): self
    {
        return new self($was->key ?? Str::random(40), self::cleanName($name));
    }

    /** Their name as kept: on one line, without spaces round it. */
    public static function cleanName(mixed $name): string
    {
        return is_string($name) ? Str::limit(trim((string) preg_replace('/\s+/u', ' ', $name)), self::MAX_NAME, '') : '';
    }

    /** The cookie that keeps them on this browser. */
    public function cookie(): Cookie
    {
        return Cookies::make(self::COOKIE, (string) json_encode(['key' => $this->key, 'name' => $this->name]), self::MINUTES, httpOnly: true);
    }
}
