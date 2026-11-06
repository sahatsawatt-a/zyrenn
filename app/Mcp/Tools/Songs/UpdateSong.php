<?php

namespace App\Mcp\Tools\Songs;

use App\Mcp\Tools\SongTool;
use App\Models\Music\Song;
use App\Models\Owner;
use App\Support\Music\SongContent;
use Illuminate\Contracts\JsonSchema\JsonSchema;
use Laravel\Mcp\Request;
use Laravel\Mcp\Response;
use Laravel\Mcp\ResponseFactory;
use Laravel\Mcp\Server\Attributes\Description;

#[Description(<<<'TEXT'
Change a song, sending only what changes: "title", "folder", "tempo", "beats", "bars", "metronome",
"tempos" (tempo changes from a bar), "swing",
"fx" (the song's shared {"room": seconds it rings, "echo": beats it waits, "repeats": 0 to 0.9}),
"master" (the whole song in dB, -24 to 12),
"mastering" (what the whole song goes through at the end, each part sent only as it changes: {"target": "spotify", "youtube", "apple" or "broadcast"; "eq": {"on", "low", "lowFreq", "mid", "midFreq", "midQ", "high", "highFreq"}; "comp": {"on", "threshold", "ratio", "knee", "attack", "release", "makeup"}; "limit": {"on", "gain", "ceiling"}}; dB, Hz and ms),
"buses" (the whole list: {"id", "name", "volume", "pan", "mute", "chain"}), "tuning" ({"a4": Hz, "cents": [each step above "root", the period last], "root", "white", "name"}),
"sections" (named parts by bar), "copy" (bars copied to another place, see its field),
"key" ("C" to "B", "F#", "Bb") and "scale" ("major" or "minor");
A track, added or changed, may also have: "chain" ({"eq", "comp", "limit"} as "mastering" has them; "comp" may have "key", a track id, to listen to it), "output" (a bus id), "sends" ([{"bus", "level": 0 to 1}]), "filter" ({"on", "type": "lowpass" or "highpass", "freq", "q"}), "auto" (drawn over the song: {"pan", "reverb", "delay" or "filter": [{"bar", "db": its value}]}), "groove" ({"swing": 0.5 to 0.8, "grid": 8 or 16, "timing": ms, "velocity": 0 to 1, "seed"}), "pedal" ([[from beat, to beat]]), "synth" ({"wave", "voices", "spread", "attack", "decay", "sustain", "release", "cutoff", "resonance", "sweep", "wobbleRate", "wobble"}, with the instrument "synth"), "sampler" ({"file", "root", "attack", "release"}, with the instrument "sampler"). A note may have "chance" (0 to 1) and "art" ("staccato", "legato", "accent" or "ghost").
and "tracks", a list of changes in order, each one of:
- {"add": {"name", "kind": "drums", "notes", "audio" or "noise", "instrument", "notes": [...]}} -- a new track; "noise" plays "rain", "white", "pink" or "brown" for as long as the song does
  (it may take "pattern" or "chords", below; an audio one is empty, for recording in the app); its id
  comes back in "added".
- {"id": TRACK, ...} -- a track by its id (get-song), with any of: "name", "instrument", "volume" (dB,
  -60 to 6), "pan" (-1 left to 1 right), "reverb" and "delay" (0 to 1), "mute", "solo"; "eq" ({"low",
  "mid", "high"} in dB, -15 to 15), "comp" (evened out, 0 to 1), "duck" (dips under each kick, 0 to 1),
  "levels" (loudness drawn over the song, [{"bar": 1, "db": -9}, {"bar": 9, "db": 0}], a line between;
  [] for none); "notes" (all
  its notes, in place of what it has), "add_notes" (more), "remove_notes" ({"from": BEAT, "to": BEAT}
  takes away those starting from, and before to; add "p": [PITCH, ...] for only those); "pattern" or
  "chords" (below); "humanize": {"timing": 0-1, "loudness": 0-1} loosens its notes as a player would
  play them, after any other change; "delete": true.

TEXT.self::NOTES_HELP."\n".self::WRITE_HELP."\n".self::LYRICS_HELP.<<<'TEXT'

Anything that can't be read is refused, naming it, and nothing is changed. The song open in the app
takes the change at once.
TEXT)]
class UpdateSong extends SongTool
{
    /** Whose song it is, for the patterns saved there by name. */
    private ?Owner $owner = null;

    protected function arguments(JsonSchema $schema): array
    {
        return [
            'ref_id' => $this->refIdArgument($schema),
            'title' => $schema->string()->max(255)->description('New title.'),
            'tempo' => $schema->number()->min(30)->max(300)->description('Beats a minute.'),
            'beats' => $schema->integer()->min(2)->max(7)->description('Beats to a bar.'),
            'bars' => $schema->integer()->min(1)->max(256)->description('How many bars it loops over.'),
            'metronome' => $schema->boolean()->description('Whether the metronome clicks as it plays.'),
            'key' => $schema->string()->enum(SongContent::KEYS)->description('Its key: the chord strip in the app plays its chords.'),
            'scale' => $schema->string()->enum(['major', 'minor'])->description('Major or minor.'),
            'tracks' => $schema->array()->description('Changes to its tracks, in order, as above.'),
            'tempos' => $schema->array()->description('Its tempo changing, in place of what it has: [{"bar": 33, "bpm": 72}, {"bar": 61, "bpm": 50, "ramp": true}] -- "ramp" glides there from the change before, beat by beat (a ritardando). [] for none.'),
            'fx' => $schema->object()->description('The room and echo the song shares: {"room": seconds it rings, 0.2 to 10, "echo": beats it waits, 0.25 to 4, "repeats": 0 to 0.9}. What is left out stays.'),
            'buses' => $schema->array()->description('All its buses, as above.'),
            'tuning' => $schema->object()->description('How its keys are tuned, as above.'),
            'mastering' => $schema->object()->description('The master chain: an EQ, a compressor and a limiter, as above. get-song reads it, and "check" has what it comes to in LUFS once a sound check has run in the app.'),
            'master' => $schema->number()->min(-24)->max(12)->description('The whole song louder or quieter, in dB.'),
            'swing' => $schema->number()->min(0)->max(1)->description('How much the off-beat eighths are pushed late: 0 straight, 0.5 a shuffle.'),
            'sections' => $schema->array()->description('Its sections in place of what it has: [{"bar": 1, "name": "Intro"}, {"bar": 5, "name": "Verse"}, ...].'),
            'copy' => $schema->object()->description('Bars copied: {"from_bar", "to_bar", "to": the bar they go to, "times": how many times over (1), "tracks": [ids] (all if left out)}; what was there is replaced, and the song made longer if need be. Done after "tracks".'),
            'lyrics' => $schema->object()->description('{"set": [LINE, ...]} in place of all its lines, {"add": [...]} more, or {"remove": {"from": BEAT, "to": BEAT}}.'),
            'folder' => $this->folderArgument($schema, 'Move the song to this folder; folders that don\'t exist yet are created.'),
        ];
    }

    public function handle(Request $request): Response|ResponseFactory
    {
        $user = $this->targetUser($request);
        $owner = $this->targetOwner($request, changes: true);
        $this->owner = $owner;

        $validated = $request->validate([
            'ref_id' => ['required', 'string', 'max:16'],
            'title' => ['sometimes', 'string', 'max:255'],
            'tempo' => ['sometimes', 'numeric', 'min:30', 'max:300'],
            'beats' => ['sometimes', 'integer', 'min:2', 'max:7'],
            'bars' => ['sometimes', 'integer', 'min:1', 'max:256'],
            'metronome' => ['sometimes', 'boolean'],
            'key' => ['sometimes', 'in:'.implode(',', SongContent::KEYS)],
            'scale' => ['sometimes', 'in:major,minor'],
            'tracks' => ['sometimes', 'array', 'max:200'],
            'tracks.*' => ['array'],
            'lyrics' => ['sometimes', 'array'],
            'sections' => ['sometimes', 'array', 'max:100'],
            'tempos' => ['sometimes', 'array', 'max:200'],
            'swing' => ['sometimes', 'numeric', 'min:0', 'max:1'],
            'fx' => ['sometimes', 'array'],
            'master' => ['sometimes', 'numeric', 'min:-24', 'max:12'],
            'mastering' => ['sometimes', 'array'],
            'buses' => ['sometimes', 'array'],
            'tuning' => ['sometimes', 'nullable', 'array'],
            'copy' => ['sometimes', 'array'],
            'copy.from_bar' => ['required_with:copy', 'integer', 'min:1'],
            'copy.to_bar' => ['required_with:copy', 'integer', 'min:1', 'gte:copy.from_bar'],
            'copy.to' => ['required_with:copy', 'integer', 'min:1'],
            'copy.times' => ['sometimes', 'integer', 'min:1', 'max:64'],
            'copy.tracks' => ['sometimes', 'array'],
            'folder' => ['sometimes', 'nullable', 'string', 'max:1000'],
        ]);

        /** @var Song|null $song */
        $song = $this->find($owner, $validated['ref_id']);

        if (! $song) {
            return $this->notFound($validated['ref_id']);
        }

        $content = $song->content;

        foreach (['buses', 'tuning', 'tempo', 'beats', 'bars', 'metronome', 'key', 'scale', 'tempos', 'swing', 'master'] as $key) {
            if (array_key_exists($key, $validated)) {
                $content[$key] = $validated[$key];
            }
        }

        if (isset($validated['fx'])) {
            $content['fx'] = [...($content['fx'] ?? []), ...$validated['fx']];
        }

        foreach ($validated['mastering'] ?? [] as $part => $settings) {
            $content['mastering'][$part] = is_array($settings) ? [...($content['mastering'][$part] ?? []), ...$settings] : $settings;
        }

        $added = [];

        foreach ($validated['tracks'] ?? [] as $at => $change) {
            $said = 'change '.($at + 1);
            $done = $this->change($content, $change, $added);

            if ($done !== null) {
                return Response::error("Nothing was changed: {$said}: {$done}");
            }
        }

        if (isset($validated['copy'])) {
            $copy = $validated['copy'];
            $content = SongContent::copy(
                $content,
                (int) $copy['from_bar'],
                (int) $copy['to_bar'],
                (int) $copy['to'],
                (int) ($copy['times'] ?? 1),
                isset($copy['tracks']) ? array_values(array_map('strval', $copy['tracks'])) : null,
            );
        }

        if (isset($validated['sections'])) {
            $content['sections'] = $validated['sections'];
        }

        if (isset($validated['lyrics'])) {
            $lyrics = $validated['lyrics'];
            $beats = (int) $content['beats'];
            $lines = $content['lyrics'] ?? [];

            if (isset($lyrics['remove'])) {
                $from = (float) ($lyrics['remove']['from'] ?? 0);
                $to = (float) ($lyrics['remove']['to'] ?? PHP_INT_MAX);
                $lines = array_values(array_filter($lines, fn (array $line) => $line['t'] === null || $line['t'] < $from || $line['t'] >= $to));
            }

            if (isset($lyrics['set'])) {
                $lines = $this->linesFrom((array) $lyrics['set'], $beats);
            }

            if (isset($lyrics['add'])) {
                $lines = [...$lines, ...$this->linesFrom((array) $lyrics['add'], $beats)];
            }

            $content['lyrics'] = $lines;
        }

        if (isset($validated['title'])) {
            $song->title = $validated['title'];
        }

        if (array_key_exists('folder', $validated)) {
            $song->folder_id = $this->ensureFolderAt($owner, $validated['folder'] ?? '', $user)?->id;
        }

        $song->content = SongContent::clean($content);
        $song->save();

        return Response::structured($this->answer($song->refresh(), [
            ...$this->outline($song),
            ...($added === [] ? [] : ['added' => $added]),
        ]));
    }

    /**
     * One change to the tracks, made on `$content`; what was wrong with it,
     * or null.
     *
     * @param  array<string, mixed>  $content
     * @param  array<string, mixed>  $change
     * @param  list<string>  $added
     */
    private function change(array &$content, array $change, array &$added): ?string
    {
        $beats = (int) $content['beats'];

        if (isset($change['add'])) {
            $track = (array) $change['add'];
            $kind = in_array($track['kind'] ?? null, SongContent::KINDS, true) ? $track['kind'] : 'notes';
            $taken = array_column($content['tracks'], 'id');
            $id = 't'.(count($taken) + 1);

            while (in_array($id, $taken, true)) {
                $id .= 'x';
            }

            // Noise plays by itself: which, and how loud, is all it has
            if ($kind === 'noise') {
                $content['tracks'][] = [...array_intersect_key($track, array_flip(['name', 'instrument', 'volume', 'pan', 'reverb', 'delay', 'mute', 'eq', 'comp', 'duck', 'levels', 'chain', 'output', 'sends', 'filter', 'auto', 'groove', 'pedal', 'synth', 'sampler'])), 'id' => $id, 'kind' => 'noise'];
                $added[] = $id;

                return null;
            }

            // An audio track is empty, for its takes to be recorded in the app
            if ($kind === 'audio') {
                $content['tracks'][] = [...array_intersect_key($track, array_flip(['name', 'volume', 'pan', 'reverb', 'delay', 'eq', 'comp', 'duck', 'levels', 'chain', 'output', 'sends', 'filter', 'auto'])), 'id' => $id, 'kind' => 'audio', 'takes' => []];
                $added[] = $id;

                return null;
            }

            $notes = $this->notesFrom((array) ($track['notes'] ?? []), $kind, $beats);

            if (is_string($notes)) {
                return $notes;
            }

            $new = [...$track, 'id' => $id, 'kind' => $kind, 'notes' => $notes];

            if ($wrong = $this->writeInto($new, $track, $beats, (int) $content['bars'], $this->owner, (float) $content['tempo'])) {
                return $wrong;
            }

            $content['tracks'][] = $new;
            $added[] = $id;

            return null;
        }

        $at = array_search($change['id'] ?? null, array_column($content['tracks'], 'id'), true);

        if ($at === false) {
            return 'no track "'.($change['id'] ?? '').'". Its tracks: '.implode(', ', array_column($content['tracks'], 'id')).'.';
        }

        if ($change['delete'] ?? false) {
            array_splice($content['tracks'], $at, 1);

            return null;
        }

        $track = &$content['tracks'][$at];

        foreach (['name', 'instrument', 'volume', 'pan', 'reverb', 'delay', 'mute', 'solo', 'eq', 'comp', 'duck', 'levels', 'chain', 'output', 'sends', 'filter', 'auto', 'groove', 'pedal', 'synth', 'sampler'] as $key) {
            if (array_key_exists($key, $change)) {
                $track[$key] = $change[$key];
            }
        }

        if ($track['kind'] === 'noise' && (isset($change['notes']) || isset($change['add_notes']))) {
            return 'a noise track plays by itself, with no notes.';
        }

        if ($track['kind'] === 'audio' && (isset($change['notes']) || isset($change['add_notes']))) {
            return 'an audio track has takes, not notes.';
        }

        if (isset($change['remove_notes'])) {
            $range = (array) $change['remove_notes'];
            $pitches = [];

            foreach ((array) ($range['p'] ?? []) as $said) {
                $p = SongContent::pitch($said);

                if ($p === null) {
                    return "\"{$said}\" in remove_notes is no pitch.";
                }

                $pitches[] = $p;
            }

            $from = (float) ($range['from'] ?? 0);
            $to = (float) ($range['to'] ?? PHP_INT_MAX);
            $track['notes'] = array_values(array_filter($track['notes'] ?? [], fn (array $note) => $note['t'] < $from || $note['t'] >= $to || ($pitches !== [] && ! in_array($note['p'], $pitches, true))));
        }

        if ($wrong = $this->writeInto($track, $change, $beats, (int) $content['bars'], $this->owner, (float) $content['tempo'])) {
            return $wrong;
        }

        foreach (['notes' => true, 'add_notes' => false] as $key => $replace) {
            if (! isset($change[$key])) {
                continue;
            }

            $notes = $this->notesFrom((array) $change[$key], $track['kind'], $beats);

            if (is_string($notes)) {
                return $notes;
            }

            $track['notes'] = $replace ? $notes : [...($track['notes'] ?? []), ...$notes];
        }

        if (isset($change['humanize']) && isset($track['notes'])) {
            $how = (array) $change['humanize'];
            $track['notes'] = SongContent::humanize($track['notes'], (float) ($how['timing'] ?? 0.5), (float) ($how['loudness'] ?? 0.5), $beats, (int) $content['bars'], fn (float $beat) => SongContent::tempoAt($content, $beat), $track['kind'] === 'drums');
        }

        return null;
    }
}
