<?php

namespace App\Mcp\Tools\Things;

use App\Mcp\Tools\ThingTool;
use App\Support\Arduino\Arduino;
use App\Support\Things\Network;
use App\Support\Things\ThingProgram;
use Illuminate\Contracts\JsonSchema\JsonSchema;
use Laravel\Mcp\Request;
use Laravel\Mcp\Response;
use Laravel\Mcp\ResponseFactory;
use Laravel\Mcp\Server\Attributes\Description;
use Laravel\Mcp\Server\Tools\Annotations\IsReadOnly;
use RuntimeException;

#[IsReadOnly]
#[Description(<<<'TEXT'
A thing's program: the Arduino sketch made from its parts (get-thing), for its board ("esp32" or
"uno"), or a sketch of the expert's own ("made": false). Made from its parts it reads each part at its
interval and says {"sensors", "joints"} on things/<ref>/out, moves each output when told {"set",
"for"} on things/<ref>/in and puts it back at rest when its time is up, and does {"stop": true} and
{"test": "<part>"}; an ESP32 joins the Wi-Fi typed into its serial monitor (join <name> | <password>)
and finds the broker by this machine's name on the network ("network"), else its address. "own" is
the expert's code in its places ("places": includes, globals, setup, loop, told -- between the
sketch's "your own" marks), kept when it is made again. Never its secret: "<its secret>" stands for
it. "libraries": what it uses beyond the compiler's own. "find_library" looks in the Arduino library
list by words, for update-thing-sketch's "libraries". update-thing-sketch changes it, compile-thing
compiles it.
TEXT)]
class GetThingSketch extends ThingTool
{
    protected function arguments(JsonSchema $schema): array
    {
        return [
            'ref_id' => $schema->string()->max(16)->required()->description('The thing, by ref_id (list-things).'),
            'find_library' => $schema->string()->max(60)->description('Words to look for in the Arduino library list ("ssd1306", "bme280"): the first 20, with their latest version.'),
        ];
    }

    public function handle(Request $request): Response|ResponseFactory
    {
        $validated = $request->validate(['ref_id' => ['required', 'string', 'max:16'], 'find_library' => ['sometimes', 'string', 'min:2', 'max:60']]);
        $thing = $this->thing($this->targetOwner($request), $validated['ref_id']);

        if ($thing === null) {
            return Response::error("Thing {$validated['ref_id']} was not found.");
        }

        try {
            $found = isset($validated['find_library']) ? ['found_libraries' => Arduino::libraries($validated['find_library'])] : [];
        } catch (RuntimeException $problem) {
            return Response::error($problem->getMessage());
        }

        return Response::structured(['ref_id' => $thing->ref_id, ...ThingProgram::shown($thing, Network::here()), ...$found]);
    }
}
