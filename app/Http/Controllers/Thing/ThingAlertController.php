<?php

namespace App\Http\Controllers\Thing;

use App\Http\Controllers\Controller;
use App\Models\Connection;
use App\Models\Thing\Thing;
use App\Support\Connections\Services;
use App\Support\Things\ThingAlerts;
use App\Support\Things\ThingAlertWorkflow;
use App\Support\Things\ThingProblem;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

/**
 * A thing's simple alerts (#173): kept, each with how it stands, what they
 * can watch and where they can go; and one made into a workflow, the next
 * step up.
 */
class ThingAlertController extends Controller
{
    public function index(Request $request, Thing $thing): JsonResponse
    {
        abort_unless($thing->seenBy($request->user()), 403);

        return response()->json(self::shown($thing));
    }

    public function update(Request $request, Thing $thing): JsonResponse
    {
        abort_unless($thing->toldBy($request->user()), 403);
        $request->validate(['alerts' => ['present', 'array']]);

        try {
            ThingAlerts::save($thing, $request->input('alerts'), $request->user());
        } catch (ThingProblem $problem) {
            return response()->json(['message' => $problem->getMessage()], 422);
        }

        return response()->json(self::shown($thing->refresh()));
    }

    /** One alert as a workflow of its own: started by what the thing says, told where the alert goes. */
    public function workflow(Request $request, Thing $thing, string $alert): JsonResponse
    {
        abort_unless($thing->toldBy($request->user()), 403);

        try {
            $workflow = ThingAlertWorkflow::make($thing, $alert, $request->user());
        } catch (ThingProblem $problem) {
            return response()->json(['message' => $problem->getMessage()], 422);
        }

        return response()->json(['workflow' => $workflow->ref_id, 'url' => route('workflows.show', $workflow, absolute: false)]);
    }

    /**
     * @return array<string, mixed>
     */
    public static function shown(Thing $thing): array
    {
        return [
            'alerts' => ThingAlerts::of($thing),
            'readable' => ThingAlerts::readable($thing),
            // Where one can go besides Zyrenn Chat: its owner's Telegram and LINE connections
            'connections' => Connection::query()->of($thing->owner())->whereIn('service', [Services::TELEGRAM, Services::LINE])
                ->orderBy('name')->get(['ref_id', 'name', 'service'])->toArray(),
        ];
    }
}
