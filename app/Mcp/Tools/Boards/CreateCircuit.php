<?php

namespace App\Mcp\Tools\Boards;

use App\Http\Controllers\Board\CircuitController;
use App\Mcp\Tools\BoardTool;
use App\Models\Board\Board;
use App\Support\Board\BoardItemProblem;
use App\Support\Board\BoardItems;
use App\Support\Board\Breadboard;
use Illuminate\Contracts\JsonSchema\JsonSchema;
use Illuminate\Validation\Rule;
use Laravel\Mcp\Request;
use Laravel\Mcp\Response;
use Laravel\Mcp\ResponseFactory;
use Laravel\Mcp\Server\Attributes\Description;

#[Description(<<<'TEXT'
Create a circuit in the Circuits app: a breadboard wired and run, each part drawn as it looks, an
Arduino and its sketch. It is kept as a board, so get-board and update-board read and change its
items; get-circuit-bench runs it, and circuit-as-diagram reads it back as circuit text.

Either "start" -- "uno" (an Arduino Uno beside a half breadboard, the default), "breadboard" (the
breadboard alone) or "empty" -- or "circuit": a circuit written as text, as a note's ```circuit
block is, built on a breadboard the way a person wires one -- legs in the holes, jumpers between the
strips, the supply and ground along the rails:

  U1: arduino uno
  R1: 220
  D1: led red
  U1.D9 -- R1 -- D1.a
  D1.k -- U1.GND

Parts with nothing to stand for them on a breadboard are left out, and named in "left". The answer
gives each part's item id and name, for update-board and get-circuit-bench.
TEXT)]
class CreateCircuit extends BoardTool
{
    protected function arguments(JsonSchema $schema): array
    {
        return [
            'title' => $schema->string()->max(255)->description('The circuit\'s title. Left out, "Untitled circuit".'),
            'start' => $schema->string()->enum(CircuitController::STARTS)->description('What it starts with: "empty" (the default: nothing on it), "uno" (an Arduino Uno beside a half breadboard) or "breadboard". Not with "circuit".'),
            'circuit' => $this->circuitArgument($schema, 'A circuit written as text, built on a breadboard, as above.'),
        ];
    }

    public function handle(Request $request): Response|ResponseFactory
    {
        $user = $this->targetUser($request);
        $owner = $this->targetOwner($request, changes: true);

        $validated = $request->validate([
            'title' => ['nullable', 'string', 'max:255'],
            'start' => ['nullable', Rule::in(CircuitController::STARTS), 'prohibits:circuit'],
            'circuit' => ['nullable', 'string', 'max:'.self::MAX_CIRCUIT],
        ]);
        $left = [];

        try {
            if (filled($validated['circuit'] ?? null)) {
                ['items' => $items, 'left' => $left] = Breadboard::build($validated['circuit']);
                $items = BoardItems::fromSpec($items);
            } else {
                $items = CircuitController::start($validated['start'] ?? 'empty');
            }
        } catch (BoardItemProblem $problem) {
            return Response::error($problem->getMessage());
        }

        $board = (new Board)->ownedBy($owner, $user);
        $board->title = trim((string) ($validated['title'] ?? '')) ?: 'Untitled circuit';
        $board->kind = Board::CIRCUIT;
        $board->content = ['items' => $items];
        $board->save();

        return Response::structured($this->answer($board->refresh(), [
            // Each part, and the bench under them: the jumpers are only counted
            'parts' => array_values(array_map(
                fn (array $item) => ['id' => $item['id'], 'kind' => $item['kind'], ...(filled($item['symbol'] ?? null) ? ['symbol' => $item['symbol']] : []), 'text' => $item['text'] ?? ''],
                array_filter($items, fn (array $item) => $item['kind'] !== BoardItems::CONNECTOR),
            )),
            'wires' => count(array_filter($items, fn (array $item) => $item['kind'] === BoardItems::CONNECTOR)),
            ...($left === [] ? [] : ['left' => $left]),
        ]));
    }
}
