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
    public static function of(Exercise $exercise, User|Guest|null $who, bool $editable): array
    {
        $rules = $exercise->rules();
        $open = $who ? Attempts::open($exercise, $who) : null;
        // A try's own order; before one, the order it will have (one nobody
        // keeps, a new one each time it is opened)
        $seed = $open !== null ? $open->seed : ($who ? Attempts::seed($exercise, $who) : random_int(1, 2_000_000_000));
        // Those whose values change, filled in as this try asks them; asking
        // only some, those this try drew or will draw
        $picked = $open !== null ? (($open->choices ?? [])['picked'] ?? null) : Attempts::picked($exercise, $seed);
        $questions = Attempts::only(Values::allAsked($exercise->live(), $seed, $open->drawn ?? []), is_array($picked) ? $picked : null);
        $window = Window::shown($rules, $open);

        if ($rules['shuffle']) {
            $questions = Questions::shuffled($questions, $seed, 'questions');
        }

        return [
            'ref_id' => $exercise->ref_id,
            'title' => $exercise->title,
            'intro' => Questions::doc($exercise->intro),
            'settings' => $rules,
            'total' => Attempts::total($questions),
            'window' => $window,
            // Unseen until it has opened and, when timed, until the clock has started
            'questions' => ! $editable && ($window['state'] === 'before' || $window['must_start']) ? [] : array_map(fn (array $question) => Questions::shown($question, $seed, $rules['shuffle_options']), $questions),
            'attempt' => $open ? Attempts::going($open, $exercise) : null,
            'mine' => $who ? self::mine($exercise, $who) : null,
            'key' => $editable ? self::key($questions) : null,
            // With no try to keep them, its numbers are told apart by this
            ...($who === null ? ['seed' => $seed] : []),
        ];
    }

    /**
     * The person's own tries handed in, newest first, their best and their
     * average over every try (practice of the ones missed left out of both),
     * and how many more they may start.
     *
     * @return array{attempts: array<int, array<string, mixed>>, best: array<string, mixed>|null, average: int|null, left: int|null}
     */
    public static function mine(Exercise $exercise, User|Guest $who): array
    {
        $done = Attempts::theirs($exercise, $who)
            ->whereNotNull('finished_at')
            ->latest('finished_at')
            ->latest('id')
            ->limit(50)
            ->get();

        // Practice of the ones missed is listed, but isn't their best
        $best = $done->reject(fn (ExerciseAttempt $attempt) => $attempt->practising())->sortByDesc(fn (ExerciseAttempt $attempt) => [$attempt->percent, $attempt->id])->first();

        return [
            'attempts' => $done->map(fn (ExerciseAttempt $attempt) => $attempt->shown())->values()->all(),
            'best' => $best?->shown(),
            'average' => self::average(Attempts::theirs($exercise, $who)->whereNotNull('finished_at')->whereNull('choices->focus')->avg('percent')),
            'left' => Attempts::left($exercise, $who),
        ];
    }

    /** An average of percents, to the nearest whole one; none with no tries. */
    public static function average(mixed $average): ?int
    {
        return $average === null ? null : (int) round((float) $average);
    }

    /**
     * Every question's answer and why, by id, for paper.
     *
     * @param  list<array<string, mixed>>  $questions  as they are shown
     * @return array<string, array{right: mixed, words: string, why: array<string, mixed>|null}>
     */
    public static function key(array $questions): array
    {
        $key = [];

        foreach ($questions as $question) {
            $key[$question['id']] = Questions::solution($question);
        }

        return $key;
    }
}
