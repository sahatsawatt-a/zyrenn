<?php

namespace App\Support\Code;

use App\Support\Lines;

/**
 * A file cut into pieces to compare: its functions and other blocks where
 * the language says where they are -- braces, or indentation for Python --
 * and windows of lines where it doesn't, or when asked for them.
 *
 * Only what a block's braces or indentation say is used, never a parser:
 * quick for any language, and close enough to find copies. A brace inside a
 * string or a comment is not counted.
 */
final class Pieces
{
    /** Languages whose blocks are in braces. */
    private const BRACES = ['php', 'javascript', 'typescript', 'go', 'rust', 'java', 'kotlin', 'swift', 'c', 'cpp', 'csharp', 'dart', 'scala', 'css'];

    /** A file of sections, its script's blocks in braces and the rest markup: a Vue or Svelte component. */
    private const SECTIONED = ['vue', 'svelte'];

    /** Languages whose blocks are by indentation. */
    private const INDENTED = ['python'];

    /**
     * The file's pieces, each with where it starts and ends (lines from 1)
     * and its text.
     *
     * @param  'blocks'|'windows'  $by
     * @return list<array{path: string, language: string, start: int, end: int, lines: int, text: string}>
     */
    public static function of(string $path, string $language, string $text, string $by = 'blocks', int $least = 6, int $window = 30): array
    {
        $lines = Lines::of($text);
        $spans = match (true) {
            $by === 'windows' => self::windows(count($lines), $window),
            in_array($language, self::SECTIONED, true) => self::sectioned($lines, $least, $window),
            in_array($language, self::BRACES, true) => self::braced($lines, $least),
            in_array($language, self::INDENTED, true) => self::indented($lines, $least),
            default => self::windows(count($lines), $window),
        };
        $pieces = [];

        foreach ($spans as [$start, $end]) {
            $body = array_slice($lines, $start, $end - $start + 1);
            // Blank lines don't make a piece longer
            $counted = count(array_filter($body, fn (string $line) => trim($line) !== ''));

            if ($counted >= $least) {
                $pieces[] = ['path' => $path, 'language' => $language, 'start' => $start + 1, 'end' => $end + 1, 'lines' => $counted, 'text' => implode("\n", $body)];
            }
        }

        return $pieces;
    }

    /**
     * A component's script cut into its blocks, by braces, and its markup
     * into windows -- a template's {{ }} are no blocks.
     *
     * @param  list<string>  $lines
     * @return list<array{int, int}>
     */
    private static function sectioned(array $lines, int $least, int $window): array
    {
        $from = null;
        $spans = [];
        $marked = [];

        foreach ($lines as $at => $line) {
            if ($from === null && preg_match('/^\s*<script\b/i', $line) === 1) {
                $from = $at + 1;
            } elseif ($from !== null && preg_match('/^\s*<\/script>/i', $line) === 1) {
                foreach (self::braced(array_slice($lines, $from, $at - $from), $least) as [$start, $end]) {
                    $spans[] = [$start + $from, $end + $from];
                }

                $marked = [...$marked, ...range($from - 1, $at)];
                $from = null;
            }
        }

        // The rest -- the template, the styles -- in windows, each wholly outside a script
        $outside = array_values(array_diff(array_keys($lines), $marked));

        foreach (self::windows(count($outside), $window) as [$start, $end]) {
            if ($end - $start === $outside[$end] - $outside[$start]) {
                $spans[] = [$outside[$start], $outside[$end]];
            }
        }

        usort($spans, fn (array $a, array $b) => $a[0] <=> $b[0]);

        return $spans;
    }

    /**
     * Whether a block's first line is a statement's -- if, for, while, try --
     * a part of a function, not a piece of its own.
     */
    private static function control(string $head): bool
    {
        return preg_match('/^\s*(\}\s*)?(if|else|elseif|for|foreach|while|do|switch|try|catch|finally|with|unless|loop)\b/', $head) === 1;
    }

    /**
     * Whether a block's first line opens a list of names brought in or
     * given out -- import { a, b } from, export { c }, use App\{X, Y} --
     * which every file has, and nothing to make one of.
     */
    private static function listOfNames(string $head): bool
    {
        return preg_match('/^\s*(import\b|export\s+(type\s+)?\{|use\s+[\w\\\\]+\{)/', $head) === 1;
    }

    /**
     * Blocks a brace opens and its partner closes, at the top and one deep
     * (a class's methods): from the line its head starts on.
     *
     * @param  list<string>  $lines
     * @return list<array{int, int}>
     */
    private static function braced(array $lines, int $least): array
    {
        $depth = 0;
        $open = [];
        $spans = [];
        $state = null;
        $headStart = null;

        foreach ($lines as $at => $line) {
            $plain = self::code($line, $state);

            if (trim($plain) !== '' && $headStart === null) {
                $headStart = $at;
            }

            $length = strlen($plain);

            for ($c = 0; $c < $length; $c++) {
                if ($plain[$c] === '{') {
                    $open[] = ['depth' => $depth, 'from' => $headStart ?? $at];
                    $depth++;
                } elseif ($plain[$c] === '}' && $depth > 0) {
                    $depth--;
                    $began = array_pop($open);

                    if ($began !== null && $began['depth'] <= 1 && $at - $began['from'] + 1 >= $least && ! self::listOfNames($lines[$began['from']]) && ! self::control($lines[$began['from']])) {
                        $spans[] = [$began['from'], $at];
                    }
                }
            }

            // A line that ends a statement, an entry or a block, or holds a
            // brace, starts a fresh head after it
            $end = rtrim($plain);

            if ($end === '' || preg_match('/[;{},]$/', $end) === 1 || str_contains($plain, '{') || str_contains($plain, '}')) {
                $headStart = null;
            }
        }

        // A class whole and its methods are both found: the methods are what repeat
        return self::innermost($spans);
    }

    /**
     * def and class blocks, and the lines indented under them.
     *
     * @param  list<string>  $lines
     * @return list<array{int, int}>
     */
    private static function indented(array $lines, int $least): array
    {
        $spans = [];
        $count = count($lines);

        foreach ($lines as $at => $line) {
            if (preg_match('/^(\s*)(async\s+def|def|class)\s/', $line, $head) !== 1) {
                continue;
            }

            $indent = strlen(str_replace("\t", '    ', $head[1]));
            $end = $at;

            for ($next = $at + 1; $next < $count; $next++) {
                $text = $lines[$next];

                if (trim($text) === '') {
                    continue;
                }

                if (strlen(str_replace("\t", '    ', $text)) - strlen(ltrim(str_replace("\t", '    ', $text))) <= $indent) {
                    break;
                }

                $end = $next;
            }

            if ($end - $at + 1 >= $least) {
                $spans[] = [$at, $end];
            }
        }

        return self::innermost($spans);
    }

    /**
     * Windows of lines, each overlapping the next by half.
     *
     * @return list<array{int, int}>
     */
    private static function windows(int $count, int $size): array
    {
        $size = max(4, $size);
        $spans = [];

        for ($start = 0; $start < $count; $start += max(1, intdiv($size, 2))) {
            $spans[] = [$start, min($count, $start + $size) - 1];

            if ($start + $size >= $count) {
                break;
            }
        }

        return $spans;
    }

    /**
     * Of spans one inside another, the inner ones; a span with none inside
     * it is kept whole.
     *
     * @param  list<array{int, int}>  $spans
     * @return list<array{int, int}>
     */
    private static function innermost(array $spans): array
    {
        // Two braces opened on one line and closed on another are one span
        $spans = array_values(array_unique($spans, SORT_REGULAR));
        $kept = [];

        foreach ($spans as $span) {
            $holds = false;

            foreach ($spans as $other) {
                if ($other !== $span && $other[0] >= $span[0] && $other[1] <= $span[1]) {
                    $holds = true;
                    break;
                }
            }

            if (! $holds) {
                $kept[] = $span;
            }
        }

        usort($kept, fn (array $a, array $b) => $a[0] <=> $b[0]);

        return $kept;
    }

    /**
     * A line with what is in its strings and comments blanked, so their
     * braces don't count; `$state` carries a comment or string left open.
     */
    private static function code(string $line, ?string &$state): string
    {
        $out = '';
        $length = strlen($line);

        for ($at = 0; $at < $length; $at++) {
            $char = $line[$at];
            $pair = substr($line, $at, 2);

            if ($state === '/*') {
                if ($pair === '*/') {
                    $state = null;
                    $at++;
                }

                continue;
            }

            if ($state !== null) {
                if ($char === '\\') {
                    $at++;
                } elseif ($char === $state) {
                    $state = null;
                }

                continue;
            }

            if ($pair === '//' || $char === '#' && ($at === 0 || $line[$at - 1] !== '$')) {
                break;
            }

            if ($pair === '/*') {
                $state = '/*';
                $at++;

                continue;
            }

            if ($char === '"' || $char === "'" || $char === '`') {
                $state = $char;

                continue;
            }

            $out .= $char;
        }

        // A quoted string doesn't carry on past its line, but a template string does
        if ($state === '"' || $state === "'") {
            $state = null;
        }

        return $out;
    }
}
