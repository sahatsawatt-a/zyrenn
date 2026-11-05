<?php

namespace App\Mcp\Tools\Agents;

use App\Mcp\Tools\AgentTool;
use App\Support\Agents\AgentRunner;
use App\Support\Ai\AiFailed;
use Illuminate\Contracts\JsonSchema\JsonSchema;
use Laravel\Mcp\Request;
use Laravel\Mcp\Response;
use Laravel\Mcp\ResponseFactory;
use Laravel\Mcp\Server\Attributes\Description;
use Laravel\Mcp\Server\Tools\Annotations\IsReadOnly;

#[IsReadOnly]
#[Description('Try an agent: ask it something and read how it answers. It looks things up with its tools and changes nothing.')]
class AskAgent extends AgentTool
{
    protected function arguments(JsonSchema $schema): array
    {
        return [
            'ref_id' => $schema->string()->max(16)->required(),
            'message' => $schema->string()->max(2000)->required(),
            'version' => $schema->integer()->min(1)->description('An earlier version to ask; the latest unless said.'),
        ];
    }

    public function handle(Request $request): Response|ResponseFactory
    {
        $validated = $request->validate([
            'ref_id' => ['required', 'string', 'max:16'],
            'message' => ['required', 'string', 'max:2000'],
            'version' => ['nullable', 'integer', 'min:1'],
        ]);
        $agent = $this->agent($this->targetOwner($request), $validated['ref_id']);

        if ($agent === null) {
            return Response::error("Agent {$validated['ref_id']} was not found.");
        }

        try {
            return Response::structured(app(AgentRunner::class)->ask($agent, $validated['version'] ?? null, $validated['message'], for: $this->targetUser($request), changes: false));
        } catch (AiFailed $e) {
            return Response::error($e->getMessage());
        }
    }
}
