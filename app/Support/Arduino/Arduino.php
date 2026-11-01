<?php

namespace App\Support\Arduino;

use Illuminate\Http\Client\ConnectionException;
use Illuminate\Support\Facades\Http;
use RuntimeException;

/**
 * The Arduino compiler: the `arduino` service (docker/arduino, arduino-cli
 * with the AVR core), on a machine that loads docker/arduino/compose.yml. It
 * makes a sketch into the program an Uno runs, as Intel HEX, which the board
 * simulator runs in the browser (features/circuits/arduino).
 */
final class Arduino
{
    /** The most a sketch may be, in bytes of its text. */
    public const MOST_BYTES = 64 * 1024;

    /** Whether this machine has it: services.arduino.url is set. */
    public static function on(): bool
    {
        return filled(config('services.arduino.url'));
    }

    /**
     * The sketch compiled: {hex} when it did, {errors: [{line, message}]}
     * when it didn't, each by the sketch's own line (0 when of no line of it).
     *
     * @return array{hex: string}|array{errors: list<array{line: int, message: string}>}
     *
     * @throws RuntimeException when it is off, cannot be reached, or is busy
     */
    public static function compile(string $sketch): array
    {
        if (! self::on()) {
            throw new RuntimeException('Compiling Arduino sketches is not set up on this machine');
        }

        try {
            $response = Http::timeout(120)->connectTimeout(5)->acceptJson()
                ->post(rtrim((string) config('services.arduino.url'), '/').'/compile', ['sketch' => $sketch]);
        } catch (ConnectionException) {
            throw new RuntimeException('The Arduino compiler is not running');
        }

        if (! $response->successful()) {
            $said = $response->json('error');

            throw new RuntimeException(is_string($said) && $said !== '' ? $said : 'The Arduino compiler answered '.$response->status());
        }

        $hex = $response->json('hex');

        if (is_string($hex) && $hex !== '') {
            return ['hex' => $hex];
        }

        $errors = [];

        foreach ((array) $response->json('errors') as $error) {
            $errors[] = [
                'line' => (int) ($error['line'] ?? 0),
                'message' => (string) ($error['message'] ?? ''),
            ];
        }

        return ['errors' => $errors ?: [['line' => 0, 'message' => 'It did not compile']]];
    }
}
