<?php

namespace App\Mcp\Tools\Boards;

use App\Mcp\Tools\BoardTool;
use App\Models\Board\Board;
use App\Support\Board\BoardItemProblem;
use App\Support\Board\Breadboard;
use App\Support\Live\Collab;
use Illuminate\Contracts\JsonSchema\JsonSchema;
use Laravel\Mcp\Request;
use Laravel\Mcp\Response;
use Laravel\Mcp\ResponseFactory;
use Laravel\Mcp\Server\Attributes\Description;
use Laravel\Mcp\Server\Tools\Annotations\IsReadOnly;

#[IsReadOnly]
#[Description(<<<'TEXT'
A circuit's breadboard read back as circuit text: each part as its symbol -- a resistor's zigzag, not
its bands -- and what joins them as wires, the holes, strips and rails they share being only how they
were joined. Ready for a note's ```circuit block, or create-board's "circuit", to draw it as a
diagram; or create-circuit's "circuit", to build it again.
TEXT)]
class CircuitAsDiagram extends BoardTool
{
    protected function arguments(JsonSchema $schema): array
    {
        return [
            'ref_id' => $this->refIdArgument($schema),
        ];
    }

    public function handle(Request $request): Response|ResponseFactory
    {
        $owner = $this->targetOwner($request);

        $validated = $request->validate([
            'ref_id' => ['required', 'string', 'max:16'],
        ]);

        /** @var Board|null $board */
        $board = $this->find($owner, $validated['ref_id']);

        if (! $board) {
            return $this->notFound($validated['ref_id']);
        }

        // Open and being wired: read what everyone has built
        Collab::flush($board);
        $board->refresh();

        try {
            $text = Breadboard::diagram(array_values(array_filter($board->content['items'] ?? [], 'is_array')));
        } catch (BoardItemProblem $problem) {
            return Response::error($problem->getMessage());
        }

        if (trim($text) === '') {
            return Response::error('There is no circuit on it to read: no breadboard parts.');
        }

        return Response::structured([...$this->summary($board), 'circuit' => $text]);
    }
}
