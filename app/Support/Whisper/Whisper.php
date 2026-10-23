<?php

namespace App\Support\Whisper;

use Illuminate\Http\Client\ConnectionException;
use Illuminate\Support\Facades\Http;
use RuntimeException;

/**
 * Speech-to-text: the `whisper` service (docker/whisper, whisper.cpp brought
 * over from Prism), on a machine that loads docker-compose.whisper.yml. It
 * turns a recording into words on this machine; nothing leaves it. The model,
 * the GPU or CPU and ffmpeg are all the service's. Asked through here by
 * TranscribeDriveFile.
 */
final class Whisper
{
    /** How long one recording may take: a long one on the CPU runs many minutes. */
    public const TIMEOUT = 1700;

    /** Whether this machine has it: services.whisper.url is set. */
    public static function on(): bool
    {
        return filled(config('services.whisper.url'));
    }

    /**
     * The words of the recording at `$path`: {text, language, duration_ms,
     * segments: [{from, to, text}], backend, model}. The service streams its answer,
     * read as it comes: `$onProgress(int $percent)` hears how far it has got
     * and `$onSegment(string $text, string $at)` each piece of words as it is
     * made out, `$at` its start as HH:MM:SS. `$language` is what to listen for
     * (th, en, or auto to tell by itself); left out, services.whisper.language.
     *
     * @param  callable(int): void|null  $onProgress
     * @param  callable(string, string): void|null  $onSegment
     * @return array{text: string, language: string|null, duration_ms: int|null, segments: list<array{from: int|null, to: int|null, text: string}>, backend: string|null, model: string|null}
     *
     * @throws RuntimeException when it is off, cannot be reached, or could not
     */
    public static function transcribe(string $path, string $name, ?callable $onProgress = null, ?callable $onSegment = null, ?string $language = null): array
    {
        if (! self::on()) {
            throw new RuntimeException('Transcribing is not set up on this machine');
        }

        $file = fopen($path, 'r') ?: throw new RuntimeException('The recording could not be read');

        try {
            // Streamed both ways: the recording goes from disk, and the answer
            // is read line by line as it comes rather than all at the end
            $response = Http::timeout(self::TIMEOUT)->connectTimeout(10)
                ->withOptions(['stream' => true])
                ->attach('file', $file, $name)
                ->post(rtrim((string) config('services.whisper.url'), '/').'/transcribe', [
                    'language' => $language ?? (string) config('services.whisper.language', 'auto'),
                ]);
        } catch (ConnectionException) {
            throw new RuntimeException('Speech-to-text is not running');
        } finally {
            if (is_resource($file)) {
                fclose($file);
            }
        }

        if (! $response->successful()) {
            $said = json_decode($response->body(), true);

            throw new RuntimeException('Speech-to-text answered '.$response->status().(is_array($said) && is_string($said['error'] ?? null) ? ': '.$said['error'] : ''));
        }

        $result = null;
        $error = null;
        $read = function (string $line) use (&$result, &$error, $onProgress, $onSegment): void {
            $message = json_decode(trim($line), true);

            match (is_array($message) ? ($message['type'] ?? '') : '') {
                'progress' => $onProgress === null ? null : $onProgress(max(0, min(100, (int) ($message['pct'] ?? 0)))),
                'segment' => $onSegment === null ? null : $onSegment(trim((string) ($message['text'] ?? '')), (string) ($message['t'] ?? '')),
                'result' => $result = $message,
                'error' => $error = (string) ($message['detail'] ?? 'It could not'),
                default => null,
            };
        };

        $body = $response->toPsrResponse()->getBody();
        $buffer = '';

        while (! $body->eof()) {
            $buffer .= $body->read(8192);

            while (($end = strpos($buffer, "\n")) !== false) {
                $read(substr($buffer, 0, $end));
                $buffer = substr($buffer, $end + 1);
            }
        }

        if (trim($buffer) !== '') {
            $read($buffer);
        }

        if ($error !== null) {
            throw new RuntimeException('Speech-to-text could not: '.mb_substr(trim($error), -300));
        }

        if (! is_array($result)) {
            throw new RuntimeException('Speech-to-text stopped before it finished');
        }

        $segments = array_values(array_map(fn ($segment) => [
            'from' => is_numeric($segment['from'] ?? null) ? (int) $segment['from'] : null,
            'to' => is_numeric($segment['to'] ?? null) ? (int) $segment['to'] : null,
            'text' => trim((string) ($segment['text'] ?? '')),
        ], array_filter((array) ($result['segments'] ?? []), is_array(...))));
        $tidy = Repeats::tidy($segments);

        return [
            // The service's own words unless something said over was taken out
            'text' => $tidy === $segments ? trim((string) ($result['text'] ?? '')) : implode(' ', array_column($tidy, 'text')),
            'language' => is_string($result['language'] ?? null) ? $result['language'] : null,
            'duration_ms' => is_numeric($result['duration_ms'] ?? null) ? (int) $result['duration_ms'] : null,
            'segments' => $tidy,
            'backend' => is_string($result['backend'] ?? null) ? $result['backend'] : null,
            // Which model made it out: Thai can go to a Thai model (docker/whisper)
            'model' => is_string($result['model'] ?? null) ? $result['model'] : null,
        ];
    }
}
