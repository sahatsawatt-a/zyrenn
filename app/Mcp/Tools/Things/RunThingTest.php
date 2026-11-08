<?php

namespace App\Mcp\Tools\Things;

use App\Http\Controllers\Thing\ThingTestController;
use App\Mcp\Tools\ThingTool;
use App\Support\Things\ThingProblem;
use App\Support\Things\ThingTests;
use Illuminate\Contracts\JsonSchema\JsonSchema;
use Laravel\Mcp\Request;
use Laravel\Mcp\Response;
use Laravel\Mcp\ResponseFactory;
use Laravel\Mcp\Server\Attributes\Description;

#[Description(<<<'TEXT'
Test a thing's parts, guided (get-thing for its parts): one ("part"), or all of them one after another
(left out). Each test asks the person at the bench to do something and checks what the thing then
says -- a knob turned end to end, a soil sensor dry then in water (kept as its calibration), a
DHT22's reading within 5 s, a hand at 10 cm then 30 cm over an HC-SR04, a button pressed -- or
has the board move an output itself, time-limited and back at rest: a servo to 45° then 135°, a
relay on 2 s, a pump 3 s. Moving a part needs "ready": true -- it is clear of hands, and with water
its outlet is in a pot or cup; ask the person first. Waits for the result unless "wait" is false
(then get-thing-tests): passed, or failed with its likely cause. The thing must be on.
TEXT)]
class RunThingTest extends ThingTool
{
    /** The longest it waits for the tests to end, s. */
    private const MOST_WAIT = 150;

    protected function arguments(JsonSchema $schema): array
    {
        return [
            'ref_id' => $schema->string()->max(16)->required()->description('The thing, by ref_id (list-things).'),
            'part' => $schema->string()->max(24)->description('The part to test, by name; all of them when left out.'),
            'ready' => $schema->boolean()->description('Whatever a test moves is clear (and a pump\'s outlet in a pot): needed to move one.'),
            'wait' => $schema->boolean()->description('Wait for the results (true when left out).'),
        ];
    }

    public function handle(Request $request): Response|ResponseFactory
    {
        $owner = $this->targetOwner($request, changes: true);
        $validated = $request->validate([
            'ref_id' => ['required', 'string', 'max:16'],
            'part' => ['sometimes', 'string', 'max:24'],
            'ready' => ['sometimes', 'boolean'],
            'wait' => ['sometimes', 'boolean'],
        ]);
        $thing = $this->thing($owner, $validated['ref_id']);

        if ($thing === null) {
            return Response::error("Thing {$validated['ref_id']} was not found.");
        }

        try {
            $begun = ThingTests::start($thing, isset($validated['part']) ? [$validated['part']] : [], $this->targetUser($request), (bool) ($validated['ready'] ?? false));
        } catch (ThingProblem $problem) {
            return Response::error($problem->getMessage());
        }

        $until = microtime(true) + self::MOST_WAIT;

        while (($validated['wait'] ?? true) && microtime(true) < $until && ThingTests::of($thing->refresh())['running'] !== null) {
            usleep(300_000);
        }

        $shown = ThingTestController::shown($thing->refresh());
        $mine = array_values(array_filter($shown['runs'], fn (array $run) => ($run['started_at'] ?? '') >= $begun['started_at']));

        return Response::structured([
            'ref_id' => $thing->ref_id,
            'done' => $shown['running'] === null,
            'results' => array_map(fn (array $run) => array_intersect_key($run, array_flip(['part', 'state', 'said', 'values', 'started_at', 'ended_at'])), array_reverse($mine)),
            'running' => $shown['running'],
            'next' => $shown['next'],
        ]);
    }
}
