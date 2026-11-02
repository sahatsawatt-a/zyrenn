<?php

namespace App\Support\Music;

/**
 * Drum patterns to start from, written into a range of bars as the page
 * writes them (resources/js/features/music/lib/patterns.ts), from the same
 * patterns.json: a bar of sixteenths each, the last bar a fill if asked.
 */
final class Patterns
{
    /** How hard a ghost note is played: about 30 of 127, by real drummers. */
    private const GHOST = 0.28;

    /** @var array{fill: array<int, string>, patterns: list<array{name: string, drums: array<int, string>}>}|null */
    private static ?array $data = null;

    /** @return array{fill: array<int, string>, patterns: list<array{name: string, drums: array<int, string>}>} */
    private static function data(): array
    {
        return self::$data ??= json_decode((string) file_get_contents(resource_path('js/features/music/lib/patterns.json')), true);
    }

    /** @return list<string> */
    public static function names(): array
    {
        return array_column(self::data()['patterns'], 'name');
    }

    /**
     * The pattern named `$name` (any case) in bars `$from` to `$to` (from 1,
     * both in), or null when there is no such pattern.
     *
     * @return list<array{p: int, t: float, d: float, v: float}>|null
     */
    public static function notes(string $name, int $beats, int $from, int $to, bool $fill): ?array
    {
        $pattern = collect(self::data()['patterns'])->first(fn (array $one) => strcasecmp($one['name'], trim($name)) === 0);

        if ($pattern === null) {
            return null;
        }

        $notes = [];

        for ($at = $from - 1; $at < $to; $at++) {
            $drums = $fill && $at === $to - 1 && $to > $from
                // Keyed by pitch: joined, not renumbered
                ? [42 => $pattern['drums'][42] ?? ''] + self::data()['fill']
                : $pattern['drums'];

            foreach ($drums as $p => $line) {
                for ($step = 0; $step < $beats * 4; $step++) {
                    $hit = $line === '' ? '.' : $line[$step % strlen($line)];

                    if ($hit === 'x' || $hit === 'X' || $hit === 'g') {
                        $t = $at * $beats + $step / 4;
                        $strength = match ($hit) {
                            'X' => 1.0,
                            'g' => self::GHOST,
                            default => 0.8 * self::accent((int) $p, $t, $beats),
                        };
                        $notes[] = ['p' => (int) $p, 't' => $t, 'd' => 0.25, 'v' => round($strength, 3)];
                    }
                }
            }
        }

        return $notes;
    }

    /**
     * How strong a drum is at a place in the bar, of its strongest there: the
     * means of 13 hours of real drummers (the Groove MIDI Dataset, rock, funk
     * and hip-hop). As resources/js/features/music/lib/patterns.ts accentOf.
     */
    public static function accent(int $p, float $t, int $beats): float
    {
        $beat = (int) floor(fmod($t, $beats));
        $within = $t - floor($t);
        $on = $within < 0.02;
        $backbeat = $on && $beat % 2 === 1;

        if (in_array($p, [42, 44, 46, 51, 53], true)) {
            return $on ? ($backbeat ? 1.0 : 0.9) : (abs($within - 0.5) < 0.02 ? 0.74 : 0.55);
        }

        if ($p === 38) {
            return $backbeat ? 1.0 : 0.75;
        }

        if ($p === 36) {
            return $on && $beat % 2 === 0 ? 1.0 : 0.85;
        }

        return 1.0;
    }

    /**
     * The drums whose hits are all as strong: written, not yet played.
     *
     * @param  list<array{p: int, v: float}>  $notes
     * @return list<int>
     */
    public static function flatDrums(array $notes): array
    {
        $first = [];
        $uneven = [];

        foreach ($notes as $note) {
            $first[$note['p']] ??= $note['v'];

            if (abs($note['v'] - $first[$note['p']]) >= 0.02) {
                $uneven[$note['p']] = true;
            }
        }

        return array_values(array_diff(array_keys($first), array_keys($uneven)));
    }
}
