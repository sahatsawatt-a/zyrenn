<?php

namespace App\Support\Code;

use Illuminate\Http\Client\ConnectionException;
use Illuminate\Support\Facades\Http;

/**
 * The copies in a codebase as jscpd finds them: the same run of code, token
 * for token, in two places -- the step "Code: find copies (jscpd)". jscpd
 * runs in the code service (docker/code/copies.mjs), sent the files' text;
 * it reads them and runs nothing.
 *
 * Beside "Code: find alike pieces" (Similar), which compares fingerprints of
 * whole functions and so finds copies with their names changed, this is the
 * well-known tool's count: how much of a codebase is copied, by language,
 * the same number jscpd gives when run by hand.
 */
final class Copies
{
    /** A codebase's text sent at most; the code service takes 48 MB. */
    public const MOST_BYTES = 40 * 1024 * 1024;

    /** How strictly tokens are compared, as jscpd names it. */
    public const MODES = ['strict', 'mild', 'weak'];

    /**
     * The copies among these files.
     *
     * @param  iterable<array{path: string, text: string}>  $files
     * @param  array{lines?: int, tokens?: int, mode?: string}  $how
     * @return array{files: int, total: array<string, int|float>, formats: array<string, array<string, int|float>>, clones: list<array<string, mixed>>, cut: bool}
     */
    public static function find(iterable $files, array $how = []): array
    {
        $sent = [];
        $bytes = 0;

        foreach ($files as $file) {
            $bytes += strlen($file['text']);

            if ($bytes > self::MOST_BYTES) {
                throw new CodeFailed('The codebase is more than '.(self::MOST_BYTES / 1024 / 1024).' MB of text: keep to part of it with Only or Not.');
            }

            $sent[] = ['path' => $file['path'], 'text' => $file['text']];
        }

        if ($sent === []) {
            throw new CodeFailed('There are no files to look at: the codebase is empty, or Only and Not left nothing.');
        }

        $body = (string) json_encode([
            'files' => $sent,
            'lines' => $how['lines'] ?? 5,
            'tokens' => $how['tokens'] ?? 50,
            'mode' => in_array($how['mode'] ?? null, self::MODES, true) ? $how['mode'] : 'mild',
        ], JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE | JSON_INVALID_UTF8_SUBSTITUTE);
        unset($sent);

        try {
            // The service stops jscpd at 140 s; a step is stopped at 150
            $response = Http::timeout(145)->withBody($body, 'application/json')
                ->post(rtrim((string) config('services.code.url'), '/').'/copies');
        } catch (ConnectionException) {
            throw new CodeFailed('The code service could not be reached: jscpd runs in the "code" container.');
        }

        $answer = $response->json();

        if (! $response->successful() || ! is_array($answer)) {
            throw new CodeFailed('The code service could not look: '.(is_array($answer) ? ($answer['error'] ?? $response->status()) : $response->status()).'.');
        }

        if (! ($answer['ok'] ?? false)) {
            throw new CodeFailed((string) ($answer['error'] ?? 'jscpd could not read it.'));
        }

        /** @var array{files: int, total: array<string, int|float>, formats: array<string, array<string, int|float>>, clones: list<array<string, mixed>>, cut: bool} $answer */
        return $answer;
    }

    /**
     * A report to read, or give an AI: the totals, each language, and the
     * longest copies with where both halves are.
     *
     * @param  array{files: int, total: array<string, int|float>, formats: array<string, array<string, int|float>>, clones: list<array<string, mixed>>}  $found
     */
    public static function report(array $found, int $most): string
    {
        $total = $found['total'];
        $lines = [sprintf(
            '%s copies: %s of %s lines are copied (%s%%), in %s files.',
            number_format((int) $total['clones']),
            number_format((int) $total['duplicatedLines']),
            number_format((int) $total['lines']),
            $total['percentage'],
            number_format($found['files']),
        )];

        if ($found['formats'] !== []) {
            $lines[] = '';
            $lines[] = 'By language:';

            foreach ($found['formats'] as $format => $each) {
                $lines[] = sprintf('- %s: %s%% (%s of %s lines, %s copies)', $format, $each['percentage'], number_format((int) $each['duplicatedLines']), number_format((int) $each['lines']), number_format((int) $each['clones']));
            }
        }

        if ($found['clones'] !== []) {
            $lines[] = '';
            $lines[] = 'Longest copies:';

            foreach (array_slice($found['clones'], 0, $most) as $clone) {
                $lines[] = sprintf('- %d lines (%s): %s:%d-%d = %s:%d-%d', $clone['lines'], $clone['format'], $clone['a']['path'], $clone['a']['start'], $clone['a']['end'], $clone['b']['path'], $clone['b']['start'], $clone['b']['end']);
            }
        }

        return implode("\n", $lines);
    }
}
