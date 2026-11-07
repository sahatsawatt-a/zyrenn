<?php

namespace App\Jobs;

use App\Models\Browser\BrowserRun;
use App\Support\Browser\FilmFrames;
use Illuminate\Contracts\Queue\ShouldBeUnique;
use Illuminate\Contracts\Queue\ShouldQueue;
use Illuminate\Foundation\Queue\Queueable;

/**
 * A filmed run's frame strips made (FilmFrames) once it has ended: on the
 * media queue, away from the browser checks' own, once however often asked.
 */
class MakeFilmFrames implements ShouldBeUnique, ShouldQueue
{
    use Queueable;

    public int $timeout = 300;

    public int $tries = 1;

    public int $uniqueFor = 600;

    public function __construct(public int $runId)
    {
        $this->onQueue('media');
    }

    public function uniqueId(): string
    {
        return (string) $this->runId;
    }

    public function handle(): void
    {
        $run = BrowserRun::with(['suite', 'creator'])->find($this->runId);

        if ($run !== null && $run->ended()) {
            FilmFrames::make($run);
        }
    }
}
