<?php

namespace App\Mcp\Tools\Guide;

use App\Mcp\Tools\UserTool;
use App\Support\Guide\Guide;
use App\Support\Markdown\TiptapMarkdown;
use Illuminate\Contracts\JsonSchema\JsonSchema;
use Laravel\Mcp\Request;
use Laravel\Mcp\Response;
use Laravel\Mcp\Server\Attributes\Description;
use Laravel\Mcp\Server\Tools\Annotations\IsReadOnly;

#[IsReadOnly]
#[Description('Read a page of the app\'s guide as Markdown, by its slug from search-guide, e.g. "boards/connectors".')]
class GetGuidePage extends UserTool
{
    protected function arguments(JsonSchema $schema): array
    {
        return ['slug' => $schema->string()->max(120)->required()];
    }

    public function handle(Request $request): Response
    {
        $validated = $request->validate(['slug' => ['required', 'string', 'max:120', 'regex:/^[a-z0-9-]+(\/[a-z0-9-]+)?$/']]);
        $page = Guide::topic($validated['slug']);

        return $page === null
            ? Response::error("The guide has no page \"{$validated['slug']}\": search-guide finds them.")
            : Response::text(TiptapMarkdown::toMarkdown($page['doc']));
    }
}
