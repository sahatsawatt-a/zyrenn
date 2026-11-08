<?php

namespace App\Mcp\Tools\Things;

use App\Mcp\Tools\ThingTool;
use App\Support\Things\Network;
use App\Support\Things\ThingProblem;
use App\Support\Things\ThingProgram;
use App\Support\Things\ThingSketch;
use Illuminate\Contracts\JsonSchema\JsonSchema;
use Laravel\Mcp\Request;
use Laravel\Mcp\Response;
use Laravel\Mcp\ResponseFactory;
use Laravel\Mcp\Server\Attributes\Description;

#[Description(<<<'TEXT'
Change a thing's program (get-thing-sketch). Made from its parts, an expert's own code goes in its
places -- "own": {"setup": "  pinMode(2, OUTPUT);\n", "loop": "...", "includes", "globals", "told"
(in act(), with the message it was told as "message")} -- each replacing what was there ("" empties
one), kept when the sketch is made again from its parts. Or "sketch": the whole sketch as
get-thing-sketch showed it, edited: only what is between its "your own" marks may change, unless
"as_own": true keeps it as a sketch of the expert's own. "whole": a sketch of one's own in place of the
made one (keep the link: log in as {{THING_REF}} with {{THING_SECRET}}, each filled in for it; say
{"sensors": {...}, "joints": {...}} on things/<ref>/out; hear {"set", "for"}, {"stop"}, {"test"} on
things/<ref>/in, every move ending at rest by itself), or null to go back to the one made from its
parts. "libraries": what it uses beyond the compiler's own (ESP32Servo, DHT sensor library, Adafruit
Unified Sensor, PubSubClient, ArduinoJson, Servo), from the Arduino library list. Then compile-thing.
TEXT)]
class UpdateThingSketch extends ThingTool
{
    protected function arguments(JsonSchema $schema): array
    {
        return [
            'ref_id' => $schema->string()->max(16)->required()->description('The thing, by ref_id (list-things).'),
            'own' => $schema->object()->description('The expert\'s code by place: "includes", "globals", "setup", "loop", "told". Places left out stay as they are.'),
            'sketch' => $schema->string()->description('The whole sketch as shown, edited between its "your own" marks (or anywhere, with "as_own").'),
            'libraries' => $schema->array()->items($schema->string())->description('The libraries it uses beyond the compiler\'s own, from the Arduino library list: "Adafruit SSD1306", or "Adafruit SSD1306@2.5.13" for that version (get-thing-sketch "find_library" finds them). Installed when it compiles. Replaces its list; [] for none.'),
            'as_own' => $schema->boolean()->description('With "sketch": keep it as a sketch of one\'s own, changed anywhere.'),
            'whole' => $schema->string()->description('A sketch of one\'s own in place of the made one; null to go back to the one made from its parts.'),
        ];
    }

    public function handle(Request $request): Response|ResponseFactory
    {
        $owner = $this->targetOwner($request, changes: true);
        $validated = $request->validate([
            'ref_id' => ['required', 'string', 'max:16'],
            'own' => ['sometimes', 'array'],
            'sketch' => ['sometimes', 'string', 'max:70000'],
            'as_own' => ['sometimes', 'boolean'],
            'libraries' => ['sometimes', 'array'],
            'whole' => ['sometimes', 'nullable', 'string', 'max:70000'],
        ]);
        $thing = $this->thing($owner, $validated['ref_id']);

        if ($thing === null) {
            return Response::error("Thing {$validated['ref_id']} was not found.");
        }

        $network = Network::here();

        try {
            if (isset($validated['own'])) {
                // Places left out stay as they are
                $validated['own'] = [...ThingSketch::mineOf($thing)['own'], ...$validated['own']];
            }

            ThingProgram::keep($thing, $network, array_intersect_key($validated, ['own' => true, 'sketch' => true, 'as_own' => true, 'whole' => true, 'libraries' => true]));
        } catch (ThingProblem $problem) {
            return Response::error($problem->getMessage());
        }

        return Response::structured(['ref_id' => $thing->ref_id, ...ThingProgram::shown($thing->refresh(), $network)]);
    }
}
