<?php

namespace App\Support\Music\Song;

/**
 * SongContent: a song in time -- its tempo changes and the tempo at a beat,
 * how long it plays, its sections, and bars copied elsewhere in it.
 */
trait KeepsTime
{
    /**
     * Its tempo changing from a bar: at once, or gliding there beat by beat
     * from the change before (resources/js/features/music/lib/tempo.ts).
     *
     * @param  array<mixed>  $tempos
     * @return list<array{bar: int, bpm: float, ramp: bool}>
     */
    public static function tempos(array $tempos, int $bars): array
    {
        $kept = [];

        foreach (array_slice(array_values(array_filter($tempos, 'is_array')), 0, 200) as $tempo) {
            if (is_numeric($tempo['bar'] ?? null) && is_numeric($tempo['bpm'] ?? null)) {
                $bar = (int) self::number($tempo['bar'], 2, max(2, $bars));
                // One change a bar: the last given
                $kept[$bar] = ['bar' => $bar, 'bpm' => self::number($tempo['bpm'], 30, 300), 'ramp' => (bool) ($tempo['ramp'] ?? false)];
            }
        }

        ksort($kept);

        return array_values($kept);
    }

    /**
     * The tempo at a beat, stepped a beat at a time as the player steps it.
     * As resources/js/features/music/lib/tempo.ts tempoAt.
     *
     * @param  array<string, mixed>  $content
     */
    public static function tempoAt(array $content, float $beat): float
    {
        $beats = (int) ($content['beats'] ?? 4);
        $whole = floor($beat);
        $points = [['beat' => 0, 'bpm' => (float) ($content['tempo'] ?? 100), 'ramp' => false]];

        foreach ($content['tempos'] ?? [] as $tempo) {
            $points[] = ['beat' => ($tempo['bar'] - 1) * $beats, 'bpm' => (float) $tempo['bpm'], 'ramp' => (bool) ($tempo['ramp'] ?? false)];
        }

        for ($i = count($points) - 1; $i >= 0; $i--) {
            if ($whole >= $points[$i]['beat']) {
                return $points[$i]['bpm'];
            }

            // Gliding towards this change from the one before it
            if ($points[$i]['ramp'] && $whole >= $points[$i - 1]['beat']) {
                $from = $points[$i - 1];
                $share = ($whole - $from['beat']) / ($points[$i]['beat'] - $from['beat']);

                return $from['bpm'] + ($points[$i]['bpm'] - $from['bpm']) * $share;
            }
        }

        return $points[0]['bpm'];
    }

    /**
     * How long the song plays, in seconds, its tempo stepped a beat at a
     * time as the player steps it.
     *
     * @param  array<string, mixed>  $content
     */
    public static function seconds(array $content): float
    {
        $beats = (int) ($content['beats'] ?? 4);
        $total = (int) ($content['bars'] ?? 4) * $beats;
        $points = [['beat' => 0, 'bpm' => (float) ($content['tempo'] ?? 100), 'ramp' => false]];

        foreach ($content['tempos'] ?? [] as $tempo) {
            $points[] = ['beat' => ($tempo['bar'] - 1) * $beats, 'bpm' => (float) $tempo['bpm'], 'ramp' => (bool) $tempo['ramp']];
        }

        $seconds = 0.0;

        for ($beat = 0; $beat < $total; $beat++) {
            $bpm = $points[0]['bpm'];

            foreach ($points as $i => $point) {
                if ($beat >= $point['beat']) {
                    $bpm = $point['bpm'];
                } elseif ($point['ramp'] && $beat >= $points[$i - 1]['beat']) {
                    $from = $points[$i - 1];
                    $bpm = $from['bpm'] + ($point['bpm'] - $from['bpm']) * ($beat - $from['beat']) / ($point['beat'] - $from['beat']);

                    break;
                } else {
                    break;
                }
            }

            $seconds += 60 / $bpm;
        }

        return $seconds;
    }

    /**
     * Its sections -- "Intro", "Verse", "Chorus" -- each from a bar, in bar
     * order.
     *
     * @param  array<mixed>  $sections
     * @return list<array{bar: int, name: string}>
     */
    public static function sections(array $sections, int $bars): array
    {
        $kept = [];

        foreach (array_slice(array_values(array_filter($sections, 'is_array')), 0, 100) as $section) {
            $name = mb_substr(trim((string) ($section['name'] ?? '')), 0, 40);

            if ($name !== '' && is_numeric($section['bar'] ?? null)) {
                $kept[] = ['bar' => (int) self::number($section['bar'], 1, $bars), 'name' => $name];
            }
        }

        usort($kept, fn (array $a, array $b) => $a['bar'] <=> $b['bar']);

        return $kept;
    }

    /**
     * Bars `$from` to `$to` (from 1, both in) copied to bar `$target`,
     * `$times` over, on `$tracks` (ids; all when null): what was in the bars
     * copied onto is replaced, and the song made long enough. As the page
     * does it (resources/js/features/music/lib/edits.ts).
     *
     * @param  array<string, mixed>  $content
     * @param  list<string>|null  $tracks
     * @return array<string, mixed>
     */
    public static function copy(array $content, int $from, int $to, int $target, int $times = 1, ?array $tracks = null): array
    {
        $beats = (int) ($content['beats'] ?? 4);
        $start = ($from - 1) * $beats;
        $end = $to * $beats;
        $length = ($to - $from + 1) * $beats;

        foreach ($content['tracks'] as &$track) {
            if ($tracks !== null && ! in_array($track['id'] ?? null, $tracks, true)) {
                continue;
            }

            for ($n = 0; $n < $times; $n++) {
                $shift = ($target - $from) * $beats + $n * $length;

                foreach (['notes' => 't', 'takes' => 'at'] as $list => $when) {
                    if (! isset($track[$list])) {
                        continue;
                    }

                    $copied = [];

                    foreach ($track[$list] as $i => $one) {
                        if ($one[$when] >= $start && $one[$when] < $end) {
                            $copy = [...$one, $when => round($one[$when] + $shift, 3)];

                            if ($list === 'takes') {
                                $copy['id'] = mb_substr($one['id'].'c'.$n.$i, 0, 40);
                            }

                            $copied[] = $copy;
                        }
                    }

                    $track[$list] = [
                        ...array_values(array_filter($track[$list], fn (array $one) => $one[$when] < $start + $shift || $one[$when] >= $end + $shift)),
                        ...$copied,
                    ];
                }
            }
        }

        unset($track);
        $content['bars'] = max((int) $content['bars'], $target + ($to - $from + 1) * $times - 1);

        return $content;
    }
}
