<?php

namespace App\Mcp\Tools\Notes;

use App\Mcp\Tools\NoteTool;
use App\Models\Note\Note;
use App\Support\Live\Listed;
use App\Support\Note\NoteOrder;
use Illuminate\Contracts\JsonSchema\JsonSchema;
use Laravel\Mcp\Request;
use Laravel\Mcp\Response;
use Laravel\Mcp\ResponseFactory;
use Laravel\Mcp\Server\Attributes\Description;
use Laravel\Mcp\Server\Tools\Annotations\IsIdempotent;

#[IsIdempotent]
#[Description(<<<'TEXT'
Put a folder's notes in the order to read them in, in one call, such as a course's lessons or a
design's overview and then its topics: {"folder": "Course", "notes": ["k3x9m2p7qa", "p2m7x9k3qa", ...]}.
Each note then shows previous and next and "3 of 12"; list-notes with that folder lists them in
order, and get-note gives each one's place. Notes left out come after, the last edited first. A
note made in or moved into the folder later goes last. "notes": [] takes the order away.
TEXT)]
class SetNoteOrder extends NoteTool
{
    protected function arguments(JsonSchema $schema): array
    {
        return [
            'folder' => $this->folderArgument($schema, 'The folder.')->required(),
            'notes' => $schema->array()->max(500)->items($schema->string()->max(16))->description('The notes\' ref_ids, first first.')->required(),
        ];
    }

    public function handle(Request $request): Response|ResponseFactory
    {
        $owner = $this->targetOwner($request, changes: true);

        $validated = $request->validate([
            'folder' => ['present', 'nullable', 'string', 'max:1000'],
            'notes' => ['present', 'array', 'max:500'],
            'notes.*' => ['string', 'max:16', 'distinct'],
        ]);

        $folder = $this->folderAt($owner, $validated['folder'] ?? '');

        if ($folder === false) {
            return Response::error("There is no note folder \"{$validated['folder']}\". See list-folders.");
        }

        $here = NoteOrder::in($owner, $folder?->getKey())->pluck('id', 'ref_id');
        $elsewhere = array_values(array_diff($validated['notes'], $here->keys()->all()));

        if ($elsewhere !== []) {
            return Response::error('Not in that folder: '.implode(', ', $elsewhere).'. Move them there first (update-note "folder"), or leave them out.');
        }

        NoteOrder::set($owner, $folder?->getKey(), array_values(array_map(fn (string $ref) => (int) $here[$ref], $validated['notes'])));

        if ($first = NoteOrder::in($owner, $folder?->getKey())->first()) {
            Listed::changed($first);
        }

        $notes = NoteOrder::sorted(NoteOrder::in($owner, $folder?->getKey()))->get(['id', 'ref_id', 'title', 'position']);

        return Response::structured([
            'folder' => $validated['folder'] ?? '',
            'ordered' => $notes->whereNotNull('position')->map(fn (Note $note) => ['position' => $note->position, 'ref_id' => $note->ref_id, 'title' => $note->title])->values()->all(),
            'after' => $notes->whereNull('position')->count(),
        ]);
    }
}
