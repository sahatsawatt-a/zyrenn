<?php

namespace App\Support\Board;

/**
 * How a part's value is marked on the part itself, read as
 * resources/js/features/circuits/markings.ts reads it -- colour bands, a
 * three-figure code, print -- so MCP says what a value looks like on the
 * part, and the values a part comes in from its series. Both are tested on
 * tests/fixtures/markings.json.
 */
final class Markings
{
    /** Each colour's figure, and what it multiplies by as the multiplier. */
    private const DIGIT = ['black' => 0, 'brown' => 1, 'red' => 2, 'orange' => 3, 'yellow' => 4, 'green' => 5, 'blue' => 6, 'violet' => 7, 'gray' => 8, 'white' => 9];

    private const TIMES = ['black' => 0, 'brown' => 1, 'red' => 2, 'orange' => 3, 'yellow' => 4, 'green' => 5, 'blue' => 6, 'violet' => 7, 'gold' => -1, 'silver' => -2];

    private const WITHIN = ['brown' => 1, 'red' => 2, 'green' => 0.5, 'blue' => 0.25, 'violet' => 0.1, 'gray' => 0.05, 'gold' => 5, 'silver' => 10];

    private const SERIES = [
        'E3' => [10, 22, 47],
        'E6' => [10, 15, 22, 33, 47, 68],
        'E12' => [10, 12, 15, 18, 22, 27, 33, 39, 47, 56, 68, 82],
        'E24' => [10, 11, 12, 13, 15, 16, 18, 20, 22, 24, 27, 30, 33, 36, 39, 43, 47, 51, 56, 62, 68, 75, 82, 91],
    ];

    private const PREFIX = ['p' => 1e-12, 'n' => 1e-9, 'u' => 1e-6, 'µ' => 1e-6, 'm' => 1e-3, '' => 1, 'k' => 1e3, 'K' => 1e3, 'M' => 1e6, 'R' => 1];

    /** An amount from what is written: "4.7k", "4k7", "100n", "10µF", "1M". */
    public static function readAmount(string $written): ?float
    {
        $typed = (string) preg_replace('/\s|Ω|ohms?|F$|H$/iu', '', $written);

        if (preg_match('/^(\d+)([pnuµmkKMR])(\d+)$/u', $typed, $split)) {
            return (float) "{$split[1]}.{$split[3]}" * self::PREFIX[$split[2]];
        }

        return preg_match('/^(\d+(?:\.\d+)?)([pnuµmkKM]?)$/u', $typed, $plain)
            ? (float) $plain[1] * self::PREFIX[$plain[2]]
            : null;
    }

    /** An amount written short, as a part's value is: 4700 as "4.7k". */
    public static function short(float $amount): string
    {
        foreach ([[1e6, 'M'], [1e3, 'k'], [1, ''], [1e-3, 'm'], [1e-6, 'µ'], [1e-9, 'n'], [1e-12, 'p']] as [$size, $prefix]) {
            if (abs($amount) >= $size * 0.999 || $prefix === 'p') {
                return self::number($amount / $size).$prefix;
            }
        }

        return self::number($amount);
    }

    /**
     * The values of a series between two amounts, smallest first.
     *
     * @return list<float>
     */
    public static function series(string $series, float $from, float $to): array
    {
        $figures = self::SERIES[$series] ?? self::SERIES['E12'];
        $values = [];

        for ($decade = (int) floor(log10($from)) - 1; $decade <= (int) ceil(log10($to)); $decade++) {
            foreach ($figures as $figure) {
                $value = (float) sprintf('%.3g', $figure / 10 * 10 ** $decade);

                if ($value >= $from * 0.999 && $value <= $to * 1.001) {
                    $values[(string) $value] = $value;
                }
            }
        }

        sort($values);

        return $values;
    }

    /**
     * The bands of so much: its figures, how many noughts, how near.
     *
     * @return list<string>
     */
    public static function bands(float $amount, int $count = 4): array
    {
        $places = $count === 5 ? 3 : 2;
        $tolerance = $count === 5 ? 'brown' : 'gold';

        if ($amount <= 0) {
            return [...array_fill(0, $places, 'black'), 'black', $tolerance];
        }

        $power = (int) floor(log10($amount)) - ($places - 1);
        $figures = (int) round($amount / 10 ** $power);

        if ($figures >= 10 ** $places) {
            $figures = (int) round($figures / 10);
            $power++;
        }

        $named = array_flip(self::DIGIT);
        $digits = array_map(fn (string $digit) => $named[(int) $digit], str_split(str_pad((string) $figures, $places, '0', STR_PAD_LEFT)));
        $times = array_search($power, self::TIMES, true);

        return [...$digits, $times === false ? ($power > 7 ? 'violet' : 'silver') : $times, $tolerance];
    }

    /** The three-figure code of so much, in the code's own unit: 100000 pF is "104", 4.7 is "4R7". */
    public static function code(float $amount): string
    {
        if ($amount <= 0) {
            return '000';
        }

        if ($amount < 10) {
            [$whole, $part] = [...explode('.', self::number((float) sprintf('%.2g', $amount))), '0'];

            return "{$whole}R{$part}";
        }

        $power = (int) floor(log10($amount)) - 1;
        $figures = (int) round($amount / 10 ** $power);

        if ($figures >= 100) {
            $figures = (int) round($figures / 10);
            $power++;
        }

        return str_pad((string) $figures, 2, '0', STR_PAD_LEFT).$power;
    }

    /**
     * A value as it is marked on a part whose record says how: its bands,
     * code or print, and in words how it reads. Null when it can't be read.
     *
     * @param  array<string, mixed>  $part
     * @return array<string, mixed>|null
     */
    public static function marked(array $part, string $value): ?array
    {
        $marking = $part['marking'] ?? null;
        $unit = (string) ($part['unit'] ?? '');
        $amount = self::readAmount($value);

        if (! is_array($marking)) {
            return null;
        }

        $written = $amount === null ? $value : self::short($amount).' '.$unit;

        return match ($marking['kind'] ?? null) {
            'bands' => $amount === null ? null : (function () use ($amount, $marking, $written) {
                $count = (int) ($marking['bands'] ?? 4);
                $colours = self::bands($amount, $count);
                $places = $count === 5 ? 3 : 2;

                return [
                    'bands' => $colours,
                    'said' => $written.': '.implode(', ', [
                        ...array_map(fn (string $colour) => "{$colour} ".self::DIGIT[$colour], array_slice($colours, 0, $places)),
                        "{$colours[$places]} ×".self::number(10 ** self::TIMES[$colours[$places]]),
                        "{$colours[$places + 1]} ±".self::number(self::WITHIN[$colours[$places + 1]]).'%',
                    ]),
                ];
            })(),
            'code' => $amount === null ? null : (function () use ($amount, $marking, $unit, $written) {
                $in = (string) ($marking['in'] ?? '');
                $code = self::code((float) sprintf('%.6g', $amount / self::PREFIX[$in]));

                return ['code' => $code, 'said' => "{$code}: {$written} (in {$in}{$unit})"];
            })(),
            'printed' => ['printed' => $text = str_replace('{value}', str_replace(' ', '', $written), (string) $marking['text']), 'said' => "Printed on it: {$text}"],
            'colour' => ['colour' => $value, 'said' => "It is {$value}"],
            default => null,
        };
    }

    /** A number as people write it: no trailing noughts. */
    private static function number(float $number): string
    {
        return rtrim(rtrim(sprintf('%.6F', (float) sprintf('%.3g', $number)), '0'), '.');
    }
}
