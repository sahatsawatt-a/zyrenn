<?php

namespace App\Http\Controllers\Exercise;

use App\Http\Controllers\Controller;
use App\Models\Exercise\Exercise;
use App\Support\Exercise\ExerciseProblem;
use App\Support\Exercise\Regrade;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Gate;

/**
 * Tries handed in, marked again after an answer or a question's points is
 * fixed (Support\Exercise\Regrade): a preview first, then the regrade, and
 * undone again. Only for those who may change the exercise.
 */
class ExerciseRegradeController extends Controller
{
    /** What a regrade would do now. */
    public function preview(Exercise $exercise): JsonResponse
    {
        Gate::authorize('update', $exercise);

        return response()->json(Regrade::preview($exercise));
    }

    /** The regrade the preview showed: done now, or on the queue (202). */
    public function store(Request $request, Exercise $exercise): JsonResponse
    {
        Gate::authorize('update', $exercise);

        $validated = $request->validate(['key' => ['required', 'string', 'max:64']]);

        try {
            $started = Regrade::start($exercise, $request->user(), $validated['key']);
        } catch (ExerciseProblem $problem) {
            return response()->json(['message' => $problem->getMessage()], 409);
        }

        return response()->json([...$started, 'record' => Regrade::record($exercise)], isset($started['queued']) ? 202 : 200);
    }

    /** Its regrades, and whether one is running. */
    public function index(Exercise $exercise): JsonResponse
    {
        Gate::authorize('update', $exercise);

        return response()->json(Regrade::record($exercise));
    }

    /** The latest regrade undone. */
    public function destroy(Request $request, Exercise $exercise, string $run): JsonResponse
    {
        Gate::authorize('update', $exercise);

        try {
            $undone = Regrade::undo($exercise, $request->user(), $run);
        } catch (ExerciseProblem $problem) {
            return response()->json(['message' => $problem->getMessage()], 409);
        }

        return response()->json(['undone' => $undone, 'record' => Regrade::record($exercise)]);
    }
}
