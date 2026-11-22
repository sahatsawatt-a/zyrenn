<?php

namespace App\Jobs;

use App\Models\Drive\PdfExtract;
use App\Support\Drive\PdfExtracting;
use App\Support\Ocr\Ocr;
use Illuminate\Contracts\Queue\ShouldQueue;
use Illuminate\Foundation\Queue\Queueable;
use Throwable;

/**
 * A digital Drive PDF taken apart (#77), away from whoever uploaded it: its
 * text and pictures, no OCR -- seconds, a long one a minute. On the media
 * worker's queue with the Drive's other file work (playable copies, video
 * downloads), not behind a browser check. Run once: again is asked by hand.
 */
class ExtractPdf implements ShouldQueue
{
    use Queueable;

    public int $timeout = Ocr::EXTRACT_TIMEOUT + 120;

    public int $tries = 1;

    public function __construct(public int $extractId)
    {
        $this->onQueue('media');
    }

    public function handle(): void
    {
        $extract = PdfExtract::find($this->extractId);

        // Deleted with its file, so a file it always has
        if ($extract !== null) {
            PdfExtracting::run($extract);
        }
    }

    /** Stopped before its own end: said on the extract, so it isn't shown working for ever. */
    public function failed(?Throwable $e = null): void
    {
        $extract = PdfExtract::find($this->extractId);

        if ($extract?->going()) {
            PdfExtracting::fail($extract, 'It stopped before it finished. Try again.');
        }
    }
}
