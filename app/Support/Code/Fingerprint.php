<?php

namespace App\Support\Code;

/**
 * Text made into a fingerprint that two copies share: its words and signs
 * (tokens), comments left out, strings and numbers each as one -- and, when
 * asked, every name as one, so a copy with its names changed still matches.
 * Runs of a few tokens (shingles) are hashed once each, and the smallest
 * hash in each of 64 bins kept (one-permutation MinHash): two pieces are as
 * alike as the bins they share.
 */
final class Fingerprint
{
    /** Bins in a signature. */
    public const BINS = 64;

    /** Tokens in a run. */
    public const RUN = 5;

    /** An empty bin. */
    private const EMPTY = -1;

    /** Words a language means something by: kept when names are not. */
    private const KEYWORDS = [
        'if', 'else', 'elseif', 'for', 'foreach', 'while', 'do', 'switch', 'case', 'default', 'break', 'continue', 'return', 'yield',
        'function', 'fn', 'def', 'class', 'interface', 'trait', 'enum', 'struct', 'impl', 'new', 'try', 'catch', 'finally', 'throw',
        'public', 'private', 'protected', 'static', 'final', 'abstract', 'const', 'let', 'var', 'val', 'async', 'await', 'import',
        'export', 'from', 'use', 'namespace', 'package', 'match', 'in', 'of', 'and', 'or', 'not', 'true', 'false', 'null', 'none',
        'this', 'self', 'super', 'extends', 'implements', 'instanceof', 'typeof', 'void', 'int', 'string', 'bool', 'float', 'array',
    ];

    /**
     * The text's tokens, as alike copies have them alike.
     *
     * @return list<string>
     */
    public static function tokens(string $text, bool $names = true): array
    {
        // Comments: to the end of a line, and between /* */ or <!-- -->
        $text = (string) preg_replace(['#/\*.*?\*/#s', '#<!--.*?-->#s', '#(?<![:"\'\w$])//[^\n]*#', '#(?<![$\w])\#[^\n{]*#'], ' ', $text);
        preg_match_all('/"(?:\\\\.|[^"\\\\])*"|\'(?:\\\\.|[^\'\\\\])*\'|`(?:\\\\.|[^`\\\\])*`|\d[\d._]*|[$@]?[A-Za-z_][A-Za-z0-9_]*|==?=?|!==?|<=|>=|->|=>|::|\+\+|--|&&|\|\||\S/', $text, $found);
        $tokens = [];

        foreach ($found[0] as $token) {
            $tokens[] = match (true) {
                $token[0] === '"' || $token[0] === "'" || $token[0] === '`' => 'S',
                ctype_digit($token[0]) => 'N',
                ! $names && preg_match('/^[$@]?[A-Za-z_]/', $token) === 1 && ! in_array(strtolower(ltrim($token, '$@')), self::KEYWORDS, true) => 'V',
                default => strtolower($token),
            };
        }

        return $tokens;
    }

    /**
     * Whether the tokens are data rather than code: a list or a map of
     * values (a colour table, a list of names) -- alike in its shape to
     * every other, and nothing to make one of.
     *
     * @param  list<string>  $tokens
     */
    public static function isData(array $tokens): bool
    {
        if ($tokens === []) {
            return true;
        }

        $values = count(array_filter($tokens, fn (string $token) => in_array($token, ['S', 'N', 'V', ':', ',', '{', '}', '[', ']', '=>', 'true', 'false', 'null'], true)
            || preg_match('/^[$@]?[a-z_][a-z0-9_]*$/', $token) === 1 && ! in_array($token, self::KEYWORDS, true)));

        return $values / count($tokens) > 0.9;
    }

    /**
     * The tokens' signature: the smallest hash in each bin of their runs,
     * -1 where none fell.
     *
     * @param  list<string>  $tokens
     * @return list<int>
     */
    public static function signature(array $tokens, int $run = self::RUN): array
    {
        $bins = array_fill(0, self::BINS, PHP_INT_MAX);
        $count = count($tokens);

        for ($at = 0; $at + $run <= $count; $at++) {
            $hash = crc32(implode("\x1f", array_slice($tokens, $at, $run)));
            $bin = $hash % self::BINS;
            $value = intdiv($hash, self::BINS);

            if ($value < $bins[$bin]) {
                $bins[$bin] = $value;
            }
        }

        return array_values(array_map(fn (int $value) => $value === PHP_INT_MAX ? self::EMPTY : $value, $bins));
    }

    /**
     * How alike two signatures say their pieces are, 0 to 1: the share of
     * the bins either filled that both filled the same.
     *
     * @param  list<int>  $a
     * @param  list<int>  $b
     */
    public static function alike(array $a, array $b): float
    {
        $filled = 0;
        $same = 0;

        foreach ($a as $bin => $value) {
            $other = $b[$bin] ?? self::EMPTY;

            if ($value === self::EMPTY && $other === self::EMPTY) {
                continue;
            }

            $filled++;

            if ($value === $other) {
                $same++;
            }
        }

        return $filled === 0 ? 0.0 : $same / $filled;
    }
}
