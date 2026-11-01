<?php

namespace App\Support\Device;

use Illuminate\Http\Client\Response;
use Illuminate\Support\Facades\Http;
use RuntimeException;

/**
 * The Android devices' service (docker/android, from the overlay
 * docker/android/compose.yml): adb for the phones and tablets on this
 * machine's USB, or paired over Wi-Fi. Everything that asks a device for
 * something goes through here. With no `services.android.url` there are
 * no devices, and anything asked of one says so.
 */
final class Android
{
    public static function there(): bool
    {
        return (string) config('services.android.url') !== '';
    }

    /**
     * Asks the service for something: POST to one of its routes, or GET with
     * no body. A refusal is thrown, with what the service said.
     *
     * @param  array<string, mixed>|null  $body
     *
     * @throws RuntimeException when it is not there, or answers anything but 2xx
     */
    public static function ask(string $path, ?array $body = null, int $timeout = 120): Response
    {
        if (! self::there()) {
            throw new RuntimeException('There are no Android devices on this server: its devices\' service is not set up.');
        }

        $request = Http::timeout($timeout)->connectTimeout(10);
        $url = rtrim((string) config('services.android.url'), '/').$path;
        $response = $body === null ? $request->get($url) : $request->post($url, $body);

        if (! $response->successful()) {
            $said = $response->json('error');

            throw new RuntimeException(is_string($said) && $said !== ''
                ? $said
                : 'The devices\' service answered '.$response->status().': '.mb_substr(trim($response->body()), 0, 500));
        }

        return $response;
    }
}
