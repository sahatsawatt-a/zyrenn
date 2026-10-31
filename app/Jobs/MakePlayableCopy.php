<?php

namespace App\Jobs;

use App\Models\Drive\DriveFile;
use App\Support\Drive\PlayableCopy;
use Illuminate\Contracts\Queue\ShouldQueue;
use Illuminate\Foundation\Queue\Queueable;
use Throwable;

/**
 * A copy every browser plays made of a video just put in the Drive
 * (PlayableCopy), on the media editor's queue (the `media-worker` service):
 * a long one takes minutes, and the media service makes one thing at a time
 * anyway. Should it fail, the original is still what is played.
 */
class MakePlayableCopy implements ShouldQueue
{
    use Queueable;

    public int $timeout = 1800;

    public int $tries = 1;

    public function __construct(public int $fileId)
    {
        $this->onQueue('media');
    }

    public function handle(): void
    {
        $file = DriveFile::find($this->fileId);

        if ($file === null) {
            return;
        }

        try {
            PlayableCopy::make($file);
        } catch (Throwable $problem) {
            // Said failed on the file; the command tries again
            report($problem);
        }
    }
}
