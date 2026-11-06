<?php

namespace App\Support\Music;

/**
 * What a song holds, cleaned and kept within bounds before it is saved: its
 * tempo, beats to a bar, bars, and tracks -- drums and instruments with their
 * notes, audio with its takes. Times are in beats (quarter notes); a drum hit
 * is a note on its General MIDI pitch, so the step grid is a view of the same
 * notes. The instruments are built in the browser
 * (resources/js/features/music/engine/instruments.ts) by the same names.
 */
final class SongContent
{
    /** At full, how far a note is from its place, in ms. */
    private const TIMING_MS = 15;

    /** At full, how far from its strength, of 1. */
    private const LOUDNESS = 0.12;

    /** Notes closer than this, in ms, are one gesture and lean together. */
    private const TOGETHER_MS = 40;

    /** How much more loosely a drum is played than a cymbal, by General MIDI drum. */
    private const LOOSER = [36 => 1.2, 38 => 1.4];

    public const KINDS = ['drums', 'notes', 'audio', 'noise'];

    /** What a track can have drawn over the song, each [least, most]. */
    public const AUTO_LANES = ['pan' => [-1, 1], 'reverb' => [0, 1], 'delay' => [0, 1], 'filter' => [20, 20000]];

    /** The "synth" instrument's settings, each [least, most, usual]. */
    public const SYNTH = [
        'voices' => [1, 8, 1], 'spread' => [0, 100, 20],
        'attack' => [0.001, 5, 0.01], 'decay' => [0.001, 5, 0.2], 'sustain' => [0, 1, 0.6], 'release' => [0.001, 10, 0.4],
        'cutoff' => [20, 20000, 2000], 'resonance' => [0.1, 18, 1], 'sweep' => [0, 8, 1],
        'wobbleRate' => [0.1, 20, 5], 'wobble' => [0, 2, 0],
    ];

    /** The most buses a song may have. */
    public const MOST_BUSES = 16;

    /** The master chain's settings, each [least, most, usual] (lib/masterChain.ts). */
    public const MASTERING = [
        'eq' => [
            'low' => [-12, 12, 0], 'lowFreq' => [20, 500, 100],
            'mid' => [-12, 12, 0], 'midFreq' => [200, 8000, 1000], 'midQ' => [0.3, 5, 1],
            'high' => [-12, 12, 0], 'highFreq' => [2000, 16000, 8000],
        ],
        'comp' => [
            'threshold' => [-60, 0, -18], 'ratio' => [1, 20, 2], 'knee' => [0, 12, 6],
            'attack' => [0.1, 100, 30], 'release' => [10, 1000, 200], 'makeup' => [0, 24, 0],
        ],
        'limit' => ['gain' => [0, 24, 0], 'ceiling' => [-6, 0, -1.5]],
    ];

    /** Where a song's loudness may be aimed (lib/loudness.ts). */
    public const LOUDNESS_TARGETS = ['spotify', 'youtube', 'apple', 'broadcast'];

    /** What each kind of track may play. */
    public const INSTRUMENTS = [
        'drums' => ['kit', 'electro'],
        'notes' => ['synth', 'sampler', 'piano', 'strings', 'cello', 'contrabass', 'violin', 'guitar', 'eguitar', 'jazzguitar', 'overdrive', 'rockguitar', 'harp', 'horn', 'trumpet', 'flute', 'ebass', 'choir', 'timpani', 'keys', 'bass', 'lead', 'pad', 'pluck', 'bell', 'fm-piano'],
        'audio' => ['audio'],
        // Held under the whole song, with no notes
        'noise' => ['rain', 'white', 'pink', 'brown'],
    ];

    /** The keys a song may be in; its chord strip plays their chords. */
    public const KEYS = ['C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B'];

    public const MOST_TRACKS = 24;

    public const MOST_NOTES = 20000;

    public const MOST_TAKES = 200;

    public const MOST_LYRICS = 2000;

    /**
     * A new song: a drum kit and a piano, four bars at 100.
     *
     * @return array{tempo: float, beats: int, bars: int, metronome: bool, key: string, scale: string, lyrics: list<array{t: float|null, text: string}>, tempos: list<array{bar: int, bpm: float, ramp: bool}>, swing: float, sections: list<array{bar: int, name: string}>, fx?: array<string, float>, master?: float, tuning?: array<string, mixed>, buses?: list<array<string, mixed>>, mastering?: array<string, mixed>, check?: array<string, mixed>, tracks: list<array<string, mixed>>}
     */
    public static function starter(): array
    {
        return self::clean([
            'tempo' => 100,
            'beats' => 4,
            'bars' => 4,
            'tracks' => [
                ['id' => 'drums', 'name' => 'Drums', 'kind' => 'drums', 'instrument' => 'kit', 'notes' => []],
                ['id' => 'piano', 'name' => 'Piano', 'kind' => 'notes', 'instrument' => 'piano', 'notes' => []],
            ],
        ]);
    }

    /**
     * `$content` with only what a song has, each value in its range.
     *
     * @param  array<string, mixed>  $content
     * @return array{tempo: float, beats: int, bars: int, metronome: bool, key: string, scale: string, lyrics: list<array{t: float|null, text: string}>, tempos: list<array{bar: int, bpm: float, ramp: bool}>, swing: float, sections: list<array{bar: int, name: string}>, fx?: array<string, float>, master?: float, tuning?: array<string, mixed>, buses?: list<array<string, mixed>>, mastering?: array<string, mixed>, check?: array<string, mixed>, tracks: list<array<string, mixed>>}
     */
    public static function clean(array $content): array
    {
        $tracks = [];
        $notes = 0;
        $ids = [];

        foreach (array_slice(array_values(array_filter((array) ($content['tracks'] ?? []), 'is_array')), 0, self::MOST_TRACKS) as $at => $track) {
            $kind = in_array($track['kind'] ?? null, self::KINDS, true) ? $track['kind'] : 'notes';
            $id = self::id($track['id'] ?? null) ?? 't'.($at + 1);

            // Two tracks with one id would be edited as one
            while (isset($ids[$id])) {
                $id .= 'x';
            }

            $ids[$id] = true;
            $instrument = in_array($track['instrument'] ?? null, self::INSTRUMENTS[$kind], true) ? $track['instrument'] : self::INSTRUMENTS[$kind][0];

            $clean = [
                'id' => $id,
                'name' => mb_substr(trim((string) ($track['name'] ?? '')), 0, 60) ?: ucfirst($instrument),
                'kind' => $kind,
                'instrument' => $instrument,
                'volume' => self::number($track['volume'] ?? 0, -60, 6),
                'pan' => self::number($track['pan'] ?? 0, -1, 1),
                // How much of it goes to the shared reverb and delay, 0 to 1
                'reverb' => self::number($track['reverb'] ?? 0, 0, 1),
                'delay' => self::number($track['delay'] ?? 0, 0, 1),
                'mute' => (bool) ($track['mute'] ?? false),
                'solo' => (bool) ($track['solo'] ?? false),
                ...self::mixOf($track, (int) self::number($content['bars'] ?? 4, 1, 256)),
            ];

            if ($kind === 'audio') {
                $clean['takes'] = self::takes((array) ($track['takes'] ?? []));
            } elseif ($kind === 'noise') {
                $clean['notes'] = [];
            } else {
                $clean['notes'] = self::notes((array) ($track['notes'] ?? []), self::MOST_NOTES - $notes);
                $notes += count($clean['notes']);
            }

            $tracks[] = $clean;
        }

        return [
            'tempo' => self::number($content['tempo'] ?? 100, 30, 300),
            'beats' => (int) self::number($content['beats'] ?? 4, 2, 7),
            'bars' => (int) self::number($content['bars'] ?? 4, 1, 256),
            'metronome' => (bool) ($content['metronome'] ?? true),
            'key' => in_array($content['key'] ?? null, self::KEYS, true) ? $content['key'] : 'C',
            'scale' => ($content['scale'] ?? null) === 'minor' ? 'minor' : 'major',
            'lyrics' => self::lyrics((array) ($content['lyrics'] ?? [])),
            'tempos' => self::tempos((array) ($content['tempos'] ?? []), (int) self::number($content['bars'] ?? 4, 1, 256)),
            'swing' => self::number($content['swing'] ?? 0, 0, 1),
            'sections' => self::sections((array) ($content['sections'] ?? []), (int) self::number($content['bars'] ?? 4, 1, 256)),
            ...self::soundOf($content),
            'tracks' => $tracks,
        ];
    }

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

    /** The drums of a kit by name, as the step grid names them, on their General MIDI pitches. */
    public const DRUMS = [
        'kick' => 36, 'snare' => 38, 'clap' => 39, 'closed hi-hat' => 42, 'open hi-hat' => 46,
        'low tom' => 45, 'mid tom' => 48, 'high tom' => 50, 'crash' => 49, 'ride' => 51,
    ];

    private const NOTES = ['c' => 0, 'd' => 2, 'e' => 4, 'f' => 5, 'g' => 7, 'a' => 9, 'b' => 11];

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

    private static function id(mixed $id): ?string
    {
        return is_string($id) && preg_match('/^[A-Za-z0-9_-]{1,40}$/', $id) === 1 ? $id : null;
    }

    private static function number(mixed $value, float $least, float $most): float
    {
        $number = is_numeric($value) ? (float) $value : $least;

        return round(max($least, min($most, $number)), 4);
    }
}
