<?php

namespace App\Mcp\Tools\Knowledge;

use App\Mcp\Tools\KnowledgeTool;
use App\Models\Knowledge\KnowledgeBase;
use Illuminate\Contracts\JsonSchema\JsonSchema;
use Laravel\Mcp\Request;
use Laravel\Mcp\Response;
use Laravel\Mcp\ResponseFactory;
use Laravel\Mcp\Server\Attributes\Description;
use Laravel\Mcp\Server\Tools\Annotations\IsReadOnly;

#[IsReadOnly]
#[Description('List the knowledge bases: what an AI answers from. Each has its ref_id, what it reads, how far it has got and how many passages it holds.')]
class ListKnowledge extends KnowledgeTool
{
    protected function arguments(JsonSchema $schema): array
    {
        return [];
    }

    public function handle(Request $request): ResponseFactory
    {
        $bases = KnowledgeBase::query()->of($this->targetOwner($request))->with('connection:id,ref_id')->orderBy('title')->get();

        return Response::structured(['knowledge' => $bases->map(fn (KnowledgeBase $base) => $this->described($base))->values()->all()]);
    }
}
