<?php

namespace App\Mcp\Tools\Graphics;

use App\Mcp\Tools\GraphicTool;
use Illuminate\Contracts\JsonSchema\JsonSchema;
use Laravel\Mcp\Request;
use Laravel\Mcp\Response;
use Laravel\Mcp\ResponseFactory;
use Laravel\Mcp\Server\Attributes\Description;
use Laravel\Mcp\Server\Tools\Annotations\IsReadOnly;

#[IsReadOnly]
#[Description('List graphics -- the Media app\'s designs: posts, stories, posters, cards, each of pages with layers -- most recently edited first, and the space\'s brand kit (its colours, fonts and logos) when it has one: make designs in it. (3D parts are list-designs; whiteboards and slides are boards.)')]
class ListGraphics extends GraphicTool
{
    protected function arguments(JsonSchema $schema): array
    {
        return [
            'search' => $schema->string()->max(255)->description('Only those with this in their name.'),
            'limit' => $schema->integer()->min(1)->max(100)->default(25),
        ];
    }

    public function handle(Request $request): Response|ResponseFactory
    {
        $owner = $this->targetOwner($request);
        $validated = $request->validate([
            'search' => ['nullable', 'string', 'max:255'],
            'limit' => ['nullable', 'integer', 'min:1', 'max:100'],
        ]);

        $graphics = $owner->graphics()
            ->when($validated['search'] ?? null, fn ($query, string $search) => $query->whereLike('name', "%{$search}%"))
            ->with('project:id,ref_id')
            ->latest('updated_at')->orderByDesc('id')
            ->limit($validated['limit'] ?? 25)
            ->get();
        $brand = $this->brand($owner);

        return Response::structured([
            'graphics' => $graphics->map($this->summary(...))->all(),
            ...$brand === null ? [] : ['brand' => $brand],
        ]);
    }
}
