<?php

namespace App\Mcp\Tools\Knowledge;

use App\Mcp\Tools\KnowledgeTool;
use App\Support\Knowledge\Knowledge;
use App\Support\Ai\AiFailed;
use Illuminate\Contracts\JsonSchema\JsonSchema;
use Laravel\Mcp\Request;
use Laravel\Mcp\Response;
use Laravel\Mcp\ResponseFactory;
use Laravel\Mcp\Server\Attributes\Description;
use Laravel\Mcp\Server\Tools\Annotations\IsReadOnly;

#[IsReadOnly]
#[Description('Ask a knowledge base a question: the passages that best answer it, each with where it came from. Cheaper than reading the notes it was made from.')]
class SearchKnowledge extends KnowledgeTool
{
    protected function arguments(JsonSchema $schema): array
    {
        return [
            'ref_id' => $schema->string()->max(16)->required(),
            'question' => $schema->string()->max(500)->required(),
            'most' => $schema->integer()->min(1)->max(20)->description('How many passages; 5 unless said.'),
        ];
    }

    public function handle(Request $request): Response|ResponseFactory
    {
        $owner = $this->targetOwner($request);
        $validated = $request->validate([
            'ref_id' => ['required', 'string', 'max:16'],
            'question' => ['required', 'string', 'max:500'],
            'most' => ['nullable', 'integer', 'min:1', 'max:20'],
        ]);
        $base = $this->base($owner, $validated['ref_id']);

        if ($base === null) {
            return Response::error("Knowledge base {$validated['ref_id']} was not found.");
        }

        try {
            return Response::structured(['found' => app(Knowledge::class)->find($base, $validated['question'], $validated['most'] ?? 5)]);
        } catch (AiFailed $e) {
            return Response::error($e->getMessage());
        }
    }
}
