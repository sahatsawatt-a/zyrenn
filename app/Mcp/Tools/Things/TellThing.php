<?php

namespace App\Mcp\Tools\Things;

use App\Mcp\Tools\ThingTool;
use App\Support\Things\Broker;
use App\Support\Things\ThingUnreached;
use Illuminate\Contracts\JsonSchema\JsonSchema;
use Laravel\Mcp\Request;
use Laravel\Mcp\Response;
use Laravel\Mcp\ResponseFactory;
use Laravel\Mcp\Server\Attributes\Description;

#[Description('Tell a thing what to do: one JSON message, sent to it on the MQTT broker as the control panel sends it. {"set": {"arm": 90}} turns its joint called "arm" to 90 degrees (a slide in mm, a wheel\'s speed -1 to 1); anything else goes as it is, for its sketch to act on. A thing that is not on now never gets it (list-things says which are). It moves something real: say what it will do before sending.')]
class TellThing extends ThingTool
{
    protected function arguments(JsonSchema $schema): array
    {
        return [
            'ref_id' => $schema->string()->max(16)->required()->description('The thing, by ref_id (list-things).'),
            'message' => $schema->object()->required()->description('What to tell it, e.g. {"set": {"arm": 90, "claw": 20}}.'),
        ];
    }

    public function handle(Request $request): Response|ResponseFactory
    {
        $owner = $this->targetOwner($request, changes: true);
        $validated = $request->validate([
            'ref_id' => ['required', 'string', 'max:16'],
            'message' => ['present', 'array'],
        ]);
        $thing = $this->thing($owner, $validated['ref_id']);

        if ($thing === null) {
            return Response::error("Thing {$validated['ref_id']} was not found.");
        }

        if (array_is_list($validated['message']) && $validated['message'] !== []) {
            return Response::error('The message should be a JSON object, like {"set": {"arm": 90}}.');
        }

        try {
            Broker::publish($thing, $validated['message']);
        } catch (ThingUnreached $e) {
            return Response::error($e->getMessage());
        }

        return Response::structured([
            'sent' => $validated['message'],
            'thing' => $this->described($thing),
            'note' => $thing->online ? 'Sent.' : 'Sent, but the thing is not on now, so it will not get it.',
        ]);
    }
}
