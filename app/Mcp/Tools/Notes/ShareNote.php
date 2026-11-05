<?php

namespace App\Mcp\Tools\Notes;

use App\Mcp\Tools\NoteTool;
use App\Models\Note\Note;
use Illuminate\Contracts\JsonSchema\JsonSchema;
use Illuminate\Support\Str;
use Laravel\Mcp\Request;
use Laravel\Mcp\Response;
use Laravel\Mcp\ResponseFactory;
use Laravel\Mcp\Server\Attributes\Description;

#[Description('Turn a note\'s public link on or off. On, anyone with the link can read the note and the pictures in it, with no account. Off, the link stops working. Only do this when the user asked for it.')]
class ShareNote extends NoteTool
{
    protected function arguments(JsonSchema $schema): array
    {
        return [
            'ref_id' => $this->refIdArgument($schema),
            'shared' => $schema->boolean()->description('true for a link, false to take it away.')->required(),
        ];
    }

    public function handle(Request $request): Response|ResponseFactory
    {
        $validated = $request->validate(['ref_id' => ['required', 'string', 'max:16'], 'shared' => ['required', 'boolean']]);

        /** @var Note|null $note */
        $note = $this->find($this->targetOwner($request, changes: true), $validated['ref_id']);

        if (! $note) {
            return $this->notFound($validated['ref_id']);
        }

        if (! $validated['shared']) {
            $note->forceFill(['share_token' => null, 'shared_at' => null])->saveQuietly();
        } elseif ($note->share_token === null) {
            $note->forceFill(['share_token' => Str::random(40), 'shared_at' => now()])->saveQuietly();
        }

        return Response::structured(['ref_id' => $note->ref_id, 'shared' => $validated['shared'], 'url' => $note->shareUrl()]);
    }
}
