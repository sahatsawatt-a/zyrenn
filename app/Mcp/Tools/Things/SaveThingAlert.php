<?php

namespace App\Mcp\Tools\Things;

use App\Http\Controllers\Thing\ThingAlertController;
use App\Mcp\Tools\ThingTool;
use App\Support\Things\ThingAlerts;
use App\Support\Things\ThingProblem;
use Illuminate\Contracts\JsonSchema\JsonSchema;
use Laravel\Mcp\Request;
use Laravel\Mcp\Response;
use Laravel\Mcp\ResponseFactory;
use Laravel\Mcp\Server\Attributes\Description;

#[Description(<<<'TEXT'
Add, change or take away one of a thing's simple alerts (list-thing-alerts), with no workflow to build:
{"reading": "sensors.soil", "below": 30, "for_minutes": 10} -- soil under 30 (as calibrated) for 10
minutes -- or {"reading": "offline", "for_minutes": 5}. Told once each time it starts, then quiet for
"quiet_minutes" (60 unless said); "back_to_normal": true says when it ends. "to": "chat" (Zyrenn Chat,
a room "Thing alerts"; the default) or one of its owner's Telegram or LINE connections by ref_id, with
"chat" its chat id or LINE user id there. "name" names it; "on": false keeps it but stops it. Given
"id" (from list-thing-alerts) it replaces that one; "remove": an id takes it away.
TEXT)]
class SaveThingAlert extends ThingTool
{
    protected function arguments(JsonSchema $schema): array
    {
        return [
            'ref_id' => $schema->string()->max(16)->required()->description('The thing, by ref_id (list-things).'),
            'alert' => $schema->object()->description('The alert, as above; with "id" to replace that one.'),
            'remove' => $schema->string()->max(16)->description('An alert to take away, by id.'),
        ];
    }

    public function handle(Request $request): Response|ResponseFactory
    {
        $owner = $this->targetOwner($request, changes: true);
        $validated = $request->validate([
            'ref_id' => ['required', 'string', 'max:16'],
            'alert' => ['sometimes', 'array'],
            'remove' => ['sometimes', 'string', 'max:16'],
        ]);
        $thing = $this->thing($owner, $validated['ref_id']);

        if ($thing === null) {
            return Response::error("Thing {$validated['ref_id']} was not found.");
        }

        $alerts = array_map(fn (array $alert) => array_diff_key($alert, ['state' => true]), ThingAlerts::of($thing));

        if (isset($validated['remove'])) {
            $alerts = array_values(array_filter($alerts, fn (array $alert) => $alert['id'] !== $validated['remove']));
        }

        if (isset($validated['alert'])) {
            $given = $validated['alert'];
            $at = isset($given['id']) ? array_search($given['id'], array_column($alerts, 'id'), true) : false;

            if (isset($given['id']) && $at === false) {
                return Response::error("It has no alert \"{$given['id']}\".");
            }

            if ($at === false) {
                $alerts[] = $given;
            } else {
                $alerts[$at] = [...$alerts[$at], ...$given];
            }
        }

        try {
            ThingAlerts::save($thing, $alerts, $this->targetUser($request));
        } catch (ThingProblem $problem) {
            return Response::error($problem->getMessage());
        }

        return Response::structured(['ref_id' => $thing->ref_id, ...ThingAlertController::shown($thing->refresh())]);
    }
}
