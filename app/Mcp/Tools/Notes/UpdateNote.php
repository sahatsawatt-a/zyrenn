<?php

namespace App\Mcp\Tools\Notes;

use App\Mcp\Tools\NoteTool;
use App\Support\Live\Collab;
use App\Support\Markdown\TiptapMarkdown;
use App\Support\Note\PageLinks;
use Illuminate\Contracts\JsonSchema\JsonSchema;
use Laravel\Mcp\Request;
use Laravel\Mcp\Response;
use Laravel\Mcp\ResponseFactory;
use Laravel\Mcp\Server\Attributes\Description;
use Laravel\Mcp\Server\Tools\Annotations\IsIdempotent;

#[IsIdempotent]
#[Description('Change a note\'s title, folder or full-width layout, or its whole body. Only the fields you pass change. For part of the body, use edit-note instead: it sends only what changes and leaves alone anyone typing in it live. "markdown" replaces the whole body, written as create-note says; to add a picture, upload it with upload-file and paste the "markdown" line it returns. "base" (the "version" get-note gave, best, or an updated_at): if the note changed since, nothing is written, and the answer says what changed and the version to send to write anyway. A title that a [[link]] in another note was waiting for connects that link.')]
class UpdateNote extends NoteTool
{
    protected function arguments(JsonSchema $schema): array
    {
        return [
            'ref_id' => $this->refIdArgument($schema),
            'title' => $schema->string()->max(255)->description('New title.'),
            'markdown' => $schema->string()->description('New body as Markdown; replaces the existing content.'),
            'is_wide' => $schema->boolean()->description('Use the full-width page layout.'),
            'folder' => $this->folderArgument($schema, 'Move the note to this folder; folders that don\'t exist yet are created.'),
            'base' => $this->sinceArgument($schema, 'The note as you read it: if it changed since, nothing is written and what changed is answered instead.'),
        ];
    }

    public function handle(Request $request): Response|ResponseFactory
    {
        $user = $this->targetUser($request);
        $owner = $this->targetOwner($request, changes: true);

        $validated = $request->validate([
            'ref_id' => ['required', 'string', 'max:16'],
            'title' => ['sometimes', 'string', 'max:255'],
            'markdown' => ['sometimes', 'nullable', 'string', 'max:500000'],
            'is_wide' => ['sometimes', 'boolean'],
            'folder' => ['sometimes', 'nullable', 'string', 'max:1000'],
            'base' => ['nullable', 'string', 'max:40'],
        ]);

        $note = $this->find($owner, $validated['ref_id']);

        if (! $note) {
            return $this->notFound($validated['ref_id']);
        }

        // Checked against the note as everyone has it now
        if (filled($validated['base'] ?? null)) {
            Collab::flush($note);
            $note->refresh();

            if ($refused = $this->refusedSince($note, $validated['base'])) {
                return $refused;
            }
        }

        if (array_key_exists('title', $validated)) {
            $note->title = $validated['title'];
        }

        if (array_key_exists('markdown', $validated)) {
            $note->content = TiptapMarkdown::toDoc($validated['markdown'] ?? '');
        }

        if (array_key_exists('is_wide', $validated)) {
            $note->is_wide = $validated['is_wide'];
        }

        if (array_key_exists('folder', $validated)) {
            $note->folder_id = $this->ensureFolderAt($owner, $validated['folder'] ?? '', $user)?->id;
        }

        $note->save();

        return Response::structured($this->answer($note->refresh(), PageLinks::report($note->content)));
    }
}
