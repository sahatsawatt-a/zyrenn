<?php

namespace App\Jobs;

use App\Models\Exercise\ExerciseAttempt;
use App\Support\Chrome\Chrome;
use App\Support\Exercise\Attempts;
use App\Support\Exercise\RobotQuestion;
use App\Support\Exercise\Values;
use DateTimeInterface;
use Illuminate\Contracts\Queue\ShouldQueue;
use Illuminate\Foundation\Queue\Queueable;
use Illuminate\Queue\Middleware\WithoutOverlapping;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Str;
use Throwable;

/**
 * One program handed in for a robot challenge (#165), judged by the server's
 * own run of it: the app's headless Chrome opens the grading page
 * (/robots/grade/{token} on the built app, a single-use token for this
 * try's challenge and blocks), which plays it in the same physics the doer's page does -- the
 * same fixed ticks and step budget -- to the end, and says what came of it.
 * One at a time across the app: each waits its turn. What it said is kept
 * with the try (Attempts::judged); run past its time, or never, the try is
 * kept as one that couldn't be run.
 */
class GradeRobotTry implements ShouldQueue
{
    use Queueable;

    /** Where a grading page finds its challenge and blocks, by token. */
    public const KEY = 'robot-grade:';

    /** How long the page may run before it is given up on, ms. */
    public const PAGE_MS = 120_000;

    public int $timeout = 150;

    // The browser busy or the app between builds: asked again a little later
    public int $maxExceptions = 3;

    /** @var list<int> */
    public array $backoff = [20, 60];

    public function __construct(
        public int $attempt,
        public string $question,
        public int $try,
    ) {}

    /** @return list<object> */
    public function middleware(): array
    {
        return [(new WithoutOverlapping('robot-grade'))->releaseAfter(3)->expireAfter(180)];
    }

    /** Waiting its turn counts no tries: given up only after this long. */
    public function retryUntil(): DateTimeInterface
    {
        return now()->addMinutes(20);
    }

    public function handle(): void
    {
        $attempt = ExerciseAttempt::query()->find($this->attempt);
        $exercise = $attempt?->exercise;

        if ($attempt === null || $exercise === null) {
            return;
        }

        $question = collect(Values::allAsked($exercise->live(), $attempt->seed, $attempt->drawn ?? []))
            ->firstWhere('id', $this->question);
        $try = ($attempt->answers ?? [])[$this->question]['tries'][$this->try] ?? null;

        // Gone, or judged already
        if (! is_array($question) || ($question['kind'] ?? null) !== 'robot' || ! is_array($try) || ($try['checking'] ?? false) !== true) {
            return;
        }

        Attempts::judged($attempt, $exercise, $this->question, $this->try, self::run($question['challenge'], $try['blocks']));
    }

    /**
     * A program run on a challenge in the server's browser, and what came of it.
     *
     * @param  array<string, mixed>  $challenge
     * @param  array<array-key, mixed>  $blocks
     * @return array{passed: bool, score: float, story: string, at: float, failed?: true}
     *
     * @throws Throwable when the browser couldn't be asked: tried again
     */
    public static function run(array $challenge, array $blocks): array
    {
        $token = Str::random(40);
        Cache::put(self::KEY.$token, ['challenge' => $challenge, 'blocks' => $blocks], now()->addMinutes(5));

        try {
            $said = Chrome::post('/run', [
                // The built app's page, as every learner's is: nothing to compile first
                'url' => rtrim((string) config('services.chrome.built_origin'), '/').'/robots/grade/'.$token,
                'timeout' => self::PAGE_MS,
            ], (int) (self::PAGE_MS / 1000) + 20)->json('result');
        } finally {
            Cache::forget(self::KEY.$token);
        }

        return RobotQuestion::outcome(is_string($said) ? json_decode($said, true) : null);
    }

    /** Never run: the try is kept as one that couldn't be, to hand in again. */
    public function failed(?Throwable $error): void
    {
        $attempt = ExerciseAttempt::query()->find($this->attempt);

        if ($attempt?->exercise !== null) {
            Attempts::judged($attempt, $attempt->exercise, $this->question, $this->try, RobotQuestion::failed(
                $error !== null ? 'the server’s browser said “'.mb_substr($error->getMessage(), 0, 200).'”' : 'it ran out of time',
            ));
        }
    }
}
