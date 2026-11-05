<?php

namespace App\Mcp\Tools\Guide;

use App\Mcp\Tools\UserTool;
use App\Support\Guide\Guide;
use Illuminate\Contracts\JsonSchema\JsonSchema;
use Laravel\Mcp\Request;
use Laravel\Mcp\Response;
use Laravel\Mcp\ResponseFactory;
use Laravel\Mcp\Server\Attributes\Description;
use Laravel\Mcp\Server\Tools\Annotations\IsReadOnly;

#[IsReadOnly]
#[Description('Search the app\'s guide for how something is done: the pages that mention these words, with a line from each. get-guide-page reads one.')]
class SearchGuide extends UserTool
{
    private const SHOWN = 8;

    private const AROUND = 80;

    protected function arguments(JsonSchema $schema): array
    {
        return ['search' => $schema->string()->max(100)->required()];
    }

    public function handle(Request $request): ResponseFactory
    {
        $validated = $request->validate(['search' => ['required', 'string', 'max:100']]);
        $wanted = mb_strtolower(trim($validated['search']));
        $found = [];

        foreach (Guide::searchable() as $page) {
            $at = mb_stripos($page['words'], $wanted);
            $named = mb_stripos($page['title'], $wanted) !== false;

            if ($at !== false || $named) {
                $found[] = [
                    'slug' => $page['slug'],
                    'title' => $page['title'],
                    'in' => $page['in'],
                    'line' => $at === false ? null : trim(mb_substr($page['words'], max(0, $at - self::AROUND), self::AROUND * 2 + mb_strlen($wanted))),
                    'named' => $named,
                ];
            }
        }

        usort($found, fn (array $a, array $b) => $b['named'] <=> $a['named']);

        return Response::structured([
            'pages' => array_map(fn (array $page) => array_diff_key($page, ['named' => 1]), array_slice($found, 0, self::SHOWN)),
            'more' => max(0, count($found) - self::SHOWN),
        ]);
    }
}
