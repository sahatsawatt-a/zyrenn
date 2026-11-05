<?php

namespace App\Mcp\Tools\Agents;

use App\Mcp\Tools\AgentTool;
use App\Models\Agent\Agent;
use App\Support\Agents\Presets;
use Illuminate\Contracts\JsonSchema\JsonSchema;
use Laravel\Mcp\Request;
use Laravel\Mcp\Response;
use Laravel\Mcp\ResponseFactory;
use Laravel\Mcp\Server\Attributes\Description;
use Laravel\Mcp\Server\Tools\Annotations\IsReadOnly;

#[IsReadOnly]
#[Description('List the agents, without their instructions (get-agent has those), and the presets a new one can start from.')]
class ListAgents extends AgentTool
{
    protected function arguments(JsonSchema $schema): array
    {
        return [];
    }

    public function handle(Request $request): ResponseFactory
    {
        $agents = Agent::query()->of($this->targetOwner($request))->with(['connection:id,ref_id', 'knowledgeBase:id,ref_id'])->orderBy('name')->get();

        return Response::structured([
            'agents' => $agents->map(fn (Agent $agent) => $this->described($agent))->values()->all(),
            'presets' => array_keys(Presets::all()),
        ]);
    }
}
