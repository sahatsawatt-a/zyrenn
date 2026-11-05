<?php

namespace App\Mcp\Tools\Agents;

use App\Mcp\Tools\AgentTool;
use Illuminate\Contracts\JsonSchema\JsonSchema;
use Laravel\Mcp\Request;
use Laravel\Mcp\Response;
use Laravel\Mcp\Server\Attributes\Description;
use Laravel\Mcp\Server\Tools\Annotations\IsDestructive;

#[IsDestructive]
#[Description('Delete an agent and its versions.')]
class DeleteAgent extends AgentTool
{
    protected function arguments(JsonSchema $schema): array
    {
        return ['ref_id' => $schema->string()->max(16)->required()];
    }

    public function handle(Request $request): Response
    {
        $owner = $this->targetOwner($request, changes: true);
        $validated = $request->validate(['ref_id' => ['required', 'string', 'max:16']]);
        $agent = $this->agent($owner, $validated['ref_id']);

        if ($agent === null) {
            return Response::error("Agent {$validated['ref_id']} was not found.");
        }

        $agent->delete();

        return Response::text("Deleted agent {$validated['ref_id']} (\"{$agent->name}\").");
    }
}
