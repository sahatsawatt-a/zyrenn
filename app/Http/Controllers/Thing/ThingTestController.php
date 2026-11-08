<?php

namespace App\Http\Controllers\Thing;

use App\Http\Controllers\Controller;
use App\Models\Thing\Thing;
use App\Support\Things\ThingProblem;
use App\Support\Things\ThingTests;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

/**
 * A thing's guided part tests (#171): its test record and each part's plan
 * for those who may see it; begun and stopped by those who may tell it what
 * to do.
 */
class ThingTestController extends Controller
{
    public function index(Request $request, Thing $thing): JsonResponse
    {
        abort_unless($thing->seenBy($request->user()), 403);

        return response()->json(self::shown($thing));
    }

    public function store(Request $request, Thing $thing): JsonResponse
    {
        abort_unless($thing->toldBy($request->user()), 403);
        $validated = $request->validate([
            'parts' => ['present', 'array', 'max:24'],
            'parts.*' => ['string', 'max:24'],
            'ready' => ['sometimes', 'boolean'],
        ]);

        try {
            ThingTests::start($thing, $validated['parts'], $request->user(), $request->boolean('ready'));
        } catch (ThingProblem $problem) {
            return response()->json(['message' => $problem->getMessage()], 422);
        }

        return response()->json(self::shown($thing->refresh()));
    }

    public function destroy(Request $request, Thing $thing): JsonResponse
    {
        abort_unless($thing->toldBy($request->user()), 403);
        ThingTests::stop($thing);

        return response()->json(self::shown($thing->refresh()));
    }

    /**
     * Its tests as kept, and what each part's test is.
     *
     * @return array<string, mixed>
     */
    public static function shown(Thing $thing): array
    {
        $plans = [];

        foreach ($thing->partsOf() as $part) {
            $plans[$part['name']] = ThingTests::planOf($part);
        }

        return [...ThingTests::of($thing), 'plans' => $plans, 'now' => now()->toIso8601String()];
    }
}
