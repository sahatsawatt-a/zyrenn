<?php

namespace App\Jobs;

use App\Models\Browser\BrowserRun;
use App\Models\User;
use App\Support\Browser\FilmJoin;
use Illuminate\Contracts\Queue\ShouldQueue;
use Illuminate\Foundation\Queue\Queueable;

/**
 * A demo's films joined (FilmJoin): prepared on the media queue, where how
 * long each film is can be asked of the media service, then made as a render.
 */
class JoinFilms implements ShouldQueue
{
    use Queueable;

    public int $timeout = 300;

    public int $tries = 1;

    public function __construct(public int $runId, public int $userId, public string $joinId)
    {
        $this->onQueue('media');
    }

    public function handle(): void
    {
        $run = BrowserRun::with('suite')->find($this->runId);
        $by = User::find($this->userId);

        if ($run !== null && $by !== null) {
            FilmJoin::prepare($run, $by, $this->joinId);
        }
    }
}
