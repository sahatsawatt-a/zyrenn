<?php

namespace App\Mcp\Tools\Agents;

use App\Mcp\Tools\AgentTool;
use Illuminate\Contracts\JsonSchema\JsonSchema;
use Laravel\Mcp\Request;
use Laravel\Mcp\Response;
use Laravel\Mcp\ResponseFactory;
use Laravel\Mcp\Server\Attributes\Description;
use Laravel\Mcp\Server\Tools\Annotations\IsReadOnly;

#[IsReadOnly]
#[Description('Read one agent: its instructions, model, knowledge base and tools.')]
class GetAgent extends AgentTool
{
    protected function arguments(JsonSchema $schema): array
    {
        return ['ref_id' => $schema->string()->max(16)->required()];
    }

    public function handle(Request $request): Response|ResponseFactory
    {
        $validated = $request->validate(['ref_id' => ['required', 'string', 'max:16']]);
        $agent = $this->agent($this->targetOwner($request), $validated['ref_id']);

        return $agent === null
            ? Response::error("Agent {$validated['ref_id']} was not found.")
            : Response::structured($this->described($agent, whole: true));
    }
}
