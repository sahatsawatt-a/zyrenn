<?php

namespace App\Jobs;

use App\Models\Drive\DriveFile;
use App\Support\Drive\PictureLooks;
use Illuminate\Contracts\Queue\ShouldQueue;
use Illuminate\Foundation\Queue\Queueable;

/**
 * A picture just put in the Drive, or changed, given its vector by the
 * picture model (PictureLooks), for "Find similar". A fraction of a second
 * on the GPU, so on the worker's own queue. Should the model be down, it is
 * tried twice more; after that the picture is looked at when someone asks
 * for its look-alikes, or by `php artisan drive:picture-vectors`.
 */
class MakePictureVector implements ShouldQueue
{
    use Queueable;

    public int $timeout = 150;

    public int $tries = 3;

    /** @var list<int> */
    public array $backoff = [30, 120];

    public function __construct(public int $fileId) {}

    public function handle(): void
    {
        $file = DriveFile::find($this->fileId);

        if ($file !== null) {
            PictureLooks::make([$file]);
        }
    }
}
