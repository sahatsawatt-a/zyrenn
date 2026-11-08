<?php

namespace App\Support\Exercise;

/**
 * A robot challenge as a question (#165): which challenge -- one of those on
 * the robots page (resources/js/features/robots/challenges.ts), by key -- and
 * what this question changes of it. What is handed in is a program, its
 * blocks; each is a try, judged by the server's own run of it in the physics
 * (GradeRobotTry), never by the page. Right when its best try passed; with
 * "partial", a share of its points by how far that try got.
 *
 * An answer as kept:
 *     {"tries": [{"blocks": {...}, "at": "...", "checking": true,
 *                 "outcome": {"passed", "score", "story", "at"} | null}]}
 */
final class RobotQuestion
{
    /** The challenges a question can be, as the robots page names them. */
    public const FROM = ['lap', 'stop', 'stack'];

    /** The most programs one question takes in one try of the exercise. */
    public const MOST_TRIES = 10;

    /** The most a program's blocks may come to, as JSON. */
    public const MOST_BYTES = 200_000;

    /** Waiting longer than this to be run, a try is given up on: minutes. */
    public const MOST_WAIT = 25;

    /**
     * The challenge, checked: which, and what of it is changed.
     *
     * @param  callable(string): never  $say
     * @return array{from: string, title?: string, task?: string, seconds?: int, within?: int}
     */
    public static function clean(mixed $given, callable $say): array
    {
        $given = is_array($given) ? $given : [];
        $from = $given['from'] ?? null;

        if (! is_string($from) || ! in_array($from, self::FROM, true)) {
            $say('"challenge" names one of the robot challenges: {"from": "'.implode('" | "', self::FROM).'"}.');
        }

        return self::kept($given, $from);
    }

    /**
     * What is written so far of a question still being written.
     *
     * @return array{from: string, title?: string, task?: string, seconds?: int, within?: int}
     */
    public static function draft(mixed $given): array
    {
        $given = is_array($given) ? $given : [];
        $from = in_array($given['from'] ?? null, self::FROM, true) ? (string) $given['from'] : self::FROM[0];

        return self::kept($given, $from);
    }

    /**
     * @param  array<array-key, mixed>  $given
     * @return array{from: string, title?: string, task?: string, seconds?: int, within?: int}
     */
    private static function kept(array $given, string $from): array
    {
        $words = fn (string $key, int $most) => is_string($given[$key] ?? null) ? mb_substr(trim($given[$key]), 0, $most) : '';
        $number = fn (string $key, int $low, int $high) => is_numeric($given[$key] ?? null)
            ? max($low, min($high, (int) round((float) $given[$key])))
            : null;

        /** @var array{from: string, title?: string, task?: string, seconds?: int, within?: int} */
        return array_filter([
            'from' => $from,
            'title' => $words('title', 120),
            'task' => $words('task', 1000),
            'seconds' => $number('seconds', 5, 300),
            'within' => $from === 'stop' ? $number('within', 1, 50) : null,
        ], fn ($value) => $value !== null && $value !== '');
    }

    /** Whether a program handed in has the shape one takes: its blocks, and nothing else. */
    public static function handedIn(mixed $answer): bool
    {
        return is_array($answer)
            && array_keys($answer) === ['blocks']
            && is_array($answer['blocks'])
            && strlen((string) json_encode($answer['blocks'])) <= self::MOST_BYTES;
    }

    /** Whether an answer as kept has the shape it should. */
    public static function fits(mixed $answer): bool
    {
        if (! is_array($answer) || array_keys($answer) !== ['tries'] || ! is_array($answer['tries']) || ! array_is_list($answer['tries'])) {
            return false;
        }

        foreach ($answer['tries'] as $try) {
            if (! is_array($try) || ! is_array($try['blocks'] ?? null)) {
                return false;
            }
        }

        return count($answer['tries']) <= self::MOST_TRIES;
    }

    /**
     * Its best try as the server judged it: passed first, then the most of
     * the marks. Null with none judged yet.
     *
     * @return array{passed: bool, score: float, story: string, at: float}|null
     */
    public static function best(mixed $answer): ?array
    {
        $best = null;

        foreach (self::fits($answer) ? $answer['tries'] : [] as $try) {
            $outcome = $try['outcome'] ?? null;

            if (! is_array($outcome) || ($outcome['failed'] ?? false)) {
                continue;
            }

            if ($best === null || [$outcome['passed'], $outcome['score']] > [$best['passed'], $best['score']]) {
                $best = $outcome;
            }
        }

        return $best === null ? null : [
            'passed' => (bool) $best['passed'],
            'score' => (float) $best['score'],
            'story' => (string) $best['story'],
            'at' => (float) $best['at'],
        ];
    }

    /**
     * The tries waiting to be run for longer than any should: the queue or
     * the browser down. Their indexes.
     *
     * @return list<int>
     */
    public static function stuck(mixed $answer, \DateTimeInterface $now): array
    {
        $stuck = [];

        foreach (self::fits($answer) ? $answer['tries'] : [] as $at => $try) {
            $since = strtotime((string) ($try['at'] ?? ''));

            if (($try['checking'] ?? false) === true && $since !== false && $now->getTimestamp() - $since > self::MOST_WAIT * 60) {
                $stuck[] = (int) $at;
            }
        }

        return $stuck;
    }

    /** Whether a try of it is being run now. */
    public static function checking(mixed $answer): bool
    {
        return self::fits($answer) && in_array(true, array_column($answer['tries'], 'checking'), true);
    }

    /** The share of the marks its best try came to, 0 to 1. */
    public static function share(mixed $answer): float
    {
        return (float) (self::best($answer)['score'] ?? 0);
    }

    /**
     * Its tries as the page is told of them: when, whether still being run,
     * and what came of each -- not their blocks again.
     *
     * @return list<array{at: string, checking: bool, outcome: array<array-key, mixed>|null}>
     */
    public static function tries(mixed $answer): array
    {
        return array_values(array_map(fn (array $try) => [
            'at' => (string) ($try['at'] ?? ''),
            'checking' => ($try['checking'] ?? false) === true,
            'outcome' => is_array($try['outcome'] ?? null) ? $try['outcome'] : null,
        ], self::fits($answer) ? $answer['tries'] : []));
    }

    /**
     * What the run in the physics said, checked: an outcome, or why it
     * couldn't be run (kept as failed: it counts for nothing).
     *
     * @return array{passed: bool, score: float, story: string, at: float, failed?: true}
     */
    public static function outcome(mixed $said): array
    {
        if (is_array($said) && is_bool($said['passed'] ?? null) && is_numeric($said['score'] ?? null)
            && is_string($said['story'] ?? null) && is_numeric($said['at'] ?? null)) {
            return [
                'passed' => $said['passed'],
                'score' => max(0.0, min(1.0, (float) $said['score'])),
                'story' => mb_substr($said['story'], 0, 500),
                'at' => max(0.0, round((float) $said['at'], 2)),
            ];
        }

        $why = is_array($said) && is_string($said['error'] ?? null) ? $said['error'] : 'it said nothing the app could read';

        return self::failed($why);
    }

    /**
     * A try that couldn't be run.
     *
     * @return array{passed: false, score: float, story: string, at: float, failed: true}
     */
    public static function failed(string $why): array
    {
        return [
            'passed' => false,
            'score' => 0.0,
            'story' => 'It couldn’t be run: '.mb_substr($why, 0, 300).'. Hand it in again.',
            'at' => 0.0,
            'failed' => true,
        ];
    }

    /**
     * The right answer in words, for a printed exercise and an export.
     *
     * @param  array<string, mixed>  $question
     */
    public static function answerWords(array $question): string
    {
        return 'A program that passes the robot challenge "'.($question['challenge']['title'] ?? $question['challenge']['from'] ?? '').'", run in the physics.';
    }
}
