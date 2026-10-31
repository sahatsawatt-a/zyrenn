<?php

namespace App\Jobs;

use App\Models\Drive\DriveFile;
use App\Support\Media\Media;
use Illuminate\Contracts\Queue\ShouldBeUnique;
use Illuminate\Contracts\Queue\ShouldQueue;
use Illuminate\Foundation\Queue\Queueable;
use Illuminate\Support\Facades\Cache;
use Throwable;

/**
 * A video's poster made (Media::makePoster), asked for by the Drive's grid
 * when it has none yet: on the media editor's queue, away from the page's
 * request, once however many cards ask.
 */
class MakeVideoPoster implements ShouldBeUnique, ShouldQueue
{
    use Queueable;

    public int $timeout = 300;

    public int $tries = 1;

    /** Asked again and again while it waits, made once. */
    public int $uniqueFor = 600;

    public function __construct(public int $fileId)
    {
        $this->onQueue('media');
    }

    public function uniqueId(): string
    {
        return (string) $this->fileId;
    }

    public function handle(): void
    {
        $file = DriveFile::find($this->fileId);

        if ($file?->kind !== 'video' || Media::hasPoster($file)) {
            return;
        }

        try {
            Media::makePoster($file);
        } catch (Throwable $problem) {
            // Not tried again by drive:posters for a day: one that cannot be
            // drawn would otherwise take a place in every batch
            Cache::put(self::failedKey($file), true, now()->addDay());
            report($problem);
        }
    }

    /** Remembers a poster that could not be made, for these bytes of the file. */
    public static function failedKey(DriveFile $file): string
    {
        return 'video-poster-failed:'.$file->id.':'.md5($file->path);
    }
}
