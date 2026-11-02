<?php

namespace App\Support\Drive;

use App\Models\Drive\DriveFile;
use App\Models\Drive\Transcript;
use App\Models\Drive\TranscriptRun;

/**
 * How far what speech-to-text heard is from a recording's ground truth: the
 * character error rate -- the measure for Thai, which runs its words
 * together -- and the word error rate, with the difference itself to show.
 *
 * Both are counted the usual way, (substituted + deleted + inserted) over the
 * truth's length, with case, spaces and punctuation left out: a comma heard
 * as a full stop is not an error. The difference is found coarse to fine, so
 * an hour's recording is quick: piece by piece first (the truth keeps the
 * pieces it was put right from), then word by word in the pieces that
 * differ, then letter by letter in the words that do.
 */
final class TranscriptMeasure
{
    /** The most cells one comparison is given; past it the two sides are cut into parts that are. */
    private const MOST_CELLS = 16_000_000;

    /**
     * Every run of `$file` measured against its ground truth as it is now,
     * or its measures cleared when it has none.
     */
    public static function file(DriveFile $file): void
    {
        $transcript = $file->transcript;
        $truth = $transcript?->truth;

        foreach ($file->transcriptRuns()->get() as $run) {
            if ($truth === null || $run->text === null) {
                $run->forceFill(['measure' => null, 'diff' => null, 'measured_at' => null])->save();

                continue;
            }

            self::run($run, $transcript);
        }
    }

    /** `$run` measured against `$transcript`'s ground truth. */
    public static function run(TranscriptRun $run, Transcript $transcript): void
    {
        $found = self::compare((string) $transcript->truth, (string) $run->text);

        $run->forceFill([
            'measure' => [
                ...$found['measure'],
                'truth_at' => $transcript->truth_at?->toIso8601String(),
                'checked' => $transcript->truth_checked_at !== null,
            ],
            'diff' => json_encode($found['diff'], JSON_UNESCAPED_UNICODE),
            'measured_at' => now(),
        ])->save();
    }

    /**
     * What was heard against the truth: the error rates and their counts,
     * and the difference as [op, words] -- "=" both have it, "-" the truth
     * has and was not heard, "+" was heard and the truth has not.
     *
     * @return array{measure: array{cer: float|null, wer: float|null, chars: int, words: int, char_errors: int, word_errors: int}, diff: list<array{0: string, 1: string}>}
     */
    public static function compare(string $truth, string $heard): array
    {
        $said = self::pieces($truth);
        $got = self::pieces($heard);
        $diff = [];
        $charErrors = 0;
        $wordErrors = 0;

        // Piece by piece; where they differ, word by word
        foreach (self::regions(self::ops($said, $got, self::key(...))) as [$kind, $a, $b]) {
            $wordsA = $a === [] ? [] : explode(' ', implode(' ', $a));
            $wordsB = $b === [] ? [] : explode(' ', implode(' ', $b));

            if ($kind === '=') {
                self::add($diff, '=', implode(' ', $wordsA).' ');

                continue;
            }

            foreach (self::regions(self::ops($wordsA, $wordsB, self::key(...))) as [$inner, $x, $y]) {
                if ($inner === '=') {
                    self::add($diff, '=', implode(' ', $x).' ');

                    continue;
                }

                $wordErrors += max(self::counted($x), self::counted($y));
                [$errors, $ops] = self::letters(implode(' ', $x), implode(' ', $y));
                $charErrors += $errors;

                foreach ($ops as [$op, $text]) {
                    self::add($diff, $op, $text);
                }

                self::add($diff, '=', ' ');
            }
        }

        $chars = self::letterCount($truth);
        $words = self::counted(self::pieces($truth) === [] ? [] : explode(' ', implode(' ', self::pieces($truth))));

        return [
            'measure' => [
                'cer' => $chars > 0 ? round(min(1, $charErrors / $chars), 4) : null,
                'wer' => $words > 0 ? round(min(1, $wordErrors / $words), 4) : null,
                'chars' => $chars,
                'words' => $words,
                'char_errors' => $charErrors,
                'word_errors' => $wordErrors,
            ],
            'diff' => $diff,
        ];
    }

    /**
     * A transcript's pieces, each its words with single spaces, where each
     * starts left out.
     *
     * @return list<string>
     */
    private static function pieces(string $text): array
    {
        $pieces = [];

        foreach (preg_split('/\R/u', $text) ?: [] as $line) {
            $words = trim((string) preg_replace(['/^\s*\[\d{2}:\d{2}:\d{2}\]/u', '/\s+/u'], ['', ' '], $line));

            if ($words !== '') {
                $pieces[] = $words;
            }
        }

        return $pieces;
    }

    /** What is compared: no case, spaces or punctuation. */
    private static function key(string $text): string
    {
        return (string) preg_replace('/[^\p{L}\p{M}\p{N}]+/u', '', mb_strtolower($text));
    }

    /** How many letters, marks and digits: what the character error rate is over. */
    private static function letterCount(string $text): int
    {
        return (int) preg_match_all('/[\p{L}\p{M}\p{N}]/u', (string) preg_replace('/\[\d{2}:\d{2}:\d{2}\]/u', '', $text));
    }

    /**
     * Words that count -- not punctuation on its own.
     *
     * @param  list<string>  $words
     */
    private static function counted(array $words): int
    {
        return count(array_filter($words, fn (string $word) => self::key($word) !== ''));
    }

    /**
     * Two runs of words that differ, letter by letter: how many letters were
     * got wrong, and the difference to show.
     *
     * @return array{0: int, 1: list<array{0: string, 1: string}>}
     */
    private static function letters(string $a, string $b): array
    {
        if (self::key($a) === self::key($b)) {
            return [0, $a === '' ? [] : [['=', $a]]];
        }

        $errors = 0;
        $ops = [];

        foreach (self::regions(self::ops(mb_str_split($a), mb_str_split($b), fn (string $c) => mb_strtolower($c))) as [$kind, $x, $y]) {
            if ($kind === '=') {
                $ops[] = ['=', implode('', $x)];

                continue;
            }

            $errors += max(self::letterCount(implode('', $x)), self::letterCount(implode('', $y)));

            if ($x !== []) {
                $ops[] = ['-', implode('', $x)];
            }

            if ($y !== []) {
                $ops[] = ['+', implode('', $y)];
            }
        }

        return [$errors, $ops];
    }

    /**
     * The same and the differing runs of two lists, in order: ["=", a, a]
     * for what both have, ["~", from a, from b] for what differs.
     *
     * @param  list<array{0: string, 1: string}>  $ops
     * @return list<array{0: string, 1: list<string>, 2: list<string>}>
     */
    private static function regions(array $ops): array
    {
        $regions = [];

        foreach ($ops as [$op, $item]) {
            $last = array_key_last($regions);
            $kind = $op === '=' ? '=' : '~';

            if ($last === null || $regions[$last][0] !== $kind) {
                $regions[] = [$kind, [], []];
                $last = array_key_last($regions);
            }

            if ($op !== '+') {
                $regions[$last][1][] = $item;
            }

            if ($op !== '-') {
                $regions[$last][2][] = $item;
            }
        }

        return $regions;
    }

    /**
     * The longest run both lists have in common, as [op, item]: "=" in
     * both (the first list's), "-" only the first, "+" only the second.
     * Past MOST_CELLS the lists are cut into as many parts, each matched
     * with the part of the other at the same place.
     *
     * @param  list<string>  $a
     * @param  list<string>  $b
     * @param  callable(string): string  $key
     * @return list<array{0: string, 1: string}>
     */
    private static function ops(array $a, array $b, callable $key): array
    {
        $n = count($a);
        $m = count($b);

        if ($n * $m > self::MOST_CELLS) {
            $parts = (int) ceil(sqrt($n * $m / self::MOST_CELLS));
            $ops = [];

            for ($p = 0; $p < $parts; $p++) {
                $ops = [...$ops, ...self::ops(
                    array_slice($a, intdiv($n * $p, $parts), intdiv($n * ($p + 1), $parts) - intdiv($n * $p, $parts)),
                    array_slice($b, intdiv($m * $p, $parts), intdiv($m * ($p + 1), $parts) - intdiv($m * $p, $parts)),
                    $key,
                )];
            }

            return $ops;
        }

        $ka = array_map($key, $a);
        $kb = array_map($key, $b);

        // What each has from (i, j) on in common, a row at a time from the
        // end, and the way each cell went -- 0 both, 1 skip a's, 2 skip b's
        $way = str_repeat("\0", $n * $m);
        $below = array_fill(0, $m + 1, 0);

        for ($i = $n - 1; $i >= 0; $i--) {
            $row = array_fill(0, $m + 1, 0);

            for ($j = $m - 1; $j >= 0; $j--) {
                if ($ka[$i] === $kb[$j]) {
                    $row[$j] = $below[$j + 1] + 1;
                } elseif ($below[$j] >= $row[$j + 1]) {
                    $row[$j] = $below[$j];
                    $way[$i * $m + $j] = "\1";
                } else {
                    $row[$j] = $row[$j + 1];
                    $way[$i * $m + $j] = "\2";
                }
            }

            $below = $row;
        }

        $ops = [];
        $i = 0;
        $j = 0;

        while ($i < $n && $j < $m) {
            $went = $way[$i * $m + $j];

            if ($went === "\0") {
                $ops[] = ['=', $a[$i++]];
                $j++;
            } elseif ($went === "\1") {
                $ops[] = ['-', $a[$i++]];
            } else {
                $ops[] = ['+', $b[$j++]];
            }
        }

        for (; $i < $n; $i++) {
            $ops[] = ['-', $a[$i]];
        }

        for (; $j < $m; $j++) {
            $ops[] = ['+', $b[$j]];
        }

        return $ops;
    }

    /**
     * Onto the difference, joined to the last part when it is the same kind.
     *
     * @param  list<array{0: string, 1: string}>  $diff
     */
    private static function add(array &$diff, string $op, string $text): void
    {
        if ($text === '') {
            return;
        }

        $last = array_key_last($diff);

        if ($last !== null && $diff[$last][0] === $op) {
            $diff[$last][1] .= $text;
        } else {
            $diff[] = [$op, $text];
        }
    }
}
