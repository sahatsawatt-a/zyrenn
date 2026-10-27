<?php

namespace App\Support\Drive;

use App\Models\AppSetting;
use Illuminate\Http\Exceptions\HttpResponseException;
use Illuminate\Http\Request;

/**
 * Large files kept off the app's public address -- the tunnel that has an
 * allowance of bytes a month (ngrok's free one is 1 GB) -- as an admin sets
 * it: a file larger than so many megabytes is not sent there, and opens as
 * ever at the machine's own address (localhost, the home network).
 *
 * A link given to a service -- the picture LINE or Telegram is sent, the
 * renderer drawing a board -- is a signed one, and goes through unless the
 * admin says those count too: they are small, and without them a picture
 * sent to a chat would not arrive.
 */
final class PublicFiles
{
    private const KEY = 'public_address.files';

    /**
     * Until an admin says otherwise: on, over 5 MB -- a phone's photo still
     * opens from outside, a video or a 3D model waits for home -- and links
     * given to services let through, so a picture sent to a chat arrives.
     */
    public const DEFAULT = ['on' => true, 'most_mb' => 5, 'signed' => false, 'local' => ''];

    /**
     * As an admin set it.
     *
     * @return array{on: bool, most_mb: int, signed: bool, local: string}
     */
    public static function settings(): array
    {
        $set = (array) AppSetting::read(self::KEY, []);

        return [
            'on' => (bool) ($set['on'] ?? self::DEFAULT['on']),
            'most_mb' => max(1, min(2048, (int) ($set['most_mb'] ?? self::DEFAULT['most_mb']))),
            'signed' => (bool) ($set['signed'] ?? self::DEFAULT['signed']),
            'local' => (string) ($set['local'] ?? ''),
        ];
    }

    /** @param  array{on: bool, most_mb: int, signed: bool, local: string}  $settings */
    public static function set(array $settings): void
    {
        AppSetting::write(self::KEY, [
            'on' => $settings['on'],
            'most_mb' => max(1, min(2048, $settings['most_mb'])),
            'signed' => $settings['signed'],
            'local' => trim($settings['local']),
        ]);
    }

    /** Whether a request came in by the public address, not the machine's own. */
    public static function isPublic(Request $request): bool
    {
        $public = parse_url((string) config('services.workflows.public_url'), PHP_URL_HOST);

        return is_string($public) && strcasecmp($request->getHost(), $public) === 0;
    }

    /**
     * Stops a file of `$bytes` going out by the public address when it is
     * larger than an admin allows there: answered 413, with where it opens.
     *
     * @throws HttpResponseException
     */
    public static function guard(Request $request, int $bytes, bool $signed = false): void
    {
        $set = self::settings();

        if (! $set['on'] || ($signed && ! $set['signed']) || ! self::isPublic($request) || $bytes <= $set['most_mb'] * 1024 * 1024) {
            return;
        }

        $where = $set['local'] !== '' ? " Open it at {$set['local']}." : ' Open it on the machine\'s own network.';
        $said = "This file is larger than {$set['most_mb']} MB, so it is not sent over the public address, to keep its monthly allowance.{$where}";

        // Said in its own few words, not the app's error page, which would hide them
        throw new HttpResponseException(response(
            '<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Too large for the public address</title>'
            .'<body style="font:16px/1.5 system-ui,sans-serif;max-width:32rem;margin:15vh auto;padding:0 1rem;color:#333"><p>'.e($said).'</p></body>',
            413,
            ['Content-Type' => 'text/html; charset=utf-8', 'Cache-Control' => 'no-store'],
        ));
    }
}
