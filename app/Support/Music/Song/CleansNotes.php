<?php

namespace App\Support\Music\Song;

use App\Support\Music\Patterns;

/**
 * SongContent: what is played and sung -- notes and their bends, recorded
 * takes, the lyrics -- cleaned; pitches read from what an agent writes and
 * named back; notes loosened as a player would play them.
 */
trait CleansNotes
{
    /**
     * How a note's pitch moves, if it does: its bend's points in order and
     * its vibrato (lib/song.ts).
     *
     * @param  array<mixed>  $note
     * @return array{bend?: list<array{0: float, 1: float}>, vib?: float, chance?: float, art?: string}
     */
    private static function moved(array $note): array
    {
        $kept = [];
        $points = [];

        foreach (array_slice(is_array($note['bend'] ?? null) ? $note['bend'] : [], 0, 32) as $point) {
            if (is_array($point) && is_numeric($point[0] ?? null) && is_numeric($point[1] ?? null)) {
                $points[] = [self::number($point[0], 0, 1024), self::number($point[1], -24, 24)];
            }
        }

        if ($points !== []) {
            usort($points, fn (array $a, array $b) => $a[0] <=> $b[0]);
            $kept['bend'] = $points;
        }

        if (is_numeric($note['chance'] ?? null) && $note['chance'] < 1) {
            $kept['chance'] = self::number($note['chance'], 0, 1);
        }

        if (in_array($note['art'] ?? null, ['staccato', 'legato', 'accent', 'ghost'], true)) {
            $kept['art'] = $note['art'];
        }

        if (is_numeric($note['vib'] ?? null) && $note['vib'] > 0) {
            $kept['vib'] = self::number($note['vib'], 0, 2);
        }

        return $kept;
    }

    /**
     * Notes in time order: pitch, start, length, loudness.
     *
     * @param  array<mixed>  $notes
     * @return list<array<string, mixed>>
     */
    private static function notes(array $notes, int $room): array
    {
        $kept = [];

        foreach ($notes as $note) {
            if (count($kept) >= $room) {
                break;
            }

            if (! is_array($note) || ! is_numeric($note['p'] ?? null) || ! is_numeric($note['t'] ?? null)) {
                continue;
            }

            $kept[] = [
                'p' => (int) self::number($note['p'], 0, 127),
                't' => self::number($note['t'], 0, 4096),
                'd' => self::number($note['d'] ?? 0.25, 0.01, 1024),
                'v' => self::number($note['v'] ?? 0.8, 0, 1),
                ...self::moved($note),
            ];
        }

        usort($kept, fn (array $a, array $b) => [$a['t'], $a['p']] <=> [$b['t'], $b['p']]);

        return $kept;
    }

    /**
     * Notes loosened as a player would play them: each a little early or
     * late (up to `$timing` of a thirty-second) and a little louder or
     * softer, as real drummers play: half of a note's lean carried over from
     * the note before, in ms, notes struck together leaning together, never
     * out of the bar it is in. As resources/js/features/music/lib/edits.ts,
     * which says what it was measured from.
     *
     * @param  list<array{p: int, t: float, d: float, v: float}>  $notes
     * @return list<array{p: int, t: float, d: float, v: float}>
     */
    public static function humanize(array $notes, float $timing, float $loudness, int $beats, int $bars, float|callable $tempo = 120, bool $drums = false): array
    {
        $bell = fn () => sqrt(-2 * log(1 - mt_rand(0, mt_getrandmax() - 1) / mt_getrandmax())) * cos(2 * M_PI * mt_rand() / mt_getrandmax());
        $round = fn (float $value) => round($value, 4);
        $flat = $drums ? Patterns::flatDrums($notes) : [];
        $bpmAt = fn (float $beat) => is_callable($tempo) ? (float) $tempo($beat) : $tempo;
        $struck = array_count_values(array_map(fn (array $note) => (string) $note['t'], $notes));
        $times = array_map('floatval', array_keys($struck));
        sort($times);
        $leans = [];
        $drift = 0.0;
        $lean = 0.0;
        $last = -INF;

        foreach ($times as $t) {
            // Close enough to be one gesture: a strum, a flam
            if (($t - $last) * 60000 / $bpmAt($t) >= self::TOGETHER_MS) {
                $drift = 0.9 * $drift + sqrt(1 - 0.81) * $bell();
                $lean = M_SQRT1_2 * $drift + M_SQRT1_2 * $bell();
            }

            $leans[(string) $t] = $lean;
            $last = $t;
        }

        return array_map(function (array $note) use ($bell, $round, $timing, $loudness, $beats, $bars, $bpmAt, $drums, $flat, $leans, $struck) {
            $start = floor($note['t'] / $beats) * $beats;
            $end = min($start + $beats, $bars * $beats) - 0.001;
            $looser = $drums ? (self::LOOSER[$note['p']] ?? 1) : 1;
            // A chord's notes a little apart, as fingers are
            $apart = ($struck[(string) $note['t']] ?? 0) > 1 ? 3 * $bell() : 0;
            $ms = $timing * (self::TIMING_MS * $looser * ($leans[(string) $note['t']] ?? 0) + $apart);
            $held = max(-40 * $timing, min(40 * $timing, $ms));
            $accent = in_array($note['p'], $flat, true) ? 1 + min(1, $loudness * 2) * (Patterns::accent($note['p'], $note['t'], $beats) - 1) : 1;

            return [
                ...$note,
                't' => $round(max($start, min($end, $note['t'] + ($held / 1000) * ($bpmAt($note['t']) / 60)))),
                'v' => $round(max(0.05, min(1, $note['v'] * $accent + $bell() * self::LOUDNESS * $loudness))),
            ];
        }, $notes);
    }

    /**
     * The words to sing, the song's own as its people write them: lines in
     * time order, each where it starts (beats) -- or not placed yet (null),
     * kept in the order written, after the placed ones.
     *
     * @param  array<mixed>  $lines
     * @return list<array{t: float|null, text: string}>
     */
    public static function lyrics(array $lines): array
    {
        // Each placed line with those waiting that were written after it
        $groups = [];

        foreach (array_slice(array_values(array_filter($lines, 'is_array')), 0, self::MOST_LYRICS) as $line) {
            $text = mb_substr(trim(preg_replace('/\s+/u', ' ', (string) ($line['text'] ?? '')) ?? ''), 0, 200);

            if ($text === '') {
                continue;
            }

            $part = mb_substr(trim((string) (is_scalar($line['part'] ?? null) ? $line['part'] : '')), 0, 60);
            $kept = [
                't' => is_numeric($line['t'] ?? null) ? self::number($line['t'], 0, 4096) : null,
                'text' => $text,
                ...($part !== '' ? ['part' => $part] : []),
            ];

            if ($kept['t'] === null && $groups !== []) {
                $groups[count($groups) - 1][] = $kept;
            } else {
                $groups[] = [$kept];
            }
        }

        usort($groups, fn (array $a, array $b) => ($a[0]['t'] ?? -1) <=> ($b[0]['t'] ?? -1));

        return array_merge(...($groups ?: [[]]));
    }

    /**
     * Recorded takes: the Drive file, where it starts in the song (beats),
     * how much of the file's start is left out and how long it plays
     * (seconds), and its loudness.
     *
     * @param  array<mixed>  $takes
     * @return list<array<string, mixed>>
     */
    private static function takes(array $takes): array
    {
        $kept = [];

        foreach (array_slice(array_values(array_filter($takes, 'is_array')), 0, self::MOST_TAKES) as $take) {
            $file = self::id($take['file'] ?? null);

            if ($file === null) {
                continue;
            }

            $kept[] = [
                'id' => self::id($take['id'] ?? null) ?? $file,
                'file' => $file,
                'at' => self::number($take['at'] ?? 0, 0, 4096),
                'offset' => self::number($take['offset'] ?? 0, 0, 36000),
                'length' => self::number($take['length'] ?? 1, 0.01, 36000),
                'gain' => self::number($take['gain'] ?? 0, -60, 12),
                ...(is_numeric($take['fadeIn'] ?? null) && $take['fadeIn'] > 0 ? ['fadeIn' => self::number($take['fadeIn'], 0, 30)] : []),
                ...(is_numeric($take['fadeOut'] ?? null) && $take['fadeOut'] > 0 ? ['fadeOut' => self::number($take['fadeOut'], 0, 30)] : []),
                ...(($take['mute'] ?? false) ? ['mute' => true] : []),
            ];
        }

        return $kept;
    }

    /**
     * A pitch from what an agent may write: a MIDI number, a note's name
     * ("C4" is 60, "F#3", "Bb2") or a drum's ("kick", "snare", "hi-hat").
     * Null when it is none of them.
     */
    public static function pitch(mixed $said): ?int
    {
        if (is_int($said) || (is_string($said) && ctype_digit($said))) {
            $p = (int) $said;

            return $p >= 0 && $p <= 127 ? $p : null;
        }

        if (! is_string($said)) {
            return null;
        }

        $name = mb_strtolower(trim($said));
        $name = ['hi-hat' => 'closed hi-hat', 'hihat' => 'closed hi-hat', 'hat' => 'closed hi-hat', 'open hat' => 'open hi-hat', 'bass drum' => 'kick', 'tom' => 'mid tom'][$name] ?? $name;

        if (isset(self::DRUMS[$name])) {
            return self::DRUMS[$name];
        }

        if (preg_match('/^([a-g])(#|♯|b|♭)?(-?\d)$/u', $name, $m) !== 1) {
            return null;
        }

        $p = (int) $m[3] * 12 + 12 + self::NOTES[$m[1]] + match ($m[2]) {
            '#', '♯' => 1,
            'b', '♭' => -1,
            default => 0,
        };

        return $p >= 0 && $p <= 127 ? $p : null;
    }

    /** "C4" for 60; a drum's name on a drum track. */
    public static function nameOf(int $p, bool $drums = false): string
    {
        if ($drums && ($drum = array_search($p, self::DRUMS, true)) !== false) {
            return $drum;
        }

        return ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'][$p % 12].(intdiv($p, 12) - 1);
    }
}
