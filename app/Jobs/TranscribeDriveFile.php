<?php

namespace App\Jobs;

use App\Models\Drive\Transcript;
use App\Support\Drive\Transcribing;
use App\Support\Whisper\Whisper;
use Illuminate\Contracts\Queue\ShouldQueue;
use Illuminate\Foundation\Queue\Queueable;
use Throwable;

/**
 * A Drive recording made into words (Transcribing), away from whoever asked:
 * a long one takes minutes. On the slow-work worker's queue with browser
 * checks and MP4s, one at a time -- never beside a workflow step a customer
 * is waiting on, nor several at once on a machine short of memory. Run once:
 * transcribing again is asked for by hand.
 */
class TranscribeDriveFile implements ShouldQueue
{
    use Queueable;

    public int $timeout = Whisper::TIMEOUT + 60;

    public int $tries = 1;

    public function __construct(public int $transcriptId)
    {
        $this->onQueue(RunBrowserChecks::QUEUE);
    }

    public function handle(): void
    {
        $transcript = Transcript::find($this->transcriptId);

        if ($transcript !== null) {
            Transcribing::run($transcript);
        }
    }

    /**
     * Stopped without reaching its own end -- run out of time, the worker
     * killed or restarted: said on the transcript, so the page doesn't show
     * it working for ever. One already done, or started again, is left be.
     */
    public function failed(?Throwable $e = null): void
    {
        $transcript = Transcript::find($this->transcriptId);

        if ($transcript?->going()) {
            Transcribing::fail($transcript, 'It stopped before it finished. Try again.');
        }
    }
}
