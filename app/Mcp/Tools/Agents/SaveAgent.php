<?php

namespace App\Mcp\Tools\Agents;

use App\Mcp\Tools\AgentTool;
use App\Models\Agent\Agent;
use App\Models\Knowledge\KnowledgeBase;
use App\Support\Agents\Presets;
use Illuminate\Contracts\JsonSchema\JsonSchema;
use Illuminate\Validation\Rule;
use Laravel\Mcp\Request;
use Laravel\Mcp\Response;
use Laravel\Mcp\ResponseFactory;
use Laravel\Mcp\Server\Attributes\Description;

#[Description('Make an agent, from a preset or its own instructions, or with "ref_id" change one, sending only what changes. Each change is kept as a version. Its tools are chosen on its page.')]
class SaveAgent extends AgentTool
{
    protected function arguments(JsonSchema $schema): array
    {
        return [
            'ref_id' => $schema->string()->max(16)->description('The one to change; left out, a new one.'),
            'name' => $schema->string()->max(80),
            'preset' => $schema->string()->enum(array_keys(Presets::all()))->description('For a new one: what it starts from.'),
            'instructions' => $schema->string()->max(Agent::MAX_INSTRUCTIONS),
            'connection' => $schema->string()->max(16)->description('The AI connection\'s ref_id: see list-connections.'),
            'model' => $schema->string()->max(160),
            'knowledge' => $schema->string()->max(16)->description('The knowledge base\'s ref_id: see list-knowledge.'),
            'note' => $schema->string()->max(200)->description('What this change is, for its history.'),
        ];
    }

    public function handle(Request $request): Response|ResponseFactory
    {
        $owner = $this->targetOwner($request, changes: true);
        $user = $this->targetUser($request);
        $validated = $request->validate([
            'ref_id' => ['nullable', 'string', 'max:16'],
            'name' => ['sometimes', 'string', 'max:80'],
            'preset' => ['nullable', Rule::in(array_keys(Presets::all()))],
            'instructions' => ['sometimes', 'nullable', 'string', 'max:'.Agent::MAX_INSTRUCTIONS],
            'connection' => ['sometimes', 'nullable', 'string', 'max:16'],
            'model' => ['sometimes', 'nullable', 'string', 'max:160'],
            'knowledge' => ['sometimes', 'nullable', 'string', 'max:16'],
            'note' => ['nullable', 'string', 'max:200'],
        ]);
        $changes = [];

        if (filled($validated['ref_id'] ?? null)) {
            $agent = $this->agent($owner, $validated['ref_id']);

            if ($agent === null) {
                return Response::error("Agent {$validated['ref_id']} was not found.");
            }
        } else {
            $preset = isset($validated['preset']) ? Presets::all()[$validated['preset']] : null;
            $name = trim((string) ($validated['name'] ?? $preset['name'] ?? ''));

            if ($name === '') {
                return Response::error('A new agent needs a "name" or a "preset".');
            }

            // As one made on its page: through the AI connection and knowledge base made last
            $connection = $owner->connections()->ai()->latest('id')->first();
            $agent = (new Agent(['name' => $name]))->ownedBy($owner, $user);
            $agent->save();
            $changes = [
                'connection_id' => $connection?->id,
                'model' => $connection?->setting('default_model'),
                'instructions' => $preset['instructions'] ?? '',
                'knowledge_base_id' => KnowledgeBase::query()->of($owner)->latest('id')->value('id'),
            ];
        }

        if (isset($validated['name']) && trim($validated['name']) !== '') {
            $agent->update(['name' => trim($validated['name'])]);
        }

        if (array_key_exists('connection', $validated)) {
            $changes['connection_id'] = $validated['connection'] === null ? null : $owner->connections()->ai()->where('ref_id', $validated['connection'])->value('id');

            if ($validated['connection'] !== null && $changes['connection_id'] === null) {
                return Response::error("{$validated['connection']} is not an AI connection here: see list-connections.");
            }
        }

        if (array_key_exists('model', $validated)) {
            $changes['model'] = filled($validated['model']) ? trim($validated['model']) : null;
        }

        if (array_key_exists('instructions', $validated)) {
            $changes['instructions'] = (string) $validated['instructions'];
        }

        if (array_key_exists('knowledge', $validated)) {
            $changes['knowledge_base_id'] = $validated['knowledge'] === null ? null : KnowledgeBase::query()->of($owner)->where('ref_id', $validated['knowledge'])->value('id');

            if ($validated['knowledge'] !== null && $changes['knowledge_base_id'] === null) {
                return Response::error("{$validated['knowledge']} is not a knowledge base here: see list-knowledge.");
            }
        }

        if ($changes !== []) {
            $agent->change($changes, $user, $validated['note'] ?? null);
        }

        return Response::structured($this->described($agent->fresh(['connection', 'knowledgeBase']) ?? $agent));
    }
}
