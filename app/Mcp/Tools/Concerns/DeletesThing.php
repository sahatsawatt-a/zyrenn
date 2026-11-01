<?php

namespace App\Mcp\Tools\Concerns;

use Illuminate\Contracts\JsonSchema\JsonSchema;
use Illuminate\Database\Eloquent\Model;
use Laravel\Mcp\Request;
use Laravel\Mcp\Response;

/**
 * delete-note, delete-board, delete-workflow and the like: gone for good.
 */
trait DeletesThing
{
    /** What a kind does as one is deleted, before it is gone. */
    protected function deleting(Model $thing, Request $request): void {}

    protected function arguments(JsonSchema $schema): array
    {
        return ['ref_id' => $this->refIdArgument($schema)];
    }

    public function handle(Request $request): Response
    {
        $owner = $this->targetOwner($request, changes: true);
        $validated = $request->validate(['ref_id' => ['required', 'string', 'max:16']]);

        $thing = $this->find($owner, $validated['ref_id']);

        if (! $thing) {
            return $this->notFound($validated['ref_id']);
        }

        $this->deleting($thing, $request);
        $title = $thing->getAttribute('title') ?: 'Untitled';
        $thing->delete();

        return Response::text("Deleted {$this->noun()} {$validated['ref_id']} (\"{$title}\").");
    }
}
