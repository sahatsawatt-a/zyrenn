<?php

namespace App\Support\Music\Song;

/**
 * SongContent: how a song sounds, cleaned -- each track's mix, the song's
 * room, echo and tuning, its buses, its mastering and its sound check.
 */
trait CleansMix
{
    /**
     * How a track is mixed, only what it has: a song made before the mixer
     * stays as it was (resources/js/features/music/lib/mix.ts).
     *
     * @param  array<mixed>  $track
     * @return array{eq?: array{low: float, mid: float, high: float}, comp?: float, duck?: float, levels?: list<array{bar: int, db: float}>}
     */
    private static function mixOf(array $track, int $bars): array
    {
        $kept = [];

        if (is_array($track['eq'] ?? null)) {
            $eq = [];

            foreach (['low', 'mid', 'high'] as $band) {
                $eq[$band] = self::number($track['eq'][$band] ?? 0, -15, 15);
            }

            if (array_filter($eq) !== []) {
                $kept['eq'] = $eq;
            }
        }

        if (is_array($track['filter'] ?? null)) {
            $kept['filter'] = [
                'on' => (bool) ($track['filter']['on'] ?? false),
                'type' => ($track['filter']['type'] ?? null) === 'highpass' ? 'highpass' : 'lowpass',
                'freq' => self::number($track['filter']['freq'] ?? 2000, 20, 20000),
                'q' => self::number($track['filter']['q'] ?? 1, 0.1, 18),
            ];
        }

        $lanes = [];

        foreach (self::AUTO_LANES as $lane => [$least, $most]) {
            $points = [];

            foreach (array_slice(array_values(array_filter((array) ($track['auto'][$lane] ?? []), 'is_array')), 0, 200) as $point) {
                if (is_numeric($point['bar'] ?? null) && is_numeric($point['db'] ?? null)) {
                    $bar = (int) self::number($point['bar'], 1, $bars + 1);
                    $points[$bar] = ['bar' => $bar, 'db' => self::number($point['db'], $least, $most)];
                }
            }

            if ($points !== []) {
                ksort($points);
                $lanes[$lane] = array_values($points);
            }
        }

        if ($lanes !== []) {
            $kept['auto'] = $lanes;
        }

        if (is_array($track['groove'] ?? null)) {
            $groove = [];

            foreach (['swing' => [0.5, 0.8], 'timing' => [0, 60], 'velocity' => [0, 1], 'seed' => [0, 100000]] as $name => [$least, $most]) {
                if (is_numeric($track['groove'][$name] ?? null)) {
                    $groove[$name] = self::number($track['groove'][$name], $least, $most);
                }
            }

            if (in_array($track['groove']['grid'] ?? null, [8, 16], true)) {
                $groove['grid'] = $track['groove']['grid'];
            }

            if ($groove !== []) {
                $kept['groove'] = $groove;
            }
        }

        $pedal = [];

        foreach (array_slice(array_values(array_filter((array) ($track['pedal'] ?? []), 'is_array')), 0, 2000) as $held) {
            if (is_numeric($held[0] ?? null) && is_numeric($held[1] ?? null) && $held[1] > $held[0]) {
                $pedal[] = [self::number($held[0], 0, 100000), self::number($held[1], 0, 100000)];
            }
        }

        if ($pedal !== []) {
            $kept['pedal'] = $pedal;
        }

        if (is_array($track['synth'] ?? null)) {
            $kept['synth'] = ['wave' => in_array($track['synth']['wave'] ?? null, ['sine', 'triangle', 'sawtooth', 'square'], true) ? $track['synth']['wave'] : 'sawtooth'];

            foreach (self::SYNTH as $name => [$least, $most, $usual]) {
                $kept['synth'][$name] = self::number($track['synth'][$name] ?? $usual, $least, $most);
            }
        }

        if (is_array($track['sampler'] ?? null) && ($file = self::id($track['sampler']['file'] ?? null)) !== null) {
            $kept['sampler'] = [
                'file' => $file,
                'root' => (int) self::number($track['sampler']['root'] ?? 60, 0, 127),
                'attack' => self::number($track['sampler']['attack'] ?? 0.002, 0, 5),
                'release' => self::number($track['sampler']['release'] ?? 0.1, 0, 10),
            ];
        }

        if (is_array($track['chain'] ?? null) && ($chain = self::mastering(array_diff_key($track['chain'], ['target' => 1]))) !== []) {
            $kept['chain'] = $chain;
        }

        if (($output = self::id($track['output'] ?? null)) !== null) {
            $kept['output'] = $output;
        }

        $sends = [];

        foreach (array_slice(array_values(array_filter((array) ($track['sends'] ?? []), 'is_array')), 0, self::MOST_BUSES) as $send) {
            if (($bus = self::id($send['bus'] ?? null)) !== null) {
                $sends[] = ['bus' => $bus, 'level' => self::number($send['level'] ?? 0, 0, 1)];
            }
        }

        if ($sends !== []) {
            $kept['sends'] = $sends;
        }

        foreach (['comp', 'duck'] as $key) {
            if (is_numeric($track[$key] ?? null) && $track[$key] > 0) {
                $kept[$key] = self::number($track[$key], 0, 1);
            }
        }

        $levels = [];

        foreach (array_slice(array_values(array_filter((array) ($track['levels'] ?? []), 'is_array')), 0, 200) as $point) {
            if (is_numeric($point['bar'] ?? null) && is_numeric($point['db'] ?? null)) {
                $bar = (int) self::number($point['bar'], 1, $bars + 1);
                // One point a bar: the last given
                $levels[$bar] = ['bar' => $bar, 'db' => self::number($point['db'], -60, 12)];
            }
        }

        if ($levels !== []) {
            ksort($levels);
            $kept['levels'] = array_values($levels);
        }

        return $kept;
    }

    /**
     * The song's shared room and echo, its master level and its last sound
     * check, only what it has.
     *
     * @param  array<string, mixed>  $content
     * @return array{fx?: array<string, float>, master?: float, tuning?: array<string, mixed>, buses?: list<array<string, mixed>>, mastering?: array<string, mixed>, check?: array<string, mixed>}
     */
    private static function soundOf(array $content): array
    {
        $kept = [];
        $fx = [];

        foreach (['room' => [0.2, 10], 'echo' => [0.25, 4], 'repeats' => [0, 0.9]] as $key => [$least, $most]) {
            if (is_numeric($content['fx'][$key] ?? null)) {
                $fx[$key] = self::number($content['fx'][$key], $least, $most);
            }
        }

        if ($fx !== []) {
            $kept['fx'] = $fx;
        }

        if (is_numeric($content['master'] ?? null) && (float) $content['master'] !== 0.0) {
            $kept['master'] = self::number($content['master'], -24, 12);
        }

        if (is_array($content['tuning'] ?? null) && ($tuning = self::tuning($content['tuning'])) !== []) {
            $kept['tuning'] = $tuning;
        }

        if (($buses = self::buses($content['buses'] ?? null)) !== []) {
            $kept['buses'] = $buses;
        }

        if (is_array($content['mastering'] ?? null) && ($mastering = self::mastering($content['mastering'])) !== []) {
            $kept['mastering'] = $mastering;
        }

        if (is_array($content['check'] ?? null) && is_string($content['check']['at'] ?? null)) {
            $kept['check'] = self::check($content['check']);
        }

        return $kept;
    }

    /**
     * How a song's keys are tuned (lib/perform.ts).
     *
     * @param  array<mixed>  $given
     * @return array<string, mixed>
     */
    private static function tuning(array $given): array
    {
        $kept = [];

        if (is_numeric($given['a4'] ?? null)) {
            $kept['a4'] = self::number($given['a4'], 300, 500);
        }

        $cents = array_values(array_filter(array_slice((array) ($given['cents'] ?? []), 0, 128), 'is_numeric'));

        if ($cents !== []) {
            $kept['cents'] = array_map(fn ($one) => self::number($one, -4800, 4800), $cents);
            $kept['root'] = (int) self::number($given['root'] ?? 60, 0, 127);
            $kept['name'] = mb_substr(is_string($given['name'] ?? null) ? $given['name'] : 'A tuning', 0, 80);

            if ($given['white'] ?? false) {
                $kept['white'] = true;
            }
        }

        return $kept;
    }

    /**
     * Channels that tracks go to and send to.
     *
     * @return list<array<string, mixed>>
     */
    private static function buses(mixed $given): array
    {
        $kept = [];
        $ids = [];

        foreach (array_slice(array_values(array_filter((array) $given, 'is_array')), 0, self::MOST_BUSES) as $at => $bus) {
            $id = self::id($bus['id'] ?? null) ?? 'b'.($at + 1);

            if (isset($ids[$id])) {
                continue;
            }

            $ids[$id] = true;
            $chain = is_array($bus['chain'] ?? null) ? self::mastering(array_diff_key($bus['chain'], ['target' => 1])) : [];
            $kept[] = [
                'id' => $id,
                'name' => mb_substr(trim((string) ($bus['name'] ?? '')), 0, 60) ?: 'Bus '.($at + 1),
                'volume' => self::number($bus['volume'] ?? 0, -60, 6),
                'pan' => self::number($bus['pan'] ?? 0, -1, 1),
                ...(($bus['mute'] ?? false) ? ['mute' => true] : []),
                ...($chain !== [] ? ['chain' => $chain] : []),
            ];
        }

        return $kept;
    }

    /**
     * What the whole song goes through at the end (lib/masterChain.ts): each
     * part its numbers within what they may be, kept while switched off too.
     *
     * @param  array<mixed>  $given
     * @return array<string, mixed>
     */
    public static function mastering(array $given): array
    {
        $kept = [];

        foreach (self::MASTERING as $part => $settings) {
            if (! is_array($given[$part] ?? null)) {
                continue;
            }

            $kept[$part] = ['on' => (bool) ($given[$part]['on'] ?? false)];

            if ($part === 'comp' && ($key = self::id($given[$part]['key'] ?? null)) !== null) {
                $kept[$part]['key'] = $key;
            }

            foreach ($settings as $name => [$least, $most, $usual]) {
                $kept[$part][$name] = self::number($given[$part][$name] ?? $usual, $least, $most);
            }
        }

        if (is_string($given['target'] ?? null) && in_array($given['target'], self::LOUDNESS_TARGETS, true)) {
            $kept['target'] = $given['target'];
        }

        return $kept;
    }

    /**
     * A sound check as the page measured it (lib/soundcheck.ts): numbers and
     * short notes, kept small however much is sent.
     *
     * @param  array<mixed>  $check
     * @return array<string, mixed>
     */
    private static function check(array $check): array
    {
        $text = fn (mixed $value, int $most) => mb_substr(is_scalar($value) ? (string) $value : '', 0, $most);

        return [
            'at' => $text($check['at'] ?? '', 40),
            'of' => $text($check['of'] ?? '', 40),
            'peak' => self::number($check['peak'] ?? 0, 0, 10),
            'rms' => self::number($check['rms'] ?? -120, -120, 20),
            'lufs' => is_numeric($check['lufs'] ?? null) ? self::number($check['lufs'], -120, 20) : null,
            'range' => self::number($check['range'] ?? 0, 0, 100),
            'truePeak' => is_numeric($check['truePeak'] ?? null) ? self::number($check['truePeak'], -120, 20) : null,
            'tracks' => array_map(fn (array $one) => [
                'id' => $text($one['id'] ?? '', 40),
                'name' => $text($one['name'] ?? '', 60),
                'peak' => self::number($one['peak'] ?? 0, 0, 10),
                'rms' => self::number($one['rms'] ?? -120, -120, 20),
            ], array_slice(array_values(array_filter((array) ($check['tracks'] ?? []), 'is_array')), 0, self::MOST_TRACKS)),
            'sections' => array_map(fn (array $one) => [
                'bar' => (int) self::number($one['bar'] ?? 1, 1, 256),
                'name' => $text($one['name'] ?? '', 40),
                'rms' => self::number($one['rms'] ?? -120, -120, 20),
            ], array_slice(array_values(array_filter((array) ($check['sections'] ?? []), 'is_array')), 0, 100)),
            'notes' => array_map(fn (array $one) => array_filter([
                'level' => ($one['level'] ?? null) === 'problem' ? 'problem' : 'hint',
                'text' => $text($one['text'] ?? '', 300),
                'track' => $text($one['track'] ?? '', 40),
            ], fn (string $value) => $value !== ''), array_slice(array_values(array_filter((array) ($check['notes'] ?? []), 'is_array')), 0, 60)),
        ];
    }
}
