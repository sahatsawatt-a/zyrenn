<?php

namespace App\Mcp\Tools;

use App\Models\Agent\Agent;
use App\Models\Owner;

/**
 * An agent: a model with the instructions it answers by and the knowledge it
 * answers from. Every change is kept as a version.
 */
abstract class AgentTool extends SpaceTool
{
    protected function agent(Owner $owner, string $refId): ?Agent
    {
        return Agent::query()->of($owner)->where('ref_id', $refId)->first();
    }

    /**
     * @return array<string, mixed>
     */
    protected function described(Agent $agent, bool $whole = false): array
    {
        return [
            ...$agent->only(['ref_id', 'name', 'model', 'version']),
            'connection' => $agent->connection?->ref_id,
            'knowledge' => $agent->knowledgeBase?->ref_id,
            'tools' => array_map(fn (array $tool) => $tool['name'], $agent->tools ?? []),
            ...($whole ? ['instructions' => $agent->instructions] : []),
        ];
    }
}
