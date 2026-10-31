<?php

namespace App\Jobs;

use App\Models\Drive\DriveFile;
use App\Support\Drive\Thumbnails;
use Illuminate\Contracts\Queue\ShouldBeUnique;
use Illuminate\Contracts\Queue\ShouldQueue;
use Illuminate\Foundation\Queue\Queueable;

/**
 * A Drive picture's small copy made (Thumbnails::make), asked for by the
 * grid when it has none yet: by a worker, once however many cards ask, so a
 * folder of large photos never holds up the app's own requests.
 */
class MakeThumbnail implements ShouldBeUnique, ShouldQueue
{
    use Queueable;

    public int $timeout = 120;

    public int $tries = 1;

    /** Asked again and again while it waits, made once. */
    public int $uniqueFor = 600;

    public function __construct(public int $fileId) {}

    public function uniqueId(): string
    {
        return (string) $this->fileId;
    }

    public function handle(): void
    {
        $file = DriveFile::find($this->fileId);

        if ($file !== null && Thumbnails::kept($file) === null) {
            rescue(fn () => Thumbnails::make($file));
        }
    }
}
