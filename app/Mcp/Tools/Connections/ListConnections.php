<?php

namespace App\Mcp\Tools\Connections;

use App\Mcp\Tools\SpaceTool;
use App\Models\Connection;
use Illuminate\Contracts\JsonSchema\JsonSchema;
use Laravel\Mcp\Request;
use Laravel\Mcp\Response;
use Laravel\Mcp\ResponseFactory;
use Laravel\Mcp\Server\Attributes\Description;
use Laravel\Mcp\Server\Tools\Annotations\IsReadOnly;

#[IsReadOnly]
#[Description('List the connections to outside services: each one\'s ref_id, name, service and whether it is an AI, for a workflow step, a knowledge base or an agent to use. Never a key or a password.')]
class ListConnections extends SpaceTool
{
    protected function arguments(JsonSchema $schema): array
    {
        return [
            'ai' => $schema->boolean()->description('true: only those an AI can be reached through.'),
        ];
    }

    public function handle(Request $request): ResponseFactory
    {
        $owner = $this->targetOwner($request);
        $connections = $owner->connections()
            ->when($request->boolean('ai'), fn ($query) => $query->ai())
            ->orderBy('name')
            ->get();

        return Response::structured([
            'connections' => $connections->map(fn (Connection $connection) => [
                ...$connection->only(['ref_id', 'name', 'service']),
                'ai' => $connection->isAi(),
            ])->values()->all(),
        ]);
    }
}
