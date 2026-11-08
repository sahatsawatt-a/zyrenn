<?php

namespace App\Http\Controllers\Thing;

use App\Http\Controllers\Controller;
use App\Models\Thing\Thing;
use App\Support\Things\Network;
use App\Support\Things\ThingProblem;
use App\Support\Things\ThingProgram;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use RuntimeException;

/**
 * A thing's program (#169): the sketch made from its parts, or an expert's
 * own, shown to those who may see it (never with its secret), kept as
 * edited and compiled on the server by those who may tell it what to do.
 */
class ThingSketchController extends Controller
{
    public function show(Request $request, Thing $thing): JsonResponse
    {
        abort_unless($thing->seenBy($request->user()), 403);

        return response()->json(ThingProgram::shown($thing, Network::here($request)));
    }

    public function update(Request $request, Thing $thing): JsonResponse
    {
        abort_unless($thing->toldBy($request->user()), 403);
        $request->validate([
            'sketch' => ['sometimes', 'string', 'max:70000'],
            'own' => ['sometimes', 'array'],
            'as_own' => ['sometimes', 'boolean'],
            'libraries' => ['sometimes', 'array'],
            'whole' => ['sometimes', 'nullable', 'string', 'max:70000'],
        ]);
        $network = Network::here($request);

        try {
            ThingProgram::keep($thing, $network, [...$request->only(['sketch', 'own', 'whole', 'libraries']), 'as_own' => $request->boolean('as_own')]);
        } catch (ThingProblem $problem) {
            return response()->json(['message' => $problem->getMessage()], 422);
        }

        return response()->json(ThingProgram::shown($thing->refresh(), $network));
    }

    /**
     * Its program compiled to go onto its board over USB (#170), its secret
     * in it: for those who may tell it what to do.
     */
    public function firmware(Request $request, Thing $thing): JsonResponse
    {
        abort_unless($thing->toldBy($request->user()), 403);

        try {
            return response()->json(ThingProgram::firmware($thing, Network::here($request)));
        } catch (ThingProblem $problem) {
            return response()->json(['message' => $problem->getMessage()], 422);
        } catch (RuntimeException $problem) {
            return response()->json(['message' => $problem->getMessage()], 503);
        }
    }

    public function compile(Request $request, Thing $thing): JsonResponse
    {
        abort_unless($thing->toldBy($request->user()), 403);
        $request->validate(['sketch' => ['sometimes', 'nullable', 'string', 'max:70000']]);

        try {
            return response()->json(ThingProgram::compile($thing, Network::here($request), $request->input('sketch')));
        } catch (ThingProblem $problem) {
            return response()->json(['message' => $problem->getMessage()], 422);
        } catch (RuntimeException $problem) {
            return response()->json(['message' => $problem->getMessage()], 503);
        }
    }
}
