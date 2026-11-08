<?php

namespace App\Mcp\Tools\Things;

use App\Mcp\Tools\ThingTool;
use Illuminate\Contracts\JsonSchema\JsonSchema;
use Laravel\Mcp\Request;
use Laravel\Mcp\Response;
use Laravel\Mcp\ResponseFactory;
use Laravel\Mcp\Server\Attributes\Description;
use Laravel\Mcp\Server\Tools\Annotations\IsReadOnly;

#[IsReadOnly]
#[Description('One thing in full: whether it is on and what it said last, its board ("esp32" or "uno") and the cap on how long any output may stay on, and its parts -- what is wired to it, each by name, kind, pins and every setting its kind takes -- with "checks": "problems" it won\'t work with (an input-only pin driven, two parts on one pin, an ADC2 pin read with Wi-Fi on, a 5 V echo straight into a pin) and "cautions" it may not (a strapping pin, a bare DHT22\'s pull-up). "readings": what it said last, reading by reading -- each by its part, in its unit, calibrated, beside the raw value. Never its secret. update-thing changes its parts; move-thing and stop-thing move it.')]
class GetThing extends ThingTool
{
    protected function arguments(JsonSchema $schema): array
    {
        return [
            'ref_id' => $schema->string()->max(16)->required()->description('The thing, by ref_id (list-things).'),
        ];
    }

    public function handle(Request $request): Response|ResponseFactory
    {
        $validated = $request->validate(['ref_id' => ['required', 'string', 'max:16']]);
        $thing = $this->thing($this->targetOwner($request), $validated['ref_id']);

        if ($thing === null) {
            return Response::error("Thing {$validated['ref_id']} was not found.");
        }

        return Response::structured($this->described($thing, whole: true));
    }
}
