<?php

namespace App\Mcp\Tools\Notes;

use App\Mcp\Tools\NoteTool;
use App\Models\Note\Note;
use App\Models\Note\NoteVersion;
use App\Support\Live\Collab;
use App\Support\Note\NoteBlocks;
use Illuminate\Contracts\JsonSchema\JsonSchema;
use Laravel\Mcp\Request;
use Laravel\Mcp\Response;
use Laravel\Mcp\ResponseFactory;
use Laravel\Mcp\Server\Attributes\Description;
use Laravel\Mcp\Server\Tools\Annotations\IsReadOnly;

#[IsReadOnly]
#[Description(<<<'TEXT'
A note's history, newest first. One version is kept for each stretch of editing, plus each restore
and each reading over MCP that found it changed. Each says when it was saved, by whom, how (editor:
typed in its page, alone or together; mcp; workflow; restore;
app: anything else), and how many blocks it changed from the one before. "blocks": 0 is a save that
changed nothing anyone reads. "unsaved" says what changed after the newest version. For the changes
themselves, get-note with "since" a version.
TEXT)]
class ListNoteVersions extends NoteTool
{
    protected function arguments(JsonSchema $schema): array
    {
        return ['ref_id' => $this->refIdArgument($schema)];
    }

    public function handle(Request $request): Response|ResponseFactory
    {
        $owner = $this->targetOwner($request);
        $validated = $request->validate(['ref_id' => ['required', 'string', 'max:16']]);

        /** @var Note|null $note */
        $note = $this->find($owner, $validated['ref_id']);

        if (! $note) {
            return $this->notFound($validated['ref_id']);
        }

        Collab::flush($note);
        $note->refresh();

        $versions = $note->versions()->with('user:id,name')->get();
        $newest = $versions->first();
        $after = $newest ? NoteBlocks::changeCount(NoteBlocks::changes($newest->content, $note->content)) : 0;

        return Response::structured(array_filter([
            'ref_id' => $note->ref_id,
            'updated_at' => $note->updated_at?->toIso8601String(),
            // Saved since the newest version, within the minutes between them
            'unsaved' => $after > 0 || ($newest && $newest->title !== $note->title)
                ? ['at' => $note->updated_at?->toIso8601String(), 'by' => $note->editor?->name, 'blocks' => $after]
                : null,
            'versions' => $versions->map(fn (NoteVersion $version) => array_filter([
                ...$this->shownSave($version),
                'title' => $version->title !== $note->title ? $version->title : null,
                'pinned' => $version->pinned_at !== null ?: null,
                'label' => $version->label,
            ], fn ($value) => $value !== null))->values()->all(),
        ], fn ($value) => $value !== null));
    }
}
