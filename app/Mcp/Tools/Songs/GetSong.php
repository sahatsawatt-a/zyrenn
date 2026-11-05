<?php

namespace App\Mcp\Tools\Songs;

use App\Mcp\Tools\SongTool;
use App\Models\Music\Song;
use Illuminate\Contracts\JsonSchema\JsonSchema;
use Laravel\Mcp\Request;
use Laravel\Mcp\Response;
use Laravel\Mcp\ResponseFactory;
use Laravel\Mcp\Server\Attributes\Description;
use Laravel\Mcp\Server\Tools\Annotations\IsReadOnly;

#[IsReadOnly]
#[Description('Get a song: its tempo, beats to a bar, bars, and its tracks -- each with its id, kind (drums, notes, audio or noise), instrument, mix, and how many notes or recorded takes it has. Give "track" (its id) for that track\'s notes, each with its pitch and name ("C4", "kick"), where it starts ("t" in beats from the start, and "at" as bar.beat) and how long; "from_bar" and "to_bar" read only part of a long song. Change it with update-song.')]
class GetSong extends SongTool
{
    protected function arguments(JsonSchema $schema): array
    {
        return [
            'ref_id' => $this->refIdArgument($schema),
            'track' => $schema->string()->max(40)->description('A track\'s id: its notes or takes too.'),
            'from_bar' => $schema->integer()->min(1)->description('With "track": only notes from this bar (counted from 1).'),
            'to_bar' => $schema->integer()->min(1)->description('With "track": only notes up to and including this bar.'),
            'lyrics' => $schema->boolean()->description('true: its words too, each line and where it starts.'),
        ];
    }

    public function handle(Request $request): Response|ResponseFactory
    {
        $owner = $this->targetOwner($request);
        $validated = $request->validate([
            'ref_id' => ['required', 'string', 'max:16'],
            'track' => ['nullable', 'string', 'max:40'],
            'from_bar' => ['nullable', 'integer', 'min:1'],
            'to_bar' => ['nullable', 'integer', 'min:1'],
            'lyrics' => ['nullable', 'boolean'],
        ]);

        /** @var Song|null $song */
        $song = $this->find($owner, $validated['ref_id']);

        if (! $song) {
            return $this->notFound($validated['ref_id']);
        }

        $track = $validated['track'] ?? null;

        if ($track !== null && ! collect($song->content['tracks'])->contains('id', $track)) {
            return Response::error("The song has no track \"{$track}\". Its tracks: ".collect($song->content['tracks'])->pluck('id')->implode(', ').'.');
        }

        return Response::structured([
            ...$this->summary($song),
            ...$this->outline($song, $track, $validated['from_bar'] ?? null, $validated['to_bar'] ?? null, (bool) ($validated['lyrics'] ?? false)),
        ]);
    }
}
