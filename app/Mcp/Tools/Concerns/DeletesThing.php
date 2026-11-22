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
        $thing = $this->asked($request, changes: true);

        if ($thing instanceof Response) {
            return $thing;
        }

        $this->deleting($thing, $request);
        $title = $thing->getAttribute('title') ?: 'Untitled';
        $thing->delete();

        return Response::text("Deleted {$this->noun()} {$thing->getAttribute('ref_id')} (\"{$title}\").");
    }
}
