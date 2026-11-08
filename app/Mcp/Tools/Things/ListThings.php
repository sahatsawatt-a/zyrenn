<?php

namespace App\Mcp\Tools\Things;

use App\Mcp\Tools\ThingTool;
use App\Models\Thing\Thing;
use Illuminate\Contracts\JsonSchema\JsonSchema;
use Laravel\Mcp\Request;
use Laravel\Mcp\Response;
use Laravel\Mcp\ResponseFactory;
use Laravel\Mcp\Server\Attributes\Description;
use Laravel\Mcp\Server\Tools\Annotations\IsReadOnly;

#[IsReadOnly]
#[Description('List the things: real boards (an ESP32 on a robot, a sensor) on the app\'s MQTT broker. Each with whether it is on now, when it was last heard, and the last thing it said -- usually "joints" (each joint by name: degrees, mm, or a wheel\'s speed -1 to 1) and "sensors" (each reading by name). Never their secrets.')]
class ListThings extends ThingTool
{
    protected function arguments(JsonSchema $schema): array
    {
        return [];
    }

    public function handle(Request $request): ResponseFactory
    {
        $things = Thing::query()->of($this->targetOwner($request))->orderBy('name')->get();

        return Response::structured([
            'things' => $things->map(fn (Thing $thing) => $this->described($thing))->values()->all(),
        ]);
    }
}
