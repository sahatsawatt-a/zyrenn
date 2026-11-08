<?php

namespace App\Mcp\Tools\Things;

use App\Mcp\Tools\ThingTool;
use App\Support\Things\ThingMoves;
use App\Support\Things\ThingProblem;
use App\Support\Things\ThingTests;
use Illuminate\Contracts\JsonSchema\JsonSchema;
use Laravel\Mcp\Request;
use Laravel\Mcp\Response;
use Laravel\Mcp\ResponseFactory;
use Laravel\Mcp\Server\Attributes\Description;

#[Description('Stop all: every output of a thing back to rest at once, and any part test running on it stopped. Safe to send at any time.')]
class StopThing extends ThingTool
{
    protected function arguments(JsonSchema $schema): array
    {
        return [
            'ref_id' => $schema->string()->max(16)->required()->description('The thing, by ref_id (list-things).'),
        ];
    }

    public function handle(Request $request): Response|ResponseFactory
    {
        $owner = $this->targetOwner($request, changes: true);
        $validated = $request->validate(['ref_id' => ['required', 'string', 'max:16']]);
        $thing = $this->thing($owner, $validated['ref_id']);

        if ($thing === null) {
            return Response::error("Thing {$validated['ref_id']} was not found.");
        }

        try {
            ThingMoves::stopAll($thing);
        } catch (ThingProblem $problem) {
            return Response::error($problem->getMessage());
        }

        if (ThingTests::of($thing)['running'] !== null) {
            ThingTests::stop($thing);
        }

        return Response::structured(['ref_id' => $thing->ref_id, 'stopped' => true]);
    }
}
