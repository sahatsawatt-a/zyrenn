<?php

namespace App\Mcp\Tools\Things;

use App\Mcp\Tools\ThingTool;
use App\Support\Things\ThingMoves;
use App\Support\Things\ThingProblem;
use Illuminate\Contracts\JsonSchema\JsonSchema;
use Laravel\Mcp\Request;
use Laravel\Mcp\Response;
use Laravel\Mcp\ResponseFactory;
use Laravel\Mcp\Server\Attributes\Description;

#[Description(<<<'TEXT'
Move one of a thing's outputs (get-thing: its parts that move) for a while, then it goes back to rest
by itself: a 180° servo to an angle 0-180, a 360° servo or a motor at a speed -1 to 1 (0 stopped), a
relay, LED or output on (1) or off (0) -- or 0 to 1 with PWM. "for" is 1, 3, 5 or 10 s (3 unless
said), never past the part's own longest. Moves real hardware: only when the person has said it is
clear. stop-thing rests everything.
TEXT)]
class MoveThing extends ThingTool
{
    protected function arguments(JsonSchema $schema): array
    {
        return [
            'ref_id' => $schema->string()->max(16)->required()->description('The thing, by ref_id (list-things).'),
            'part' => $schema->string()->max(24)->required()->description('The output, by its part\'s name.'),
            'value' => $schema->number()->required()->description('Where to: an angle, a speed -1 to 1, or 0/1.'),
            'for' => $schema->integer()->enum(ThingMoves::FOR)->description('How long, s, then back to rest. 3 unless said.'),
        ];
    }

    public function handle(Request $request): Response|ResponseFactory
    {
        $owner = $this->targetOwner($request, changes: true);
        $validated = $request->validate([
            'ref_id' => ['required', 'string', 'max:16'],
            'part' => ['required', 'string', 'max:24'],
            'value' => ['required', 'numeric'],
            'for' => ['sometimes', 'integer'],
        ]);
        $thing = $this->thing($owner, $validated['ref_id']);

        if ($thing === null) {
            return Response::error("Thing {$validated['ref_id']} was not found.");
        }

        try {
            return Response::structured(['ref_id' => $thing->ref_id, 'sent' => ThingMoves::move($thing, $validated['part'], $validated['value'], $validated['for'] ?? null), 'online' => $thing->online]);
        } catch (ThingProblem $problem) {
            return Response::error($problem->getMessage());
        }
    }
}
