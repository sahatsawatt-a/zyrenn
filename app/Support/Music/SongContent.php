<?php

namespace App\Support\Music;

use App\Support\Music\Song\CleansMix;
use App\Support\Music\Song\CleansNotes;
use App\Support\Music\Song\KeepsTime;

/**
 * What a song holds, cleaned and kept within bounds before it is saved: its
 * tempo, beats to a bar, bars, and tracks -- drums and instruments with their
 * notes, audio with its takes. Times are in beats (quarter notes); a drum hit
 * is a note on its General MIDI pitch, so the step grid is a view of the same
 * notes. The instruments are built in the browser
 * (resources/js/features/music/engine/instruments.ts) by the same names.
 *
 * Here are its bounds and the whole song cleaned; each part is in Song/:
 * how it sounds (CleansMix), what is played and sung (CleansNotes), and
 * its time -- tempos, sections, bars copied (KeepsTime).
 */
final class SongContent
{
    use CleansMix;
    use CleansNotes;
    use KeepsTime;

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

    /** The drums of a kit by name, as the step grid names them, on their General MIDI pitches. */
    public const DRUMS = [
        'kick' => 36, 'snare' => 38, 'clap' => 39, 'closed hi-hat' => 42, 'open hi-hat' => 46,
        'low tom' => 45, 'mid tom' => 48, 'high tom' => 50, 'crash' => 49, 'ride' => 51,
    ];

    private const NOTES = ['c' => 0, 'd' => 2, 'e' => 4, 'f' => 5, 'g' => 7, 'a' => 9, 'b' => 11];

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
