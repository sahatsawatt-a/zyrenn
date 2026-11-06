<?php

namespace App\Mcp\Tools;

use App\Models\Music\Song;
use App\Models\Music\SongFolder;
use App\Models\Music\SongPattern;
use App\Models\Owner;
use App\Support\Music\Chords;
use App\Support\Music\Patterns;
use App\Support\Music\SongContent;
use App\Support\Music\Strums;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\HasMany;

/**
 * Base for the song tools. Finding, listing and folders are FiledTool's;
 * songs add their tracks, read a track at a time, and notes as an agent
 * writes them -- a pitch by its name ("C4", "F#3") or a drum's ("kick"),
 * a place by beats from the start or by bar and beat -- read into the shape
 * SongContent keeps.
 *
 * @extends FiledTool<SongFolder, Song>
 */
abstract class SongTool extends FiledTool
{
    protected function noun(): string
    {
        return 'song';
    }

    /**
     * @return HasMany<SongFolder, covariant Model&Owner>
     */
    protected function folders(Owner $owner): HasMany
    {
        return $owner->songFolders();
    }

    /**
     * @return HasMany<Song, covariant Model&Owner>
     */
    protected function things(Owner $owner): HasMany
    {
        return $owner->songs();
    }

    protected function searchIn(): array
    {
        return ['title' => 'title'];
    }

    /**
     * @param  Song  $thing
     */
    protected function details(Model $thing): array
    {
        return ['summary' => $thing->summary()];
    }

    /**
     * The song as an agent reads it: its tempo, bars and tracks, each with
     * how many notes or takes it has; with `$track`, that track's notes
     * (between bars `$from` and `$to`, counted from 1) or takes in full.
     *
     * @return array<string, mixed>
     */
    protected function outline(Song $song, ?string $track = null, ?int $from = null, ?int $to = null, bool $words = false): array
    {
        $content = $song->content;
        $beats = (int) $content['beats'];

        $answer = [
            'tempo' => $content['tempo'],
            'beats' => $beats,
            'bars' => $content['bars'],
            'metronome' => $content['metronome'],
            'key' => $content['key'] ?? 'C',
            'scale' => $content['scale'] ?? 'major',
            'sections' => $content['sections'] ?? [],
            'tempos' => $content['tempos'] ?? [],
            'swing' => $content['swing'] ?? 0,
            'fx' => $content['fx'] ?? [],
            'master' => $content['master'] ?? 0,
            'mastering' => $content['mastering'] ?? null,
            'buses' => $content['buses'] ?? [],
            'tuning' => $content['tuning'] ?? null,
            // What the last sound check in the app measured: read it before mixing
            'check' => $content['check'] ?? null,
            // Its words take many lines, and few changes need them: asked for by "lyrics"
            'lyrics_lines' => count($content['lyrics'] ?? []),
            'tracks' => array_map(fn (array $one) => [
                ...array_intersect_key($one, array_flip(['id', 'name', 'kind', 'instrument', 'volume', 'pan', 'reverb', 'delay', 'eq', 'comp', 'duck', 'levels', 'mute', 'solo', 'chain', 'output', 'sends', 'filter', 'auto', 'groove', 'pedal', 'synth', 'sampler'])),
                ...($one['kind'] === 'audio' ? ['takes' => count($one['takes'] ?? [])] : ['notes' => count($one['notes'] ?? [])]),
            ], $content['tracks']),
        ];

        if ($words) {
            $answer['lyrics'] = array_map(fn (array $line) => [
                ...$line,
                'at' => $line['t'] === null ? null : (intdiv((int) floor($line['t']), $beats) + 1).'.'.round(fmod($line['t'], $beats) + 1, 3),
            ], $content['lyrics'] ?? []);
        }

        if ($track === null) {
            return $answer;
        }

        $found = collect($content['tracks'])->firstWhere('id', $track);

        if ($found === null) {
            return $answer;
        }

        if ($found['kind'] === 'audio') {
            return [...$answer, 'track' => ['id' => $track, 'takes' => $found['takes'] ?? []]];
        }

        $start = $from !== null ? ($from - 1) * $beats : null;
        $end = $to !== null ? $to * $beats : null;

        return [...$answer, 'track' => [
            'id' => $track,
            'notes' => array_values(array_map(fn (array $note) => [
                'p' => $note['p'],
                'name' => SongContent::nameOf($note['p'], $found['kind'] === 'drums'),
                't' => $note['t'],
                'at' => (intdiv((int) floor($note['t']), $beats) + 1).'.'.round(fmod($note['t'], $beats) + 1, 3),
                'd' => $note['d'],
                'v' => $note['v'],
                ...array_intersect_key($note, array_flip(['bend', 'vib', 'chance', 'art'])),
            ], array_filter($found['notes'] ?? [], fn (array $note) => ($start === null || $note['t'] >= $start) && ($end === null || $note['t'] < $end)))),
        ]];
    }

    /**
     * Notes as an agent writes them, in the shape a song keeps them; a
     * message naming the first that can't be read.
     *
     * @param  array<mixed>  $notes
     * @return list<array<string, mixed>>|string
     */
    protected function notesFrom(array $notes, string $kind, int $beats): array|string
    {
        $kept = [];

        foreach (array_values($notes) as $at => $note) {
            if (! is_array($note)) {
                return 'note '.($at + 1).' is not an object.';
            }

            $p = SongContent::pitch($note['p'] ?? $note['note'] ?? $note['drum'] ?? null);

            if ($p === null) {
                return 'note '.($at + 1).' has no pitch it can be played at: give "p" as a MIDI number, a note ("C4", "F#3") or a drum ("kick").';
            }

            if (isset($note['bar'])) {
                $t = ((int) $note['bar'] - 1) * $beats + ((float) ($note['beat'] ?? 1) - 1);
            } elseif (is_numeric($note['t'] ?? null)) {
                $t = (float) $note['t'];
            } else {
                return 'note '.($at + 1).' has no place: give "t" (beats from the start, 0 the first) or "bar" and "beat" (both from 1).';
            }

            $kept[] = [
                'p' => $p,
                't' => max(0, $t),
                'd' => is_numeric($note['d'] ?? null) ? (float) $note['d'] : ($kind === 'drums' ? 0.25 : 1),
                'v' => is_numeric($note['v'] ?? null) ? (float) $note['v'] : 0.8,
                ...array_intersect_key($note, array_flip(['bend', 'vib', 'chance', 'art'])),
            ];
        }

        return $kept;
    }

    /**
     * Lines of words to sing as an agent writes them: "text", placed by "t"
     * (beats) or "bar" and "beat" (from 1), or a bare string not placed yet.
     *
     * @param  array<mixed>  $lines
     * @return list<array{t: float|null, text: string}>
     */
    protected function linesFrom(array $lines, int $beats): array
    {
        return array_map(function (mixed $line) use ($beats) {
            if (! is_array($line)) {
                return ['t' => null, 'text' => (string) (is_scalar($line) ? $line : '')];
            }

            $t = isset($line['bar'])
                ? ((int) $line['bar'] - 1) * $beats + ((float) ($line['beat'] ?? 1) - 1)
                : (is_numeric($line['t'] ?? null) ? (float) $line['t'] : null);

            return ['t' => $t, 'text' => (string) ($line['text'] ?? ''), 'part' => $line['part'] ?? null];
        }, array_values($lines));
    }

    /**
     * A drum pattern or chords by name written into a track's bars, in place
     * of what was there; what was wrong with them, or null.
     *
     * @param  array<string, mixed>  $track
     * @param  array<string, mixed>  $change  "pattern" and/or "chords", "style", "from_bar", "to_bar", "bass"
     */
    protected function writeInto(array &$track, array $change, int $beats, int $bars, ?Owner $owner = null, float $tempo = 100): ?string
    {
        if ($track['kind'] === 'noise' && (isset($change['pattern']) || isset($change['chords']))) {
            return 'a noise track plays by itself, with no notes.';
        }

        if (isset($change['pattern'])) {
            if ($track['kind'] !== 'drums') {
                return 'a pattern goes on a drum track.';
            }

            $pattern = is_array($change['pattern']) ? $change['pattern'] : ['name' => $change['pattern']];
            $from = max(1, (int) ($pattern['from_bar'] ?? 1));
            $to = min($bars, (int) ($pattern['to_bar'] ?? $bars));
            $notes = Patterns::notes((string) ($pattern['name'] ?? ''), $beats, $from, $to, (bool) ($pattern['fill'] ?? false));

            if ($notes === null) {
                return 'no pattern "'.($pattern['name'] ?? '').'". There are: '.implode(', ', Patterns::names()).'.';
            }

            $track['notes'] = $this->replaced($track['notes'] ?? [], ($from - 1) * $beats, $to * $beats, $notes);
        }

        if (isset($change['chords'])) {
            if ($track['kind'] === 'audio') {
                return 'chords go on a drum or instrument track, not an audio one.';
            }

            $style = (string) ($change['style'] ?? 'sustain');

            if (! in_array($style, Chords::STYLES, true)) {
                return "no style \"{$style}\": ".implode(', ', Chords::STYLES).'.';
            }

            $chords = [];
            // A way to play them all, and any a chord has of its own
            $played = $this->playedAs($change, $owner);
            $own = [];

            if (is_string($played)) {
                return $played;
            }

            if (is_string($change['chords'])) {
                $bar = max(1, (int) ($change['from_bar'] ?? 1));

                foreach (preg_split('/[\s|,]+/', trim($change['chords'])) ?: [] as $at => $name) {
                    if ($name !== '-' && $name !== '.' && $name !== '') {
                        $chords[] = [$bar + $at, $name];
                    }
                }
            } else {
                foreach ((array) $change['chords'] as $one) {
                    $bar = max(1, (int) ($one['bar'] ?? 1));
                    $chords[] = [$bar, (string) ($one['chord'] ?? '')];
                    $mine = is_array($one) ? $this->playedAs([...$change, ...$one, 'strum' => $one['strum'] ?? null, 'pick' => $one['pick'] ?? null, 'bass_pattern' => $one['bass_pattern'] ?? null, 'comp' => $one['comp'] ?? null], $owner) : null;

                    if (is_string($mine)) {
                        return $mine;
                    }

                    if ($mine !== null) {
                        $own[$bar] = $mine;
                    }
                }
            }

            foreach ($chords as [, $name]) {
                if (Chords::read($name) === null) {
                    return "\"{$name}\" is no chord this reads (C, Dm, Bb7, F#m7b5, G/B, Csus4, Eadd9, ...).";
                }
            }

            if ($chords === []) {
                return 'no chords given.';
            }

            $first = min(array_column($chords, 0));
            $to = min($bars, (int) ($change['to_bar'] ?? $bars));

            if ($played !== null || $own !== []) {
                // Played as a guitar or a bass would, in patterns
                $notes = Strums::notes(
                    array_map(fn (array $one) => ['bar' => $one[0], 'name' => $one[1], 'pattern' => $own[$one[0]] ?? null], $chords),
                    $played ?? Strums::pattern('strum', 'Ballad', ['intensity' => $change['intensity'] ?? null]),
                    $beats,
                    $to,
                    $tempo,
                    max(0, min(7, (int) ($change['capo'] ?? 0))),
                );
            } else {
                $notes = Chords::notes($chords, $style, $beats, $to, (bool) ($change['bass'] ?? false));
            }
            $track['notes'] = $this->replaced($track['notes'] ?? [], ($first - 1) * $beats, $to * $beats, $notes);
        }

        return null;
    }

    /**
     * The way a change asks chords to be played -- "strum", "pick" or
     * "bass_pattern": a preset, one of the space's own patterns by name, or
     * the pattern's text -- with its options; null when it asks for none,
     * what is wrong when it can't be played.
     *
     * @param  array<string, mixed>  $change
     * @return array<string, mixed>|string|null
     */
    private function playedAs(array $change, ?Owner $owner): array|string|null
    {
        foreach (['strum' => 'strum', 'pick' => 'pick', 'bass_pattern' => 'bass', 'comp' => 'comp'] as $key => $kind) {
            if (! is_string($change[$key] ?? null) || trim($change[$key]) === '') {
                continue;
            }

            $said = trim($change[$key]);
            $options = array_intersect_key($change, array_flip(['speed', 'strings', 'ring', 'intensity']));
            $saved = $owner ? SongPattern::query()->of($owner)->where('kind', $kind)->whereRaw('lower(name) = ?', [mb_strtolower($said)])->first() : null;
            $pattern = $saved
                ? ['kind' => $kind, 'text' => $saved->text, ...$saved->options, ...array_filter($options, fn ($value) => $value !== null)]
                : Strums::pattern($kind, $said, $options);

            if (trim((string) preg_replace('/[\s>-]+/', '', (string) $pattern['text'])) === '') {
                return "the {$key} \"{$said}\" has nothing to play. Presets: ".implode(', ', array_column(Strums::presets()[$kind], 'name')).'.';
            }

            return $pattern;
        }

        return null;
    }

    /**
     * `$notes` with those starting from `$from` and before `$to` (beats) in
     * place of the ones that were there.
     *
     * @param  array<mixed>  $notes
     * @param  list<array<string, mixed>>  $new
     * @return list<mixed>
     */
    private function replaced(array $notes, float $from, float $to, array $new): array
    {
        return [...array_values(array_filter($notes, fn ($note) => ! is_array($note) || $note['t'] < $from || $note['t'] >= $to)), ...$new];
    }

    /** How patterns and chords are written into a track, for the tools that take them. */
    protected const WRITE_HELP = <<<'TEXT'
On a drum track, "pattern": {"name": "Rock" (or Pop, Four on the floor, Funk, Hip-hop, Half-time,
Shuffle, Jazz ride, Bossa nova, Jazz waltz), "from_bar", "to_bar", "fill": true for a fill in its last
bar} replaces what is in those bars. Chords are played as a guitar or a bass plays them with "strum", "pick" or "bass_pattern":
a preset (strums: Ballad, Folk eighths, Pop sixteenths, Slow roll, Stabs, Palm-muted eighths,
Off-beat, Waltz, Half-time, Power chords, Power eighths; picks: Travis, Ballad pick, Arpeggio up, Arpeggio down, Pinch, Waltz pick;
bass: Root, Root and fifth, Walk-up, Octaves, Eighths, Ballad bass, Walking, Walking up, Walking down,
Bossa bass; comp -- chords hit as a piano, "comp": Charleston, On 2 and 4, Freddie Green, Anticipation,
Bossa comp, Ballad pads; more picks: Fingerstyle ballad, Folk fingerpicking, Alternating bass melody,
Percussive fingerstyle, Bossa nova, Classical triplets), a pattern saved in the app by
name, or the text: a strum a bar like "D-DU-UDU" (D down, U up, x muted, - rest, > before one
louder), a pick like "T1 3 T2 2 T1 3 T2 2" (T the bass string, T2 the next, 1-6 strings from the high
E, + together), a bass like "R - 5 >" (R root, 3, 5, 8 octave, > walking into the next chord); with
"intensity" 0-1 (how hard), "speed" (ms between strings), "strings" (all, low, high), "ring" (ring,
next, short), "capo". Bass words also 2, 6, 7 (its seventh); picks also x (a percussive slap). A
chord in a list may have its own: {"bar": 17, "chord": "F", "strum": "Folk
eighths"}. On an instrument track, "chords": "F Dm Bb C" (a bar each from "from_bar", "-" keeps the last
another bar) or [{"bar": 1, "chord": "F"}, {"bar": 3, "chord": "Dm"}] (each until the next), with
"style": "sustain" (held), "block" (on each beat), "arpeggio" (rising eighths) or "strum" (down and
up), up to "to_bar"; "bass": true writes the bass notes under them instead, on each beat -- for a bass
track. Chord names: C, E5 (a power chord), Dm, Bb7, Ebmaj7, F#m7b5, G/B, Csus4, Eadd9, Am6, D9, Bdim, Caug.
TEXT;

    /** How lyrics are written, for the tools that take them. */
    protected const LYRICS_HELP = <<<'TEXT'
"lyrics": the words to sing, written by the song's people -- never words of a song that isn't
theirs -- a line each: {"text", "t"} or {"text", "bar", "beat"} where it starts, or a bare string not
placed yet (placed later in the app by tapping along), with "part" for the part it is in ("Chorus"). The
app shows the line being sung, karaoke-style.
TEXT;

    /** How notes are written, for the tools that take them. */
    protected const NOTES_HELP = <<<'TEXT'
A note is {"p": PITCH, "t": BEATS, "d": LENGTH, "v": LOUDNESS}: PITCH a note's name ("C4" is middle
C, "F#3", "Bb2"), a MIDI number (60), or on drums a drum ("kick", "snare", "clap", "closed hi-hat",
"open hi-hat", "low tom", "mid tom", "high tom", "crash", "ride"); BEATS where it starts, in quarter
notes from the song's start (0 is the first beat; in 4/4 bar 2 starts at 4) -- or "bar" and "beat"
instead, both counted from 1 (beat 2.5 is the "and" of 2); LENGTH in beats (default 1, drums 0.25:
a sixteenth); LOUDNESS 0 to 1 (default 0.8). On a recorded instrument a note may also move: "bend":
[[0.25, 2], [1, 2], [1.25, 0]] is its pitch, [beats into the note, semitones from its own], gliding
between (that one bends up a tone and lets it back; [[0, -2], [0.1, 0]] slides in), and "vib": 0.4 is
vibrato that wide in semitones.
TEXT;
}
