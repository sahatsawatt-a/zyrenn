<?php

namespace App\Jobs;

use App\Models\Drive\DriveFile;
use App\Support\Drive\TranscriptMeasure;
use Illuminate\Contracts\Queue\ShouldQueue;
use Illuminate\Foundation\Queue\Queueable;

/**
 * A recording's runs of speech-to-text measured against its ground truth
 * (TranscriptMeasure), away from whoever saved it: a long one takes a
 * moment. Asked again when the truth changes or a new run is done.
 */
class MeasureTranscriptRuns implements ShouldQueue
{
    use Queueable;

    public int $timeout = 300;

    public int $tries = 1;

    public function __construct(public int $fileId) {}

    public function handle(): void
    {
        $file = DriveFile::find($this->fileId);

        if ($file !== null) {
            TranscriptMeasure::file($file);
        }
    }
}
