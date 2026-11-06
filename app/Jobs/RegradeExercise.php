<?php

namespace App\Jobs;

use App\Models\Exercise\Exercise;
use App\Models\User;
use App\Support\Exercise\ExerciseProblem;
use App\Support\Exercise\Regrade;
use Illuminate\Contracts\Queue\ShouldQueue;
use Illuminate\Foundation\Queue\Queueable;
use Illuminate\Support\Facades\Cache;
use Throwable;

/**
 * A regrade of an exercise with many tries (Support\Exercise\Regrade::INLINE),
 * on the queue so no page waits on it. Refused or stopped, it says why where
 * the exercise's Results look; either way it stops counting as running.
 */
class RegradeExercise implements ShouldQueue
{
    use Queueable;

    public int $timeout = 900;

    public int $tries = 1;

    public function __construct(
        public int $exercise,
        public int $by,
        public string $key,
    ) {}

    public function handle(): void
    {
        try {
            $exercise = Exercise::query()->find($this->exercise);
            $by = User::query()->find($this->by);

            if ($exercise === null || $by === null) {
                return;
            }

            Regrade::apply($exercise, $by, $this->key);
        } catch (ExerciseProblem $problem) {
            Regrade::stopped($this->exercise, $problem->getMessage());
        } finally {
            Cache::forget(Regrade::runningKey($this->exercise));
        }
    }

    public function failed(?Throwable $error): void
    {
        Regrade::stopped($this->exercise, 'The regrade stopped before it finished, so nothing changed. Try it again.');
    }
}
