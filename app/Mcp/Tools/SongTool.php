<?php

namespace App\Mcp\Tools;

use App\Models\Music\Song;
use App\Models\Music\SongFolder;
use App\Models\Owner;
use App\Support\Music\Chords;
use App\Support\Music\Patterns;
use App\Support\Music\SongContent;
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
    protected function outline(Song $song, ?string $track = null, ?int $from = null, ?int $to = null): array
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
            'lyrics' => array_map(fn (array $line) => [
                ...$line,
                'at' => $line['t'] === null ? null : (intdiv((int) floor($line['t']), $beats) + 1).'.'.round(fmod($line['t'], $beats) + 1, 3),
            ], $content['lyrics'] ?? []),
            'tracks' => array_map(fn (array $one) => [
                ...array_intersect_key($one, array_flip(['id', 'name', 'kind', 'instrument', 'volume', 'pan', 'reverb', 'delay', 'mute', 'solo'])),
                ...($one['kind'] === 'audio' ? ['takes' => count($one['takes'] ?? [])] : ['notes' => count($one['notes'] ?? [])]),
            ], $content['tracks']),
        ];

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
            ], array_filter($found['notes'] ?? [], fn (array $note) => ($start === null || $note['t'] >= $start) && ($end === null || $note['t'] < $end)))),
        ]];
    }

    /**
     * Notes as an agent writes them, in the shape a song keeps them; a
     * message naming the first that can't be read.
     *
     * @param  array<mixed>  $notes
     * @return list<array{p: int, t: float, d: float, v: float}>|string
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

            return ['t' => $t, 'text' => (string) ($line['text'] ?? '')];
        }, array_values($lines));
    }

    /**
     * A drum pattern or chords by name written into a track's bars, in place
     * of what was there; what was wrong with them, or null.
     *
     * @param  array<string, mixed>  $track
     * @param  array<string, mixed>  $change  "pattern" and/or "chords", "style", "from_bar", "to_bar", "bass"
     */
    protected function writeInto(array &$track, array $change, int $beats, int $bars): ?string
    {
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

            if (is_string($change['chords'])) {
                $bar = max(1, (int) ($change['from_bar'] ?? 1));

                foreach (preg_split('/[\s|,]+/', trim($change['chords'])) ?: [] as $at => $name) {
                    if ($name !== '-' && $name !== '.' && $name !== '') {
                        $chords[] = [$bar + $at, $name];
                    }
                }
            } else {
                foreach ((array) $change['chords'] as $one) {
                    $chords[] = [max(1, (int) ($one['bar'] ?? 1)), (string) ($one['chord'] ?? '')];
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
            $notes = Chords::notes($chords, $style, $beats, $to, (bool) ($change['bass'] ?? false));
            $track['notes'] = $this->replaced($track['notes'] ?? [], ($first - 1) * $beats, $to * $beats, $notes);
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
Shuffle), "from_bar", "to_bar", "fill": true for a fill in its last bar} replaces what is in those
bars. On an instrument track, "chords": "F Dm Bb C" (a bar each from "from_bar", "-" keeps the last
another bar) or [{"bar": 1, "chord": "F"}, {"bar": 3, "chord": "Dm"}] (each until the next), with
"style": "sustain" (held), "block" (on each beat), "arpeggio" (rising eighths) or "strum" (down and
up), up to "to_bar"; "bass": true writes the bass notes under them instead, on each beat -- for a bass
track. Chord names: C, Dm, Bb7, Ebmaj7, F#m7b5, G/B, Csus4, Eadd9, Am6, D9, Bdim, Caug.
TEXT;

    /** How lyrics are written, for the tools that take them. */
    protected const LYRICS_HELP = <<<'TEXT'
"lyrics": the words to sing, written by the song's people -- never words of a song that isn't
theirs -- a line each: {"text", "t"} or {"text", "bar", "beat"} where it starts, or a bare string not
placed yet (placed later in the app by tapping along). The app shows the line being sung, karaoke-style.
TEXT;

    /** How notes are written, for the tools that take them. */
    protected const NOTES_HELP = <<<'TEXT'
A note is {"p": PITCH, "t": BEATS, "d": LENGTH, "v": LOUDNESS}: PITCH a note's name ("C4" is middle
C, "F#3", "Bb2"), a MIDI number (60), or on drums a drum ("kick", "snare", "clap", "closed hi-hat",
"open hi-hat", "low tom", "mid tom", "high tom", "crash", "ride"); BEATS where it starts, in quarter
notes from the song's start (0 is the first beat; in 4/4 bar 2 starts at 4) -- or "bar" and "beat"
instead, both counted from 1 (beat 2.5 is the "and" of 2); LENGTH in beats (default 1, drums 0.25:
a sixteenth); LOUDNESS 0 to 1 (default 0.8).
TEXT;
}
