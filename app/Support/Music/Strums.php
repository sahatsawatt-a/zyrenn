<?php

namespace App\Support\Music;

/**
 * Chords played the ways a guitar or a bass plays them, from a pattern a
 * bar long written as text (resources/js/features/music/lib/strums.json
 * says how, and holds the presets): strummed down and up across a real
 * guitar shape, picked string by string, or a bass line on the roots,
 * fifths and walks between, louder and quicker the harder (intensity) it
 * is played. resources/js/features/music/lib/strums.ts writes the same
 * notes; both are tested on tests/fixtures/strums.json.
 */
final class Strums
{
    public const KINDS = ['strum', 'pick', 'bass', 'comp'];

    /** The open strings, low E to high E. */
    private const TUNING = [40, 45, 50, 55, 59, 64];

    /** @var array<string, list<array<string, mixed>>>|null */
    private static ?array $presets = null;

    /** @return array<string, list<array<string, mixed>>> */
    public static function presets(): array
    {
        return self::$presets ??= json_decode((string) file_get_contents(resource_path('js/features/music/lib/strums.json')), true);
    }

    /**
     * A preset by its name (any case), or the text itself as a pattern,
     * with `$options` over it.
     *
     * @param  array<string, mixed>  $options
     * @return array<string, mixed>
     */
    public static function pattern(string $kind, string $said, array $options = []): array
    {
        $preset = collect(self::presets()[$kind] ?? [])->first(fn (array $one) => mb_strtolower($one['name']) === mb_strtolower(trim($said)));

        return ['kind' => $kind, ...($preset ?? ['text' => trim($said)]), ...array_filter($options, fn ($value) => $value !== null)];
    }

    /**
     * A chord on a guitar: each string, low E first, the note it sounds or
     * null -- from the string with the chord's bass note, each the lowest
     * fret (0 to 4 above the capo) giving a note of the chord.
     *
     * @return list<int|null>
     */
    public static function shape(string $name, int $capo = 0): array
    {
        $chord = Chords::read($name);

        if ($chord === null) {
            return [null, null, null, null, null, null];
        }

        $classes = array_map(fn (int $p) => $p % 12, $chord['pitches']);
        $bass = $chord['bass'] % 12;
        $fretOf = function (int $string, callable $wanted) use ($capo): ?int {
            for ($fret = 0; $fret <= 4; $fret++) {
                if ($wanted((self::TUNING[$string] + $capo + $fret) % 12)) {
                    return $fret;
                }
            }

            return null;
        };

        $first = -1;

        foreach (self::TUNING as $string => $open) {
            if ($fretOf($string, fn (int $pc) => $pc === $bass) !== null) {
                $first = $string;

                break;
            }
        }

        if ($first < 0 || $first > 2) {
            $first = 1;
        }

        $shape = [];

        foreach (self::TUNING as $string => $open) {
            if ($string < $first) {
                $shape[] = null;

                continue;
            }

            $fret = $string === $first
                ? ($fretOf($string, fn (int $pc) => $pc === $bass) ?? $fretOf($string, fn (int $pc) => in_array($pc, $classes, true)))
                : $fretOf($string, fn (int $pc) => in_array($pc, $classes, true));

            $shape[] = $fret === null ? null : $open + $capo + $fret;
        }

        return $shape;
    }

    /**
     * Chords placed by bar -- each until the next, the last until `$toBar`
     * -- played in `$pattern`, each its own if it has one.
     *
     * @param  list<array{bar: int, name: string, pattern?: array<string, mixed>|null}>  $chords
     * @param  array<string, mixed>  $pattern
     * @return list<array{p: int, t: float, d: float, v: float}>
     */
    public static function notes(array $chords, array $pattern, int $beats, int $toBar, float $tempo, int $capo = 0): array
    {
        usort($chords, fn (array $a, array $b) => $a['bar'] <=> $b['bar']);
        $notes = [];

        foreach ($chords as $at => $chord) {
            $from = ($chord['bar'] - 1) * $beats;
            $to = (isset($chords[$at + 1]) ? $chords[$at + 1]['bar'] - 1 : $toBar) * $beats;

            foreach (self::played($chord['name'], $chords[$at + 1]['name'] ?? null, $chord['pattern'] ?? $pattern, $from, $to, $beats, $tempo, $capo) as $note) {
                $notes[] = ['p' => $note['p'], 't' => round($note['t'], 3), 'd' => round($note['d'], 3), 'v' => round($note['v'], 3)];
            }
        }

        return $notes;
    }

    /**
     * A pattern's steps, and which are accented.
     *
     * @return array{0: list<string>, 1: list<bool>}
     */
    private static function steps(string $kind, string $text): array
    {
        if ($kind === 'strum' || $kind === 'comp') {
            $hits = [];
            $accents = [];
            $accent = false;

            foreach (mb_str_split((string) preg_replace('/\s+/', '', $text)) as $char) {
                if ($char === '>') {
                    $accent = true;

                    continue;
                }

                if (in_array($char, ['D', 'U', 'x', '-'], true)) {
                    $hits[] = $char;
                    $accents[] = $accent;
                    $accent = false;
                }
            }

            return [$hits, $accents];
        }

        $hits = array_values(array_filter(preg_split('/\s+/', trim($text)) ?: [], fn (string $word) => $word !== ''));

        return [$hits, array_map(fn (string $hit) => strlen($hit) > 1 && str_starts_with($hit, '>'), $hits)];
    }

    /**
     * One chord's span, from beat `$from` to `$to`, in a pattern.
     *
     * @param  array<string, mixed>  $pattern
     * @return list<array{p: int, t: float, d: float, v: float}>
     */
    private static function played(string $name, ?string $next, array $pattern, float $from, float $to, int $beats, float $tempo, int $capo): array
    {
        [$hits, $accents] = self::steps((string) ($pattern['kind'] ?? 'strum'), (string) ($pattern['text'] ?? ''));
        $chord = Chords::read($name);

        if ($hits === [] || $chord === null) {
            return [];
        }

        $kind = $pattern['kind'] ?? 'strum';
        $ring = $pattern['ring'] ?? null;
        $intensity = max(0, min(1, (float) ($pattern['intensity'] ?? 0.6)));
        $step = $beats / count($hits);
        $loud = 0.45 + $intensity * 0.5;
        $ms = (float) ($pattern['speed'] ?? 18) * (1.3 - $intensity * 0.6);
        $spread = ($ms / 1000) * ($tempo / 60);
        $notes = [];

        $times = [];

        for ($bar = $from; $bar < $to; $bar += $beats) {
            foreach ($hits as $i => $hit) {
                $t = $bar + $i * $step;

                if ($t < $to) {
                    $times[] = ['t' => $t, 'hit' => $hit, 'accent' => $accents[$i]];
                }
            }
        }

        $sounding = array_values(array_filter($times, fn (array $one) => $one['hit'] !== '-'));
        $until = function (int $i) use ($times, $sounding, $to): float {
            foreach ($sounding as $one) {
                if ($one['t'] > $times[$i]['t']) {
                    return $one['t'];
                }
            }

            return $to;
        };
        $length = fn (int $i) => match ($ring) {
            'short' => min($step * 0.6, 0.2),
            'ring' => $to - $times[$i]['t'],
            default => max(0.05, $until($i) - $times[$i]['t']),
        };

        if ($kind === 'bass') {
            $root = $chord['bass'] - 12;
            $third = $chord['pitches'][1] - $chord['pitches'][0];
            $fifth = $chord['pitches'][2] - $chord['pitches'][0];
            $seventh = isset($chord['pitches'][3]) ? $chord['pitches'][3] - $chord['pitches'][0] : 10;
            $nextRoot = $next !== null ? (Chords::read($next)['bass'] ?? $chord['bass']) - 12 : $root;

            foreach ($times as $i => ['t' => $t, 'hit' => $hit, 'accent' => $accent]) {
                $word = strlen($hit) > 1 ? (string) preg_replace('/^>/', '', $hit) : $hit;
                $p = match ($word) {
                    'R' => $root,
                    '2' => $root + 2,
                    '3' => $root + $third,
                    '6' => $root + 9,
                    '7' => $root + $seventh,
                    '5' => $root + $fifth,
                    '8' => $root + 12,
                    '>' => $nextRoot >= $root ? $nextRoot - 1 : $nextRoot + 1,
                    default => null,
                };

                if ($p !== null) {
                    $notes[] = ['p' => $p, 't' => $t, 'd' => min($length($i), $until($i) - $t) * 0.95, 'v' => min(1, $loud + ($accent || $i % count($hits) === 0 ? 0.1 : 0))];
                }
            }

            return $notes;
        }

        if ($kind === 'comp') {
            foreach ($times as $i => ['t' => $t, 'hit' => $hit, 'accent' => $accent]) {
                if ($hit === '-') {
                    continue;
                }

                $ghost = $hit === 'x';
                $v = min(1, $ghost ? $loud * 0.45 : $loud + ($accent ? 0.12 + $intensity * 0.08 : 0));

                foreach ($chord['pitches'] as $n => $p) {
                    $notes[] = ['p' => $p, 't' => $t + $n * 0.004, 'd' => $ghost ? 0.12 : $length($i), 'v' => max(0.05, $v - $n * 0.015)];
                }
            }

            return $notes;
        }

        $strings = [];

        foreach (self::shape($name, $capo) as $string => $p) {
            if ($p !== null) {
                $strings[] = ['p' => $p, 'string' => $string];
            }
        }

        if ($kind === 'pick') {
            $bass = $strings[0];
            $alternate = $strings[1] ?? $bass;

            foreach ($times as ['t' => $t, 'hit' => $hit]) {
                if ($hit === 'x') {
                    foreach (array_slice($strings, 0, 3) as $one) {
                        $notes[] = ['p' => $one['p'], 't' => $t, 'd' => 0.04, 'v' => max(0.1, $loud * 0.4)];
                    }

                    continue;
                }

                foreach (explode('+', (string) preg_replace('/^>/', '', $hit)) as $word) {
                    $one = match (true) {
                        $word === 'T' || $word === 'T1' => $bass,
                        $word === 'T2' => $alternate,
                        preg_match('/^[1-6]$/', $word) === 1 => collect($strings)->firstWhere('string', 6 - (int) $word),
                        default => null,
                    };

                    if ($one !== null) {
                        $thumb = str_starts_with($word, 'T');
                        $notes[] = [
                            'p' => $one['p'],
                            't' => $t,
                            'd' => $ring === 'short' ? min($step, 0.25) : max($step, $to - $t > $step * 2 ? $step * 2 : $to - $t),
                            'v' => min(1, $loud * ($thumb ? 1 : 0.85)),
                        ];
                    }
                }
            }

            return $notes;
        }

        $hitStrings = match (true) {
            ($pattern['strings'] ?? null) === 'low' => array_slice($strings, 0, 3),
            ($pattern['strings'] ?? null) === 'high' => array_slice($strings, -4),
            $intensity < 0.35 => array_slice($strings, -5),
            default => $strings,
        };

        foreach ($times as $i => ['t' => $t, 'hit' => $hit, 'accent' => $accent]) {
            if ($hit === '-') {
                continue;
            }

            if ($hit === 'x') {
                foreach (array_slice($hitStrings, 1, 3) as $n => $one) {
                    $notes[] = ['p' => $one['p'], 't' => $t + $n * $spread * 0.5, 'd' => 0.06, 'v' => max(0.1, $loud * 0.45)];
                }

                continue;
            }

            $up = $hit === 'U';
            $order = $up ? array_slice(array_reverse($hitStrings), 0, 4) : $hitStrings;
            $v = min(1, $loud * ($up ? 0.8 : 1) + ($accent ? 0.15 + $intensity * 0.1 : 0));
            $late = $up ? $spread : 0;

            foreach ($order as $n => $one) {
                $notes[] = ['p' => $one['p'], 't' => $t + $late + $n * $spread, 'd' => $length($i), 'v' => max(0.05, $v - $n * 0.02)];
            }
        }

        return $notes;
    }
}
