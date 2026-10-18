<?php

namespace App\Mcp\Tools\Boards;

use App\Mcp\Tools\BoardTool;
use App\Models\Board\Board;
use Illuminate\Contracts\JsonSchema\JsonSchema;
use Laravel\Mcp\Request;
use Laravel\Mcp\Response;
use Laravel\Mcp\ResponseFactory;
use Laravel\Mcp\Server\Attributes\Description;

#[Description(<<<'TEXT'
Put a board back as it was in one of its versions (list-board-versions gives their ref_ids). The board as
it is now is kept as a version first, so a restore can itself be undone; whoever has it open sees it change.
TEXT)]
class RestoreBoardVersion extends BoardTool
{
    protected function arguments(JsonSchema $schema): array
    {
        return [
            'ref_id' => $this->refIdArgument($schema),
            'version' => $schema->string()->max(16)->description('The version\'s ref_id, from list-board-versions.')->required(),
        ];
    }

    public function handle(Request $request): Response|ResponseFactory
    {
        $owner = $this->targetOwner($request, changes: true);
        $validated = $request->validate([
            'ref_id' => ['required', 'string', 'max:16'],
            'version' => ['required', 'string', 'max:16'],
        ]);

        /** @var Board|null $board */
        $board = $this->find($owner, $validated['ref_id']);

        if (! $board) {
            return $this->notFound($validated['ref_id']);
        }

        $version = $board->versions()->where('ref_id', $validated['version'])->first();

        if (! $version) {
            return Response::error("This board has no version {$validated['version']}. list-board-versions lists them.");
        }

        $board->restoreTo($version);

        return Response::structured($this->answer($board->refresh(), [
            'restored' => $version->ref_id,
            'items' => count((array) ($board->content['items'] ?? [])),
            // What it was before, should the restore itself be undone
            'kept_first' => $board->versions()->value('ref_id'),
        ]));
    }
}
