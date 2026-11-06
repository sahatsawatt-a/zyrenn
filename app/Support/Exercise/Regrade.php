<?php

namespace App\Support\Exercise;

use App\Jobs\RegradeExercise;
use App\Models\Exercise\Exercise;
use App\Models\Exercise\ExerciseAttempt;
use App\Models\User;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;

/**
 * Tries handed in, marked again against an exercise as it is now, for its
 * owners and editors after they fix an answer or a question's points. First a
 * preview, worked out by the same plan the regrade then follows: how many tries
 * change, and the average before and after. Then the regrade itself, refused if
 * anything changed since the preview.
 *
 * What someone answered is never touched; only what it came to. Each try keeps
 * what it was before, who regraded it and when, under its marks
 * (ExerciseAttempt::REGRADES), so a regrade can be seen and undone -- the latest
 * first -- and a second one adds to that rather than replacing it.
 *
 * A try is marked against what it was asked: a question whose values change,
 * against that try's own values; and if they no longer suit the question, or it
 * didn't change for that try and does now, that answer keeps the mark it had. A
 * question taken away since no longer counts for anyone; one added since never
 * counted for tries before it. One still being written stops a regrade until it
 * is finished or taken away.
 */
final class Regrade
{
    /** More tries than this go to the queue, rather than keep a page waiting. */
    public const INLINE = 200;

    /** Tries named in a preview, and under each regrade. */
    private const NAMED = 50;

    /** How long a regrade on the queue counts as running, at most. */
    private const RUNNING_FOR = 1800;

    // ------------------------------------------------------------ Working out

    /**
     * What a regrade would do now.
     *
     * @return array<string, mixed>
     */
    public static function preview(Exercise $exercise): array
    {
        return self::said(self::plan($exercise));
    }

    /**
     * Every try handed in, marked again: what changes, and the sums the preview
     * says.
     *
     * @return array{attempts: int, new: array<int, array<string, mixed>>, named: list<array<string, mixed>>, sums: array<string, int>, kept: int, blocked: string|null, revision: int, key: string}
     */
    private static function plan(Exercise $exercise): array
    {
        $raw = [];

        foreach ($exercise->questions ?? [] as $at => $question) {
            $raw[$question['id']] = $at + 1;
        }

        $live = array_column($exercise->live(), null, 'id');
        $pass = $exercise->rules()['pass'];
        $sums = ['from' => 0, 'to' => 0, 'percent_from' => 0, 'percent_to' => 0, 'passed_from' => 0, 'passed_to' => 0, 'up' => 0, 'down' => 0];
        $new = [];
        $named = [];
        $drafts = [];
        $kept = 0;
        $count = 0;

        $tries = $exercise->attempts()->whereNotNull('finished_at')->with('user:id,name');

        foreach ($tries->lazyById(200) as $attempt) {
            /** @var ExerciseAttempt $attempt */
            $count++;
            $now = self::marked($attempt, $live, $raw, $pass);
            $kept += $now['kept'];
            $drafts = [...$drafts, ...$now['drafts']];
            $was = $attempt->earned();

            $sums['from'] += (int) round($was * 100);
            $sums['to'] += (int) round($now['score'] * 100);
            $sums['percent_from'] += $attempt->percent;
            $sums['percent_to'] += $now['percent'];
            $sums['passed_from'] += (int) $attempt->passed;
            $sums['passed_to'] += (int) $now['passed'];

            if (! self::changes($attempt, $now)) {
                continue;
            }

            $sums[$now['percent'] < $attempt->percent || ($now['percent'] === $attempt->percent && $now['score'] < $was) ? 'down' : 'up']++;
            $new[$attempt->id] = $now;

            if (count($named) < self::NAMED) {
                $named[] = [
                    'name' => self::nameOf($attempt),
                    'guest' => $attempt->user_id === null,
                    'from' => ['score' => $was, 'total' => $attempt->total, 'percent' => $attempt->percent, 'passed' => $attempt->passed],
                    'to' => array_intersect_key($now, ['score' => true, 'total' => true, 'percent' => true, 'passed' => true]),
                ];
            }
        }

        $drafts = array_unique($drafts);
        sort($drafts);

        return [
            'attempts' => $count,
            'new' => $new,
            'named' => $named,
            'sums' => $sums,
            'kept' => $kept,
            'blocked' => $drafts === [] ? null : 'Question '.implode(', ', array_map(fn (string $id) => $raw[$id], $drafts)).(count($drafts) === 1 ? ' is' : ' are')
                .' still being written. Finish it or take it away, then regrade.',
            'revision' => $exercise->revision,
            // What the preview saw: the regrade goes ahead only if it sees the same
            'key' => substr(hash('sha256', (string) json_encode([
                $exercise->revision,
                $count,
                array_map(fn (array $one) => [$one['score'], $one['total'], $one['percent'], $one['passed'], $one['marks']], $new),
            ])), 0, 24),
        ];
    }

    /**
     * One try marked again.
     *
     * @param  array<string, array<string, mixed>>  $live  the questions that count, by id
     * @param  array<string, int>  $raw  every question's number, drafts too, by id
     * @return array{marks: array<string, array{right: bool, points: int|float}>, score: int|float, total: int, percent: int, passed: bool, kept: int, drafts: list<string>}
     */
    private static function marked(ExerciseAttempt $attempt, array $live, array $raw, int $pass): array
    {
        $answers = $attempt->answers ?? [];
        $drawn = $attempt->drawn ?? [];
        $marks = [];
        $total = 0;
        $kept = 0;
        $drafts = [];

        foreach ($attempt->questionMarks() as $id => $was) {
            $id = (string) $id;

            if (! isset($live[$id])) {
                // Taken away, it no longer counts; being written, it waits
                if (isset($raw[$id])) {
                    $drafts[] = $id;
                }

                continue;
            }

            $question = $live[$id];
            $total += (int) $question['points'];
            $theirs = is_array($drawn[$id] ?? null) ? $drawn[$id] : null;

            // As this try was asked it: its own values, or none when it had none
            $asked = Values::changes($question)
                ? ($theirs !== null ? Values::askedExactly($question, $theirs) : null)
                : ($theirs === null ? $question : null);

            if ($asked === null) {
                // Not to be asked again as it was: it keeps its mark, at its points now
                $kept++;
                $right = (bool) ($was['right'] ?? false);
                $marks[$id] = ['right' => $right, 'points' => $right
                    ? (int) $question['points']
                    : PartialMarks::tidy(min((float) ($was['points'] ?? 0), (float) $question['points']))];

                continue;
            }

            $marks[$id] = Marking::mark($asked, $answers[$id] ?? null);
        }

        $score = PartialMarks::sum($marks);
        $percent = Attempts::percent($score, $total);

        return ['marks' => $marks, 'score' => $score, 'total' => $total, 'percent' => $percent, 'passed' => $percent >= $pass, 'kept' => $kept, 'drafts' => $drafts];
    }

    /**
     * Whether marking it again changes anything of it.
     *
     * @param  array<string, mixed>  $now
     */
    private static function changes(ExerciseAttempt $attempt, array $now): bool
    {
        $old = $attempt->questionMarks();

        if (array_keys($old) != array_keys($now['marks']) || $now['total'] !== $attempt->total || $now['percent'] !== $attempt->percent || $now['passed'] !== $attempt->passed
            || PartialMarks::tidy($now['score']) != $attempt->earned()) {
            return true;
        }

        foreach ($now['marks'] as $id => $mark) {
            if (! is_array($old[$id] ?? null) || (bool) ($old[$id]['right'] ?? false) !== $mark['right'] || (float) ($old[$id]['points'] ?? 0) !== (float) $mark['points']) {
                return true;
            }
        }

        return false;
    }

    /**
     * A plan as the preview says it: averages to two places.
     *
     * @param  array<string, mixed>  $plan
     * @return array<string, mixed>
     */
    private static function said(array $plan): array
    {
        $count = max(1, $plan['attempts']);
        $sums = $plan['sums'];

        return [
            'attempts' => $plan['attempts'],
            'changes' => count($plan['new']),
            'up' => $sums['up'],
            'down' => $sums['down'],
            // Points, and percent, on average across every try handed in
            'from' => PartialMarks::tidy($sums['from'] / 100 / $count),
            'to' => PartialMarks::tidy($sums['to'] / 100 / $count),
            'percent_from' => PartialMarks::tidy($sums['percent_from'] / $count),
            'percent_to' => PartialMarks::tidy($sums['percent_to'] / $count),
            'passed_from' => $sums['passed_from'],
            'passed_to' => $sums['passed_to'],
            // Answers kept as they were marked: their changing values no longer suit
            'kept' => $plan['kept'],
            'blocked' => $plan['blocked'],
            'queued' => $plan['attempts'] > self::INLINE,
            'tries' => $plan['named'],
            'key' => $plan['key'],
        ];
    }

    // ------------------------------------------------------------ Doing it

    /**
     * The regrade asked for, if it is still what the preview said: done now, or
     * on the queue when there are many tries.
     *
     * @return array{done?: array<string, mixed>, queued?: true}
     *
     * @throws ExerciseProblem
     */
    public static function start(Exercise $exercise, User $by, string $key): array
    {
        if (! Cache::add(self::runningKey($exercise), ['by' => $by->name, 'at' => Carbon::now()->toIso8601String()], self::RUNNING_FOR)) {
            throw new ExerciseProblem('A regrade of this exercise is already running.');
        }

        Cache::forget(self::problemKey($exercise));

        if ($exercise->attempts()->whereNotNull('finished_at')->count() > self::INLINE) {
            RegradeExercise::dispatch($exercise->id, $by->id, $key);

            return ['queued' => true];
        }

        try {
            return ['done' => self::apply($exercise, $by, $key)];
        } finally {
            Cache::forget(self::runningKey($exercise));
        }
    }

    /**
     * The regrade, all of it or none: each try changed keeps what it was.
     *
     * @return array<string, mixed> what was done, as the preview said it, and its run
     *
     * @throws ExerciseProblem
     */
    public static function apply(Exercise $exercise, User $by, string $key): array
    {
        return DB::transaction(function () use ($exercise, $by, $key) {
            // Nothing else changes it meanwhile
            $exercise = Exercise::query()->whereKey($exercise->id)->lockForUpdate()->firstOrFail();
            $plan = self::plan($exercise);

            if ($plan['blocked'] !== null) {
                throw new ExerciseProblem($plan['blocked']);
            }

            if (! hash_equals($plan['key'], $key)) {
                throw new ExerciseProblem('Something changed since the preview: look at it again.');
            }

            if ($plan['new'] === []) {
                throw new ExerciseProblem('Nothing would change.');
            }

            $said = self::said($plan);
            $run = Questions::newId();
            $entry = [
                'run' => $run,
                'by' => $by->id,
                'by_name' => $by->name,
                // To the millisecond: two regrades in one second keep their order
                'at' => Carbon::now()->format('Y-m-d\\TH:i:s.vP'),
                'of' => array_intersect_key($said, ['attempts' => true, 'changes' => true, 'from' => true, 'to' => true, 'percent_from' => true, 'percent_to' => true]),
            ];

            foreach ($plan['new'] as $id => $now) {
                /** @var ExerciseAttempt $attempt */
                $attempt = ExerciseAttempt::query()->whereKey($id)->lockForUpdate()->firstOrFail();

                $attempt->marks = [...$now['marks'], ExerciseAttempt::REGRADES => [...$attempt->regrades(), [
                    ...$entry,
                    'was' => [...$attempt->only(['score', 'total', 'percent', 'passed']), 'marks' => (object) $attempt->questionMarks()],
                    'became' => ['score' => $now['score'], 'total' => $now['total'], 'percent' => $now['percent'], 'passed' => $now['passed']],
                ]]];
                $attempt->score = (int) floor($now['score']);
                $attempt->total = $now['total'];
                $attempt->percent = $now['percent'];
                $attempt->passed = $now['passed'];
                $attempt->save();
            }

            return [...$said, 'run' => $run];
        });
    }

    /**
     * A regrade undone: each try it changed back exactly as it was before, and
     * the regrade kept in their record as undone. Only the latest standing one.
     *
     * @return int how many tries went back
     *
     * @throws ExerciseProblem
     */
    public static function undo(Exercise $exercise, User $by, string $run): int
    {
        return DB::transaction(function () use ($exercise, $by, $run) {
            $exercise = Exercise::query()->whereKey($exercise->id)->lockForUpdate()->firstOrFail();
            $runs = self::runs($exercise);
            $standing = array_values(array_filter($runs, fn (array $one) => $one['undone_at'] === null));
            $theOne = array_values(array_filter($runs, fn (array $one) => $one['run'] === $run))[0] ?? null;

            if ($theOne === null) {
                throw new ExerciseProblem('There is no such regrade.');
            }

            if ($theOne['undone_at'] !== null) {
                throw new ExerciseProblem('That regrade has been undone already.');
            }

            if ($standing[0]['run'] !== $run) {
                throw new ExerciseProblem('Undo the later regrade first.');
            }

            $undone = 0;
            $at = Carbon::now()->toIso8601String();

            foreach ($exercise->attempts()->whereNotNull('finished_at')->lazyById(200) as $attempt) {
                /** @var ExerciseAttempt $attempt */
                $history = $attempt->regrades();
                $found = array_key_last(array_filter($history, fn (array $one) => ($one['run'] ?? null) === $run && ! isset($one['undone_at'])));

                if ($found === null) {
                    continue;
                }

                $was = $history[$found]['was'];
                $history[$found] = [...$history[$found], 'undone_at' => $at, 'undone_by' => $by->id, 'undone_by_name' => $by->name];

                $attempt->marks = [...(array) $was['marks'], ExerciseAttempt::REGRADES => $history];
                $attempt->score = (int) $was['score'];
                $attempt->total = (int) $was['total'];
                $attempt->percent = (int) $was['percent'];
                $attempt->passed = (bool) $was['passed'];
                $attempt->save();
                $undone++;
            }

            return $undone;
        });
    }

    // ------------------------------------------------------------ Its record

    /**
     * Its regrades, newest first, whether one is running, and what stopped the
     * last one on the queue, if something did.
     *
     * @return array{running: array<string, mixed>|null, problem: string|null, runs: list<array<string, mixed>>}
     */
    public static function record(Exercise $exercise): array
    {
        $runs = self::runs($exercise);
        $latest = array_values(array_filter($runs, fn (array $one) => $one['undone_at'] === null))[0]['run'] ?? null;

        return [
            'running' => Cache::get(self::runningKey($exercise)),
            'problem' => Cache::get(self::problemKey($exercise)),
            'runs' => array_map(fn (array $one) => [...$one, 'can_undo' => $one['run'] === $latest], $runs),
        ];
    }

    /**
     * Each regrade, newest first, gathered from the tries it changed.
     *
     * @return list<array<string, mixed>>
     */
    private static function runs(Exercise $exercise): array
    {
        $runs = [];

        foreach ($exercise->attempts()->whereNotNull('finished_at')->with('user:id,name')->lazyById(200) as $attempt) {
            foreach ($attempt->regrades() as $place => $entry) {
                $run = (string) ($entry['run'] ?? '');

                $runs[$run] ??= [
                    'run' => $run,
                    'by' => $entry['by_name'] ?? null,
                    'at' => $entry['at'] ?? null,
                    'of' => $entry['of'] ?? null,
                    'undone_at' => $entry['undone_at'] ?? null,
                    'undone_by' => $entry['undone_by_name'] ?? null,
                    'changed' => 0,
                    'tries' => [],
                    'place' => 0,
                ];
                $runs[$run]['changed']++;
                // Later in a try's record is later
                $runs[$run]['place'] = max($runs[$run]['place'], $place);

                if (count($runs[$run]['tries']) < self::NAMED) {
                    $was = $entry['was'] ?? [];
                    $wasMarks = (array) ($was['marks'] ?? []);

                    $runs[$run]['tries'][] = [
                        'name' => self::nameOf($attempt),
                        'from' => [
                            'score' => PartialMarks::hasFraction($wasMarks) ? PartialMarks::sum($wasMarks) : (int) ($was['score'] ?? 0),
                            'total' => (int) ($was['total'] ?? 0),
                            'percent' => (int) ($was['percent'] ?? 0),
                        ],
                        'to' => $entry['became'] ?? null,
                    ];
                }
            }
        }

        $runs = array_values($runs);
        usort($runs, fn (array $a, array $b) => [(string) $b['at'], $b['place']] <=> [(string) $a['at'], $a['place']]);

        return array_map(fn (array $one) => array_diff_key($one, ['place' => true]), $runs);
    }

    private static function nameOf(ExerciseAttempt $attempt): string
    {
        return $attempt->user_id === null ? ($attempt->guest_name ?: 'A guest') : ($attempt->user->name ?? 'Someone who has left');
    }

    // ------------------------------------------------------------ On the queue

    /** While one runs, and who started it. */
    public static function runningKey(Exercise|int $exercise): string
    {
        return 'exercise-regrade:'.($exercise instanceof Exercise ? $exercise->id : $exercise);
    }

    /** What stopped the last one on the queue. */
    public static function problemKey(Exercise|int $exercise): string
    {
        return 'exercise-regrade-problem:'.($exercise instanceof Exercise ? $exercise->id : $exercise);
    }

    /** Something stopped one on the queue: said where its page looks. */
    public static function stopped(int $exercise, string $why): void
    {
        Cache::put(self::problemKey($exercise), Str::limit($why, 300), now()->addDay());
        Cache::forget(self::runningKey($exercise));
    }
}
