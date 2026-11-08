<?php

namespace App\Http\Controllers\Thing;

use App\Http\Controllers\Controller;
use App\Models\Thing\Thing;
use App\Support\Things\ThingMoves;
use App\Support\Things\ThingParts;
use App\Support\Things\ThingProblem;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

/**
 * A thing's controls (#172): an output moved for a time, then back to
 * rest, and Stop all -- through the app, so Stop all works whether or not
 * the page's own link to the broker does. For those who may tell it what
 * to do.
 */
class ThingMoveController extends Controller
{
    public function move(Request $request, Thing $thing): JsonResponse
    {
        abort_unless($thing->toldBy($request->user()), 403);
        $validated = $request->validate([
            'part' => ['required', 'string', 'max:24'],
            'value' => ['required'],
            'for' => ['sometimes', 'numeric'],
        ]);

        try {
            return response()->json(ThingMoves::move($thing, $validated['part'], $validated['value'], $validated['for'] ?? null));
        } catch (ThingProblem $problem) {
            return response()->json(['message' => $problem->getMessage()], 422);
        }
    }

    /**
     * What it said last, as said and reading by reading: for "Set from now"
     * on a calibration point, without redrawing the page round it.
     */
    public function latest(Request $request, Thing $thing): JsonResponse
    {
        abort_unless($thing->seenBy($request->user()), 403);

        return response()->json([
            'message' => $thing->last_message,
            'at' => $thing->last_seen_at?->toIso8601String(),
            'readings' => ThingParts::readingsOf($thing->partsOf(), $thing->last_message),
        ]);
    }

    public function stop(Request $request, Thing $thing): JsonResponse
    {
        abort_unless($thing->toldBy($request->user()), 403);

        try {
            ThingMoves::stopAll($thing);
        } catch (ThingProblem $problem) {
            return response()->json(['message' => $problem->getMessage()], 503);
        }

        return response()->json(['stopped' => true]);
    }
}
