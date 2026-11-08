<?php

namespace App\Http\Controllers\Exercise;

use App\Http\Controllers\Controller;
use App\Models\Exercise\Exercise;
use App\Models\Exercise\ExerciseAttempt;
use App\Support\Exercise\Attempts;
use App\Support\Exercise\Doing;
use App\Support\Exercise\ExerciseProblem;
use App\Support\Exercise\QuestionChanged;
use App\Support\Exercise\Settings;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Gate;
use Illuminate\Validation\Rule;

/**
 * Someone doing an exercise, on its page or in a note: a try started, each
 * answer kept (and checked at once, when answers show after each question),
 * and the try handed in. Anyone who may see the exercise may do it; each
 * try is theirs alone.
 */
class ExerciseAttemptController extends Controller
{
    /** Their try: the one still going, or a new one if they have tries left. */
    public function store(Request $request, Exercise $exercise): JsonResponse
    {
        Gate::authorize('view', $exercise);
        // When its answers show, where the exercise lets them choose
        // The ones missed, to practise again
        $request->validate(['reveal' => ['sometimes', 'nullable', Rule::in(Settings::CHOICES)], 'only' => ['sometimes', 'nullable', 'array', 'max:200'], 'only.*' => ['string', 'max:32']]);

        try {
            $attempt = Attempts::start($exercise, $request->user(), $request->input('reveal'), $request->input('only'));
        } catch (ExerciseProblem $problem) {
            return response()->json(['message' => $problem->getMessage()], 422);
        }

        return response()->json([
            'attempt' => Attempts::going($attempt, $exercise),
            // A new try may show its questions in an order of its own
            'doing' => Doing::of($exercise, $request->user(), $request->user()->can('update', $exercise)),
        ]);
    }

    /** An answer to one question, kept; marked at once when the exercise says so. */
    public function answer(Request $request, Exercise $exercise, ExerciseAttempt $attempt, string $question): JsonResponse
    {
        $this->theirs($request, $exercise, $attempt);
        $request->validate(['answer' => ['present'], 'asked' => ['sometimes', 'string', 'max:32']]);

        try {
            return response()->json(Attempts::answer($attempt, $exercise, $question, $request->input('answer'), $request->input('asked')));
        } catch (QuestionChanged $changed) {
            return response()->json(['message' => $changed->getMessage(), 'changed' => true], 409);
        } catch (ExerciseProblem $problem) {
            return response()->json(['message' => $problem->getMessage()], 422);
        }
    }

    /** A robot question's programs in this try, as the server has judged them so far. */
    public function tries(Request $request, Exercise $exercise, ExerciseAttempt $attempt, string $question): JsonResponse
    {
        $this->theirs($request, $exercise, $attempt);

        try {
            return response()->json(Attempts::tries($attempt, $exercise, $question));
        } catch (ExerciseProblem $problem) {
            return response()->json(['message' => $problem->getMessage()], 422);
        }
    }

    /** The try handed in: marked, scored and kept. */
    public function finish(Request $request, Exercise $exercise, ExerciseAttempt $attempt): JsonResponse
    {
        $this->theirs($request, $exercise, $attempt);

        return response()->json([
            ...Attempts::finish($attempt, $exercise),
            'mine' => Doing::mine($exercise, $request->user()),
        ]);
    }

    /** Only one's own try at this exercise, and one that may still be seen. */
    private function theirs(Request $request, Exercise $exercise, ExerciseAttempt $attempt): void
    {
        Gate::authorize('view', $exercise);

        abort_unless($attempt->exercise_id === $exercise->id && $attempt->user_id === $request->user()->id, 404);
    }
}
