<?php

namespace App\Support\Music;

/**
 * Chords by their names -- "F", "Dm", "Bbmaj7", "G/B", "Am7b5" -- voiced
 * close around middle C (the root from G3 up) with a bass note under them,
 * and written into bars in a style: held, struck on each beat, rising note
 * by note, or strummed. resources/js/features/music/lib/chords.ts reads the
 * names the same way; both are tested on tests/fixtures/chords.json.
 */
final class Chords
{
    private const ROOTS = ['C' => 0, 'D' => 2, 'E' => 4, 'F' => 5, 'G' => 7, 'A' => 9, 'B' => 11];

    /** Each kind of chord by what follows its root, as steps above it. */
    public const QUALITIES = [
        '' => [0, 4, 7], '5' => [0, 7, 12], 'maj' => [0, 4, 7], 'M' => [0, 4, 7],
        'm' => [0, 3, 7], 'min' => [0, 3, 7], '-' => [0, 3, 7],
        '7' => [0, 4, 7, 10], 'maj7' => [0, 4, 7, 11], 'M7' => [0, 4, 7, 11],
        'm7' => [0, 3, 7, 10], 'min7' => [0, 3, 7, 10],
        'dim' => [0, 3, 6], '°' => [0, 3, 6], 'dim7' => [0, 3, 6, 9],
        'm7b5' => [0, 3, 6, 10], 'ø' => [0, 3, 6, 10],
        'aug' => [0, 4, 8], '+' => [0, 4, 8],
        'sus' => [0, 5, 7], 'sus4' => [0, 5, 7], 'sus2' => [0, 2, 7],
        'add9' => [0, 4, 7, 14], '6' => [0, 4, 7, 9], 'm6' => [0, 3, 7, 9],
        '9' => [0, 4, 7, 10, 14], 'maj9' => [0, 4, 7, 11, 14], 'm9' => [0, 3, 7, 10, 14],
        '11' => [0, 4, 7, 10, 14, 17], '13' => [0, 4, 7, 10, 14, 21], 'm11' => [0, 3, 7, 10, 14, 17],
        '7b9' => [0, 4, 7, 10, 13], '7#9' => [0, 4, 7, 10, 15], '7#11' => [0, 4, 7, 10, 18], '7b5' => [0, 4, 6, 10],
        '7sus4' => [0, 5, 7, 10], 'maj7#11' => [0, 4, 7, 11, 18], '69' => [0, 4, 7, 9, 14],
    ];

    public const STYLES = ['sustain', 'block', 'arpeggio', 'strum'];

    /**
     * A chord's notes and its bass, or null for a name that isn't one.
     *
     * @return array{pitches: list<int>, bass: int}|null
     */
    public static function read(string $name): ?array
    {
        if (preg_match('/^([A-G])([#b♯♭]?)(.*?)(?:\/([A-G])([#b♯♭]?))?$/u', trim($name), $m) !== 1) {
            return null;
        }

        $quality = $m[3];

        if (! array_key_exists($quality, self::QUALITIES)) {
            return null;
        }

        $root = self::pitchClass($m[1], $m[2]);
        $low = 55 + (($root - 7 + 12) % 12);
        $pitches = array_map(fn (int $step) => $low + $step, self::QUALITIES[$quality]);
        $bass = $low - 12;

        if (($m[4] ?? '') !== '') {
            $bass += (self::pitchClass($m[4], $m[5] ?? '') - $root + 12) % 12;
        }

        return ['pitches' => $pitches, 'bass' => $bass];
    }

    /**
     * Chords placed by bar written as notes, each lasting until the next
     * (or `$bars` bars), in `$style`; with `$bass`, the bass notes instead,
     * on each beat. Chords are [bar, name] with bars from 1.
     *
     * @param  list<array{0: int, 1: string}>  $chords
     * @return list<array{p: int, t: float, d: float, v: float}>
     */
    public static function notes(array $chords, string $style, int $beats, int $bars, bool $bass = false): array
    {
        usort($chords, fn (array $a, array $b) => $a[0] <=> $b[0]);
        $notes = [];

        foreach ($chords as $at => [$bar, $name]) {
            $chord = self::read($name);

            if ($chord === null) {
                continue;
            }

            $start = ($bar - 1) * $beats;
            $end = (isset($chords[$at + 1]) ? $chords[$at + 1][0] - 1 : $bars) * $beats;

            for ($t = $start; $t < $end; $t += ($bass || $style !== 'sustain') ? 1 : $end - $start) {
                $first = ($t - $start) % $beats === 0;
                $span = min($style === 'sustain' && ! $bass ? $end - $start : 1, $end - $t);

                if ($bass) {
                    $notes[] = ['p' => $chord['bass'] - 12, 't' => (float) $t, 'd' => 0.9, 'v' => $first ? 0.85 : 0.7];

                    continue;
                }

                foreach (self::played($chord['pitches'], $style, (float) $t, (float) $span, $first, intdiv((int) ($t - $start), 1)) as $note) {
                    $notes[] = $note;
                }
            }
        }

        return $notes;
    }

    /**
     * One beat's (or for sustain, the whole chord's) notes in a style.
     *
     * @param  list<int>  $pitches
     * @return list<array{p: int, t: float, d: float, v: float}>
     */
    private static function played(array $pitches, string $style, float $t, float $span, bool $first, int $beat): array
    {
        $loud = $first ? 0.8 : 0.65;

        return match ($style) {
            // Two eighths a beat, rising through the chord: which note by
            // where in the bar, when by which half of the beat
            'arpeggio' => array_map(fn (int $half) => [
                'p' => [...$pitches, $pitches[0] + 12][(($beat * 2 + $half) % 4) % (count($pitches) + 1)],
                't' => $t + $half / 2,
                'd' => 0.5,
                'v' => 0.7,
            ], [0, 1]),
            // Down on the beat, the strings a moment apart; up on the off-beat
            'strum' => [
                ...array_map(fn (int $i) => ['p' => $pitches[$i], 't' => $t + $i * 0.02, 'd' => 0.45, 'v' => $loud], array_keys($pitches)),
                ...array_map(fn (int $i) => ['p' => $pitches[$i], 't' => $t + 0.5 + (count($pitches) - 1 - $i) * 0.02, 'd' => 0.4, 'v' => 0.55], array_keys($pitches)),
            ],
            'block' => array_map(fn (int $p) => ['p' => $p, 't' => $t, 'd' => 0.9, 'v' => $loud], $pitches),
            default => array_map(fn (int $p) => ['p' => $p, 't' => $t, 'd' => $span, 'v' => 0.7], $pitches),
        };
    }

    private static function pitchClass(string $letter, string $accidental): int
    {
        return (self::ROOTS[$letter] + match ($accidental) {
            '#', '♯' => 1,
            'b', '♭' => -1,
            default => 0,
        } + 12) % 12;
    }
}
