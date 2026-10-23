<?php

namespace App\Support\Tts;

use Carbon\CarbonInterface;
use Illuminate\Http\Client\ConnectionException;
use Illuminate\Http\Client\Response;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Http;
use RuntimeException;

/**
 * Text-to-speech: the `tts` service (docker/tts, #83), on a machine that
 * loads docker-compose.tts.yml. Thai, English or both in one sentence, in a
 * voice copied from a few seconds of someone (F5-TTS Thai), or English in
 * Kokoro's own voices. Asked through here by the Lab and narrated films.
 */
final class Tts
{
    /** Whether this machine has it: services.tts.url is set. */
    public static function on(): bool
    {
        return filled(config('services.tts.url'));
    }

    /**
     * Its engines and the voices it keeps, as docker/tts/server.py lists
     * them: {engines: [{key, name, about, langs, voices, copies}], voices:
     * [{id, name, text, made}]}. Empty lists when it is off or not answering.
     *
     * @return array{engines: list<array<string, mixed>>, voices: list<array<string, mixed>>}
     */
    public static function catalog(bool $fresh = false): array
    {
        if (! self::on()) {
            return ['engines' => [], 'voices' => []];
        }

        if ($fresh) {
            Cache::forget('tts.catalog');
        }

        return Cache::remember('tts.catalog', 30, function () {
            try {
                $said = Http::timeout(5)->connectTimeout(2)->get(self::url('/health'))->json();
            } catch (ConnectionException) {
                return ['engines' => [], 'voices' => []];
            }

            return [
                'engines' => array_values(array_filter((array) ($said['engines'] ?? []), is_array(...))),
                'voices' => array_values(array_filter((array) ($said['voices'] ?? []), is_array(...))),
            ];
        });
    }

    /**
     * `$text` said by `$engine` in `$voice` (a built-in voice, or a kept
     * voice's id): {wav: bytes, ms: how long it took, seconds: how long it is}.
     * A kept voice copies `$clip`: one of its recordings in the sentence's
     * language (match, text-to-speech's own choice when left out), or the
     * first one kept (first); `$clips` the one chosen for a language, by its
     * sentence's number ({mixed: 10}).
     *
     * @param  array<string, int>  $clips
     * @return array{wav: string, ms: int, seconds: float}
     *
     * @throws RuntimeException when it is off, cannot be reached, or could not
     */
    public static function speak(string $text, string $engine, string $voice, string $lang = 'th', float $speed = 1.0, ?string $clip = null, array $clips = []): array
    {
        if (! self::on()) {
            throw new RuntimeException('Speech is not set up on this machine');
        }

        try {
            // A long text in a copied voice takes a while, the first time with its loading
            $response = Http::asForm()->timeout(300)->connectTimeout(5)->post(self::url('/speak'), [
                'text' => $text, 'engine' => $engine, 'voice' => $voice, 'lang' => $lang, 'speed' => $speed,
                ...($clip === null ? [] : ['clip' => $clip]),
                ...($clips === [] ? [] : ['clips' => json_encode($clips)]),
            ]);
        } catch (ConnectionException) {
            throw new RuntimeException('Speech is not running');
        }

        if (! $response->successful()) {
            $said = $response->json('error');

            throw new RuntimeException(is_string($said) && $said !== '' ? $said : 'Speech answered '.$response->status());
        }

        return [
            'wav' => $response->body(),
            'ms' => (int) $response->header('X-Took-Ms'),
            'seconds' => (float) $response->header('X-Seconds'),
        ];
    }

    /**
     * A voice kept from a recording of `$path` and the words said in it.
     *
     * @return array{id: string, name: string}
     *
     * @throws RuntimeException
     */
    public static function keepVoice(string $path, string $name, string $words, string $called): array
    {
        if (! self::on()) {
            throw new RuntimeException('Speech is not set up on this machine');
        }

        $file = fopen($path, 'r') ?: throw new RuntimeException('The recording could not be read');

        try {
            $response = Http::timeout(60)->connectTimeout(5)->attach('audio', $file, $name)
                ->post(self::url('/voices'), ['text' => $words, 'name' => $called]);
        } catch (ConnectionException) {
            throw new RuntimeException('Speech is not running');
        } finally {
            if (is_resource($file)) {
                fclose($file);
            }
        }

        if (! $response->successful()) {
            $said = $response->json('error');

            throw new RuntimeException(is_string($said) && $said !== '' ? $said : 'Speech answered '.$response->status());
        }

        Cache::forget('tts.catalog');

        return ['id' => (string) $response->json('id'), 'name' => (string) $response->json('name')];
    }

    /**
     * How a recording sounds (#87): {seconds, mean_db, peak_db, clipped
     * (share of samples at full scale), quiet_start, quiet_end}.
     *
     * @return array<string, mixed>
     *
     * @throws RuntimeException
     */
    public static function measure(string $path, string $name): array
    {
        return self::upload('/measure', $path, $name);
    }

    /**
     * A kept recording, sent for the voice to learn from (#87). Answers how
     * many it has.
     *
     * @throws RuntimeException
     */
    public static function putTake(string $voice, int $n, string $path, string $name, string $words): int
    {
        return (int) (self::upload("/voices/{$voice}/takes/{$n}", $path, $name, ['text' => $words], 'PUT')['takes'] ?? 0);
    }

    /** A recording taken back from what the voice learns from. */
    public static function dropTake(string $voice, int $n): void
    {
        self::call('DELETE', "/voices/{$voice}/takes/{$n}");
    }

    /**
     * Learn the voice until `$until`, carrying on from where it last got to.
     *
     * @throws RuntimeException when it cannot start (one at a time, too few recordings)
     */
    public static function train(string $voice, CarbonInterface $until): void
    {
        self::call('POST', "/voices/{$voice}/train", ['until' => $until->getTimestamp()]);
    }

    /** Stop learning now, keeping where it got to. */
    public static function stop(string $voice): void
    {
        self::call('POST', "/voices/{$voice}/train/stop");
    }

    /**
     * Where its learning stands: {state, update, saved: [updates], until,
     * running, takes, error}.
     *
     * @return array<string, mixed>
     */
    public static function progress(string $voice): array
    {
        return self::call('GET', "/voices/{$voice}/train");
    }

    /**
     * @param  array<string, mixed>  $fields
     * @return array<string, mixed>
     *
     * @throws RuntimeException
     */
    private static function upload(string $path, string $file, string $name, array $fields = [], string $method = 'POST'): array
    {
        if (! self::on()) {
            throw new RuntimeException('Speech is not set up on this machine');
        }

        $handle = fopen($file, 'r') ?: throw new RuntimeException('The recording could not be read');

        try {
            $request = Http::timeout(120)->connectTimeout(5)->attach('audio', $handle, $name);
            $response = $method === 'PUT' ? $request->put(self::url($path), $fields) : $request->post(self::url($path), $fields);
        } catch (ConnectionException) {
            throw new RuntimeException('Speech is not running');
        } finally {
            if (is_resource($handle)) {
                fclose($handle);
            }
        }

        return self::answer($response);
    }

    /**
     * @param  array<string, mixed>  $fields
     * @return array<string, mixed>
     *
     * @throws RuntimeException
     */
    private static function call(string $method, string $path, array $fields = []): array
    {
        if (! self::on()) {
            throw new RuntimeException('Speech is not set up on this machine');
        }

        try {
            $request = Http::asForm()->timeout(30)->connectTimeout(5);
            $response = match ($method) {
                'GET' => $request->get(self::url($path)),
                'DELETE' => $request->delete(self::url($path)),
                default => $request->post(self::url($path), $fields),
            };
        } catch (ConnectionException) {
            throw new RuntimeException('Speech is not running');
        }

        return self::answer($response);
    }

    /**
     * @return array<string, mixed>
     *
     * @throws RuntimeException
     */
    private static function answer(Response $response): array
    {
        if (! $response->successful()) {
            $said = $response->json('error');

            throw new RuntimeException(is_string($said) && $said !== '' ? $said : 'Speech answered '.$response->status());
        }

        return (array) $response->json();
    }

    private static function url(string $path): string
    {
        return rtrim((string) config('services.tts.url'), '/').$path;
    }
}
