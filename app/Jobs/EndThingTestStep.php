<?php

namespace App\Jobs;

use App\Models\Thing\Thing;
use App\Support\Things\ThingProblem;
use App\Support\Things\ThingTests;
use Illuminate\Contracts\Queue\ShouldQueue;
use Illuminate\Foundation\Queue\Queueable;

/**
 * A step of a thing's test whose time is up (#171): ended as it stands --
 * passed if it saw what it needed, failed with its likely cause if not --
 * unless what the thing said ended it already.
 */
class EndThingTestStep implements ShouldQueue
{
    use Queueable;

    public int $tries = 1;

    public function __construct(public int $thing, public string $run, public int $step) {}

    public function handle(): void
    {
        $thing = Thing::query()->find($this->thing);

        if ($thing === null) {
            return;
        }

        try {
            ThingTests::timeUp($thing, $this->run, $this->step);
        } catch (ThingProblem) {
            // Its part taken away meanwhile: the test is let go
            ThingTests::stop($thing);
        }
    }
}
