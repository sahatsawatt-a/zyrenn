<?php

namespace App\Mcp\Tools\Songs;

use App\Mcp\Tools\SongTool;
use App\Models\Music\Song;
use App\Support\Music\SongContent;
use Illuminate\Contracts\JsonSchema\JsonSchema;
use Laravel\Mcp\Request;
use Laravel\Mcp\Response;
use Laravel\Mcp\ResponseFactory;
use Laravel\Mcp\Server\Attributes\Description;

#[Description(<<<'TEXT'
Create a song in the Music app: its tempo (beats a minute), beats to a bar, how many bars it loops
over, its key ("key" C to B, "scale" major or minor), and its tracks. Without "tracks" it starts with a drum kit and a piano, empty. Each track is
{"name", "kind": "drums" or "notes", "instrument", "notes": [...]}; drums play "kit" or "electro";
notes play the recorded "piano" (a grand), "strings" (cellos low, violins high), "cello",
"contrabass", "violin", "guitar" (acoustic), "eguitar" (electric, clean), "jazzguitar", "overdrive" (electric, driven), "rockguitar" (electric, a rock lead), "harp", "horn", "trumpet", "flute", "ebass" (electric
bass), or the synthesised "choir", "timpani", "keys" (electric piano), "bass", "lead", "pad", "pluck",
"bell", "fm-piano". A track of "kind": "audio" is made empty, for recording in the app (a vocal).
A track of "kind": "noise" plays "rain", "white", "pink" or "brown" for as long as the song does, with no notes; "volume" (dB) sets its level.

TEXT.self::NOTES_HELP."\n".self::WRITE_HELP."\n".self::LYRICS_HELP.<<<'TEXT'

A four-bar beat at 92: {"kind": "drums", "notes": [{"p": "kick", "bar": 1, "beat": 1}, {"p": "snare",
"bar": 1, "beat": 2}, ...]}. Answers the song as get-song reads it; open "url" to hear it.
TEXT)]
class CreateSong extends SongTool
{
    protected function arguments(JsonSchema $schema): array
    {
        return [
            'title' => $schema->string()->max(255)->description('The song\'s title.')->required(),
            'tempo' => $schema->number()->min(30)->max(300)->description('Beats a minute; 100 if left out.'),
            'beats' => $schema->integer()->min(2)->max(7)->description('Beats to a bar; 4 if left out.'),
            'bars' => $schema->integer()->min(1)->max(256)->description('How many bars it loops over; 4 if left out.'),
            'key' => $schema->string()->enum(SongContent::KEYS)->description('Its key; C if left out.'),
            'tempos' => $schema->array()->description('Tempo changes from a bar: [{"bar": 33, "bpm": 72}, {"bar": 61, "bpm": 50, "ramp": true}].'),
            'metronome' => $schema->boolean()->description('Whether the metronome clicks as it plays; off for a song given its tracks, which is made to be listened to.'),
            'swing' => $schema->number()->min(0)->max(1)->description('Off-beat eighths pushed late: 0 straight, 0.5 a shuffle.'),
            'scale' => $schema->string()->enum(['major', 'minor'])->description('Major or minor; major if left out.'),
            'tracks' => $schema->array()->description('Its tracks, as above; a drum kit and a piano if left out.'),
            'lyrics' => $schema->array()->description('Its words to sing, a line each, as below.'),
            'folder' => $this->folderArgument($schema, 'Folder to create the song in; folders that don\'t exist yet are created.'),
        ];
    }

    public function handle(Request $request): Response|ResponseFactory
    {
        $user = $this->targetUser($request);
        $owner = $this->targetOwner($request, changes: true);

        $validated = $request->validate([
            'title' => ['required', 'string', 'max:255'],
            'tempo' => ['nullable', 'numeric', 'min:30', 'max:300'],
            'beats' => ['nullable', 'integer', 'min:2', 'max:7'],
            'bars' => ['nullable', 'integer', 'min:1', 'max:256'],
            'key' => ['nullable', 'in:'.implode(',', SongContent::KEYS)],
            'scale' => ['nullable', 'in:major,minor'],
            'tempos' => ['nullable', 'array', 'max:200'],
            'swing' => ['nullable', 'numeric', 'min:0', 'max:1'],
            'metronome' => ['nullable', 'boolean'],
            'tracks' => ['nullable', 'array', 'max:'.SongContent::MOST_TRACKS],
            'tracks.*' => ['array'],
            'lyrics' => ['nullable', 'array', 'max:'.SongContent::MOST_LYRICS],
            'folder' => ['nullable', 'string', 'max:1000'],
        ]);

        $content = SongContent::starter();
        $content['tempo'] = $validated['tempo'] ?? $content['tempo'];
        $content['beats'] = $validated['beats'] ?? $content['beats'];
        $content['bars'] = $validated['bars'] ?? $content['bars'];
        $content['key'] = $validated['key'] ?? $content['key'];
        $content['scale'] = $validated['scale'] ?? $content['scale'];
        $content['tempos'] = $validated['tempos'] ?? [];
        $content['swing'] = $validated['swing'] ?? 0;
        $content['lyrics'] = $this->linesFrom($validated['lyrics'] ?? [], (int) $content['beats']);

        $content['metronome'] = $validated['metronome'] ?? ! isset($validated['tracks']);

        if (isset($validated['tracks'])) {
            $tracks = [];

            foreach ($validated['tracks'] as $at => $track) {
                $kind = in_array($track['kind'] ?? null, SongContent::KINDS, true) ? $track['kind'] : 'notes';
                $id = $track['id'] ?? 't'.($at + 1);

                // An audio track is empty, for its takes to be recorded in the app
                if ($kind === 'audio') {
                    $tracks[] = [...array_intersect_key($track, array_flip(['name', 'volume', 'pan', 'reverb', 'delay', 'eq', 'comp', 'duck', 'levels', 'chain', 'output', 'sends', 'filter', 'auto'])), 'id' => $id, 'kind' => 'audio', 'takes' => []];

                    continue;
                }

                // Noise plays by itself: which, and how loud, is all it has
                if ($kind === 'noise') {
                    $tracks[] = [...array_intersect_key($track, array_flip(['chain', 'output', 'sends', 'filter', 'auto', 'groove', 'pedal', 'synth', 'sampler', 'name', 'instrument', 'volume', 'pan', 'reverb', 'delay', 'mute', 'eq', 'comp', 'duck', 'levels'])), 'id' => $id, 'kind' => 'noise'];

                    continue;
                }

                $notes = $this->notesFrom((array) ($track['notes'] ?? []), $kind, (int) $content['beats']);

                if (is_string($notes)) {
                    return Response::error('Nothing was kept: track '.($at + 1).", {$notes}");
                }

                $new = [...$track, 'id' => $id, 'kind' => $kind, 'notes' => $notes];

                if ($wrong = $this->writeInto($new, $track, (int) $content['beats'], (int) $content['bars'], $owner, (float) $content['tempo'])) {
                    return Response::error('Nothing was kept: track '.($at + 1).", {$wrong}");
                }

                $tracks[] = $new;
            }

            $content['tracks'] = $tracks;
        }

        $song = (new Song(['title' => $validated['title'], 'content' => SongContent::clean($content)]))->ownedBy($owner, $user);
        $song->folder_id = $this->ensureFolderAt($owner, $validated['folder'] ?? '', $user)?->id;
        $song->save();

        return Response::structured($this->answer($song->refresh(), $this->outline($song)));
    }
}
