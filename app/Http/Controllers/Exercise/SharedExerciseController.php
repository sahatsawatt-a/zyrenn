<?php

namespace App\Http\Controllers\Exercise;

use App\Http\Controllers\Controller;
use App\Models\Exercise\Exercise;
use App\Models\Note\Note;
use App\Support\Exercise\Attempts;
use App\Support\Exercise\Doing;
use App\Support\Exercise\ExerciseProblem;
use App\Support\Exercise\QuestionChanged;
use App\Support\Exercise\Settings;
use App\Support\Note\NoteExercises;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Validation\Rule;

/**
 * An exercise in a note read through its public link: done by anyone with
 * the link, signed in or not, each answer checked here and nothing kept --
 * a try kept on the server is for those who may see the exercise itself.
 * Only an exercise the note shows, of the note's own space.
 */
class SharedExerciseController extends Controller
{
    public function show(string $token, Exercise $exercise): JsonResponse
    {
        self::shown($token, $exercise);

        return response()->json([...Doing::of($exercise, null, false), 'editable' => false]);
    }

    /** Answers checked: those given, or, handed in, all of them and the score. */
    public function check(Request $request, string $token, Exercise $exercise): JsonResponse
    {
        self::shown($token, $exercise);

        $validated = $request->validate([
            'answers' => ['present', 'array', 'max:200'],
            'finished' => ['required', 'boolean'],
            // Which numbers it was sent, for a question whose values change
            'seed' => ['sometimes', 'integer'],
            // What it was showing, to be sure it is still what is asked
            'asked' => ['sometimes', 'array', 'max:200'],
            // When answers show, where the exercise lets them choose
            'reveal' => ['sometimes', 'nullable', Rule::in(Settings::CHOICES)],
        ]);

        try {
            return response()->json(Attempts::check($exercise, $validated['answers'], $validated['finished'], $validated['seed'] ?? 1, $validated['asked'] ?? [], $validated['reveal'] ?? null));
        } catch (QuestionChanged $changed) {
            return response()->json(['message' => $changed->getMessage(), 'changed' => true], 409);
        } catch (ExerciseProblem $problem) {
            return response()->json(['message' => $problem->getMessage()], 422);
        }
    }

    private static function shown(string $token, Exercise $exercise): void
    {
        abort_if(strlen($token) < 32, 404);

        $note = Note::query()->where('share_token', $token)->firstOrFail();

        abort_unless(
            in_array($exercise->ref_id, NoteExercises::refsIn($note->openedContent()), true)
                && $exercise->user_id === $note->user_id && $exercise->project_id === $note->project_id,
            404,
        );
    }
}
