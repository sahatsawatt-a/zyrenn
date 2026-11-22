<?php

namespace App\Mcp\Tools;

use App\Models\Owner;
use App\Models\Thing\Thing;
use App\Support\Things\ThingParts;
use Illuminate\Contracts\JsonSchema\JsonSchema;
use Illuminate\JsonSchema\Types\Type;
use Laravel\Mcp\Request;
use Laravel\Mcp\Response;

/**
 * A thing: a real board on the app's MQTT broker, told what to do on
 * things/<ref>/in and saying what it reads on things/<ref>/out.
 */
abstract class ThingTool extends SpaceTool
{
    protected function thing(Owner $owner, string $refId): ?Thing
    {
        return Thing::query()->of($owner)->where('ref_id', $refId)->first();
    }

    /** Schema for the thing a tool is about. */
    protected function refIdArgument(JsonSchema $schema): Type
    {
        return $schema->string()->max(16)->required()->description('The thing, by ref_id (list-things).');
    }

    protected function notFound(string $refId): Response
    {
        return Response::error("Thing {$refId} was not found.");
    }

    /**
     * The thing a tool asks for by its "ref_id" alone, among whose the call
     * is about, or the answer that it isn't there. The ref_id is checked
     * before whose it is, as these tools always have.
     */
    protected function asked(Request $request): Thing|Response
    {
        $refId = $request->validate(['ref_id' => ['required', 'string', 'max:16']])['ref_id'];

        return $this->thing($this->targetOwner($request), $refId) ?? $this->notFound($refId);
    }

    /**
     * What a thing is and what it said last, never its secret.
     *
     * @return array<string, mixed>
     */
    protected function described(Thing $thing, bool $whole = false): array
    {
        $settings = $whole ? $thing->settingsOf() : null;

        return [
            ...$thing->only(['ref_id', 'name', 'online']),
            'last_seen_at' => $thing->last_seen_at?->toIso8601String(),
            'last_message' => $thing->last_message,
            // In full: its settings, what is wired to it, and what is wired wrong
            ...($settings !== null ? [
                'settings' => $settings,
                'parts' => $thing->partsOf(),
                'checks' => ThingParts::check($thing->partsOf(), $settings),
                // What it said last, reading by reading: named, in its unit, calibrated
                'readings' => ThingParts::readingsOf($thing->partsOf(), $thing->last_message),
            ] : []),
        ];
    }
}
