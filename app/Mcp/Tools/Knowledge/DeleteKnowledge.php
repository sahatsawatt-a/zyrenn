<?php

namespace App\Mcp\Tools\Knowledge;

use App\Mcp\Tools\KnowledgeTool;
use Illuminate\Contracts\JsonSchema\JsonSchema;
use Laravel\Mcp\Request;
use Laravel\Mcp\Response;
use Laravel\Mcp\Server\Attributes\Description;
use Laravel\Mcp\Server\Tools\Annotations\IsDestructive;

#[IsDestructive]
#[Description('Delete a knowledge base. What it read from stays; agents and workflow steps using it find nothing.')]
class DeleteKnowledge extends KnowledgeTool
{
    protected function arguments(JsonSchema $schema): array
    {
        return ['ref_id' => $schema->string()->max(16)->required()];
    }

    public function handle(Request $request): Response
    {
        $owner = $this->targetOwner($request, changes: true);
        $validated = $request->validate(['ref_id' => ['required', 'string', 'max:16']]);
        $base = $this->base($owner, $validated['ref_id']);

        if ($base === null) {
            return Response::error("Knowledge base {$validated['ref_id']} was not found.");
        }

        $base->delete();

        return Response::text("Deleted knowledge base {$validated['ref_id']} (\"{$base->title}\").");
    }
}
