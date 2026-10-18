<?php

namespace App\Http\Controllers\Note;

use App\Http\Controllers\Controller;
use App\Models\Note\Note;
use App\Models\Note\QuizScore;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Gate;

/**
 * Someone's own best at the quizzes in a note (```quiz blocks): asked for as
 * the note opens, and kept each time they finish one -- only ever raised, so
 * trying again never loses a pass. Anyone who may read the note may keep
 * theirs; nobody sees anyone else's.
 */
class QuizScoreController extends Controller
{
    /** Their best at each of the note's quizzes, by its title. */
    public function index(Request $request, Note $note): JsonResponse
    {
        Gate::authorize('view', $note);

        return response()->json([
            'scores' => QuizScore::query()
                ->where('note_id', $note->id)
                ->where('user_id', $request->user()->id)
                ->get()
                ->mapWithKeys(fn (QuizScore $score) => [$score->quiz => $score->shown()]),
        ]);
    }

    /** A quiz finished: kept when it beats their best, and their best answered. */
    public function store(Request $request, Note $note): JsonResponse
    {
        Gate::authorize('view', $note);

        $valid = $request->validate([
            'quiz' => ['required', 'string', 'max:255'],
            'total' => ['required', 'integer', 'min:1', 'max:500'],
            'right' => ['required', 'integer', 'min:0', 'lte:total'],
            'passed' => ['required', 'boolean'],
        ]);

        $score = QuizScore::query()->firstOrNew([
            'note_id' => $note->id,
            'user_id' => $request->user()->id,
            'quiz' => $valid['quiz'],
        ]);

        // Better is more right; a pass is never taken back. A quiz with
        // fewer or more questions than before starts its best again
        $same = $score->exists && $score->total === (int) $valid['total'];

        if (! $same || $valid['right'] > $score->best) {
            $score->best = (int) $valid['right'];
            $score->total = (int) $valid['total'];
        }

        $score->passed = ($same && $score->passed) || (bool) $valid['passed'];
        $score->save();

        return response()->json(['score' => $score->shown()]);
    }
}
