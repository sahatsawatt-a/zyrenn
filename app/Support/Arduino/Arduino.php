<?php

namespace App\Support\Arduino;

use Illuminate\Http\Client\ConnectionException;
use Illuminate\Support\Facades\Http;
use RuntimeException;

/**
 * The Arduino compiler: the `arduino` service (docker/arduino, arduino-cli
 * with the AVR and ESP32 cores), on a machine that loads
 * docker/arduino/compose.yml. It makes a sketch into the program an Uno runs,
 * as Intel HEX, which the board simulator runs in the browser
 * (features/circuits/arduino); and a thing's into an ESP32's (#169), its
 * files at their flash offsets when they are asked for, to flash it.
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

    /** The boards it compiles for. */
    public const BOARDS = ['uno', 'esp32'];

    /** A library as asked for: its name in the Arduino library list, and a version if it matters. */
    public const LIBRARY = '/^[A-Za-z0-9][A-Za-z0-9 _.\-]{0,79}(@[0-9][0-9A-Za-z.\-]{0,19})?$/';

    public const MOST_LIBRARIES = 8;

    /**
     * The sketch compiled: {hex} for an Uno, {flash, ram} for an ESP32 (and
     * its files at their offsets, base64, when $files) when it did;
     * {errors: [{line, message}]} when it didn't, each by the sketch's own
     * line (0 when of no line of it). With $warnings, the sketch's own
     * warnings by line too; $libraries, beyond the compiler's own, installed
     * from the Arduino library list the first time they are asked for.
     *
     * @param  list<string>  $libraries
     * @return array{hex?: string, flash?: int|null, ram?: int|null, files?: list<array{offset: int, name: string, data: string}>, warnings?: list<array{line: int, message: string}>}|array{errors: list<array{line: int, message: string}>, warnings?: list<array{line: int, message: string}>}
     *
     * @throws RuntimeException when it is off, cannot be reached, or is busy
     */
    public static function compile(string $sketch, string $board = 'uno', bool $files = false, bool $warnings = false, array $libraries = []): array
    {
        if (! self::on()) {
            throw new RuntimeException('Compiling Arduino sketches is not set up on this machine');
        }

        $esp32 = $board === 'esp32';

        try {
            // An ESP32's compile is slow the first time after the service starts (its core is
            // compiled once and kept), a few tens of seconds after
            $response = Http::timeout($esp32 ? 330 : 120)->connectTimeout(5)->acceptJson()
                ->post(rtrim((string) config('services.arduino.url'), '/').'/compile', [
                    'sketch' => $sketch,
                    ...($esp32 ? ['board' => 'esp32', 'files' => $files] : []),
                    ...($warnings ? ['warnings' => true] : []),
                    ...($libraries !== [] ? ['libraries' => $libraries] : []),
                ]);
        } catch (ConnectionException) {
            throw new RuntimeException('The Arduino compiler is not running');
        }

        if (! $response->successful()) {
            $said = $response->json('error');

            throw new RuntimeException(is_string($said) && $said !== '' ? $said : 'The Arduino compiler answered '.$response->status());
        }

        $hex = $response->json('hex');
        $warned = $warnings ? ['warnings' => self::lines($response->json('warnings'))] : [];

        if (is_string($hex) && $hex !== '') {
            return ['hex' => $hex, ...$warned];
        }

        if ($esp32 && $response->json('errors') === null) {
            $made = [];

            foreach ((array) $response->json('files') as $file) {
                $made[] = ['offset' => (int) ($file['offset'] ?? 0), 'name' => (string) ($file['name'] ?? ''), 'data' => (string) ($file['data'] ?? '')];
            }

            return [
                'flash' => self::count($response->json('flash')),
                'ram' => self::count($response->json('ram')),
                ...($files ? ['files' => $made] : []),
                ...$warned,
            ];
        }

        return ['errors' => self::lines($response->json('errors')) ?: [['line' => 0, 'message' => 'It did not compile']], ...$warned];
    }

    /**
     * Libraries in the Arduino library list, by words: the first 20.
     *
     * @return list<array{name: string, version: string, sentence: string}>
     *
     * @throws RuntimeException when it is off, cannot be reached, or is busy
     */
    public static function libraries(string $words): array
    {
        if (! self::on()) {
            throw new RuntimeException('Compiling Arduino sketches is not set up on this machine');
        }

        try {
            $response = Http::timeout(150)->connectTimeout(5)->acceptJson()
                ->get(rtrim((string) config('services.arduino.url'), '/').'/libraries', ['q' => $words]);
        } catch (ConnectionException) {
            throw new RuntimeException('The Arduino compiler is not running');
        }

        if (! $response->successful()) {
            $said = $response->json('error');

            throw new RuntimeException(is_string($said) && $said !== '' ? $said : 'The Arduino compiler answered '.$response->status());
        }

        $found = [];

        foreach ((array) $response->json('libraries') as $library) {
            if (is_array($library) && is_string($library['name'] ?? null)) {
                $found[] = ['name' => $library['name'], 'version' => (string) ($library['version'] ?? ''), 'sentence' => (string) ($library['sentence'] ?? '')];
            }
        }

        return $found;
    }

    /** @return list<array{line: int, message: string}> */
    private static function lines(mixed $said): array
    {
        $lines = [];

        foreach (is_array($said) ? $said : [] as $each) {
            if (is_array($each)) {
                $lines[] = ['line' => (int) ($each['line'] ?? 0), 'message' => (string) ($each['message'] ?? '')];
            }
        }

        return $lines;
    }

    private static function count(mixed $value): ?int
    {
        return is_numeric($value) ? (int) $value : null;
    }
}
