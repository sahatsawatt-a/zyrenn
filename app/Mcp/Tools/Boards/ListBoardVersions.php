<?php

namespace App\Mcp\Tools\Boards;

use App\Mcp\Tools\BoardTool;
use App\Models\Board\BoardVersion;
use Illuminate\Contracts\JsonSchema\JsonSchema;
use Laravel\Mcp\Request;
use Laravel\Mcp\Response;
use Laravel\Mcp\ResponseFactory;
use Laravel\Mcp\Server\Attributes\Description;
use Laravel\Mcp\Server\Tools\Annotations\IsReadOnly;

#[IsReadOnly]
#[Description(<<<'TEXT'
A board's history, newest first: versions taken as it was edited, those pinned to keep, and those kept
before a save took a lot away at once -- many items, a frame, or every animation -- each with "reason"
saying what went. restore-board-version puts one back.
TEXT)]
class ListBoardVersions extends BoardTool
{
    protected function arguments(JsonSchema $schema): array
    {
        return ['ref_id' => $this->refIdArgument($schema)];
    }

    public function handle(Request $request): Response|ResponseFactory
    {
        $board = $this->asked($request);

        if ($board instanceof Response) {
            return $board;
        }

        return Response::structured([
            'ref_id' => $board->ref_id,
            'versions' => $board->versions->map(fn (BoardVersion $version) => $version->shown())->values()->all(),
        ]);
    }
}
