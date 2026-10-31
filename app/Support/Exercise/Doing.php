<?php

namespace App\Support\Exercise;

use App\Models\Exercise\Exercise;
use App\Models\Exercise\ExerciseAttempt;
use App\Models\User;

/**
 * An exercise as a page doing it is sent it, on its own page or in a note:
 * its intro and questions without their answers, in the order this try
 * shows them, the try still going if there is one, and the person's own
 * tries and best. Those who may change it also get its answers -- a printed
 * note writes them after the questions -- which the page shows only on paper.
 */
final class Doing
{
    /**
     * @return array<string, mixed>
     */
    public static function of(Exercise $exercise, ?User $user, bool $editable): array
    {
        $rules = $exercise->rules();
        $open = $user ? Attempts::open($exercise, $user) : null;
        // A try's own order; before one, the order it will have (one not
        // signed in, a new one each time it is opened)
        $seed = $open !== null ? $open->seed : ($user ? Attempts::seed($exercise, $user) : random_int(1, 2_000_000_000));
        $questions = $exercise->live();

        if ($rules['shuffle']) {
            $questions = Questions::shuffled($questions, $seed, 'questions');
        }

        return [
            'ref_id' => $exercise->ref_id,
            'title' => $exercise->title,
            'intro' => Questions::doc($exercise->intro),
            'settings' => $rules,
            'total' => $exercise->total(),
            'questions' => array_map(fn (array $question) => Questions::shown($question, $seed, $rules['shuffle']), $questions),
            'attempt' => $open ? Attempts::going($open, $exercise) : null,
            'mine' => $user ? self::mine($exercise, $user) : null,
            'key' => $editable ? self::key($exercise) : null,
        ];
    }

    /**
     * The person's own tries handed in, newest first, their best, and how
     * many more they may start.
     *
     * @return array{attempts: array<int, array<string, mixed>>, best: array<string, mixed>|null, left: int|null}
     */
    public static function mine(Exercise $exercise, User $user): array
    {
        $done = $exercise->attempts()
            ->where('user_id', $user->id)
            ->whereNotNull('finished_at')
            ->latest('finished_at')
            ->latest('id')
            ->limit(50)
            ->get();

        $best = $done->sortByDesc(fn (ExerciseAttempt $attempt) => [$attempt->percent, $attempt->id])->first();

        return [
            'attempts' => $done->map(fn (ExerciseAttempt $attempt) => $attempt->shown())->values()->all(),
            'best' => $best?->shown(),
            'left' => Attempts::left($exercise, $user),
        ];
    }

    /**
     * Every question's answer and why, by id, for paper.
     *
     * @return array<string, array{right: mixed, words: string, why: array<string, mixed>|null}>
     */
    public static function key(Exercise $exercise): array
    {
        $key = [];

        foreach ($exercise->live() as $question) {
            $key[$question['id']] = Questions::solution($question);
        }

        return $key;
    }
}
