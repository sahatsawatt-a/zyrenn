<?php

namespace App\Mcp\Tools\Knowledge;

use App\Jobs\ReadKnowledge;
use App\Mcp\Tools\KnowledgeTool;
use App\Models\Knowledge\KnowledgeBase;
use App\Support\Knowledge\Sources;
use Illuminate\Contracts\JsonSchema\JsonSchema;
use Illuminate\Validation\Rule;
use Laravel\Mcp\Request;
use Laravel\Mcp\Response;
use Laravel\Mcp\ResponseFactory;
use Laravel\Mcp\Server\Attributes\Description;

#[Description('Make a knowledge base, or with "ref_id" change one, sending only what changes. It reads its sources again when they change, and every hour. Its passages need an AI connection that makes embeddings: see list-connections.')]
class SaveKnowledge extends KnowledgeTool
{
    protected function arguments(JsonSchema $schema): array
    {
        return [
            'ref_id' => $schema->string()->max(16)->description('The one to change; left out, a new one.'),
            'title' => $schema->string()->max(120),
            'sources' => $schema->array()->max(KnowledgeBase::MOST_SOURCES)->items($schema->object([
                'kind' => $schema->string()->enum(KnowledgeBase::KINDS)->required(),
                'ref' => $schema->string()->max(255)->description('A folder\'s path for notes or drive ("" for all of them), a table\'s ref_id.')->required(),
            ]))->description('What it reads. A new one reads every note unless told otherwise.'),
            'connection' => $schema->string()->max(16)->description('The AI connection\'s ref_id.'),
            'embed_model' => $schema->string()->max(120)->description('The model that makes its embeddings.'),
        ];
    }

    public function handle(Request $request): Response|ResponseFactory
    {
        $owner = $this->targetOwner($request, changes: true);
        $validated = $request->validate([
            'ref_id' => ['nullable', 'string', 'max:16'],
            'title' => [filled($request->get('ref_id')) ? 'sometimes' : 'required', 'string', 'max:120'],
            'sources' => ['sometimes', 'array', 'max:'.KnowledgeBase::MOST_SOURCES],
            'sources.*.kind' => ['required', Rule::in(KnowledgeBase::KINDS)],
            'sources.*.ref' => ['present', 'nullable', 'string', 'max:255'],
            'connection' => ['sometimes', 'nullable', 'string', 'max:16'],
            'embed_model' => ['sometimes', 'nullable', 'string', 'max:120'],
        ]);

        $base = filled($validated['ref_id'] ?? null)
            ? $this->base($owner, $validated['ref_id'])
            : (new KnowledgeBase(['sources' => [['kind' => 'notes', 'ref' => '']]]))->ownedBy($owner, $this->targetUser($request));

        if ($base === null) {
            return Response::error("Knowledge base {$validated['ref_id']} was not found.");
        }

        if (array_key_exists('title', $validated)) {
            $base->title = trim($validated['title']);
        }

        if (array_key_exists('sources', $validated)) {
            $base->sources = Sources::given($owner, $validated['sources']);
        }

        if (array_key_exists('connection', $validated)) {
            $connection = $validated['connection'] === null ? null : $owner->connections()->ai()->where('ref_id', $validated['connection'])->value('id');

            if ($validated['connection'] !== null && $connection === null) {
                return Response::error("{$validated['connection']} is not an AI connection here: see list-connections.");
            }

            $base->connection_id = $connection;
        }

        if (array_key_exists('embed_model', $validated)) {
            $base->embed_model = filled($validated['embed_model']) ? trim($validated['embed_model']) : null;
        }

        $read = ! $base->exists || $base->isDirty(['sources', 'connection_id', 'embed_model']);

        if ($read) {
            $base->state = KnowledgeBase::READING;
        }

        $base->save();

        if ($read) {
            ReadKnowledge::dispatch($base->id);
        }

        return Response::structured($this->described($base->fresh('connection') ?? $base));
    }
}
