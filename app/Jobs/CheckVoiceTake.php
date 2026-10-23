<?php

namespace App\Jobs;

use App\Models\Voice\VoiceTake;
use App\Support\Voice\Voices;
use App\Support\Whisper\Whisper;
use Illuminate\Contracts\Queue\ShouldQueue;
use Illuminate\Foundation\Queue\Queueable;

/**
 * Checks one recorded sentence of a voice (#87): how it sounds, and what
 * speech-to-text hears in it against the sentence. On the checks queue, as
 * transcribing is, so the GPU takes one speech job at a time -- unless
 * services.tts.check_queue (VOICE_CHECK_QUEUE) names another.
 */
class CheckVoiceTake implements ShouldQueue
{
    use Queueable;

    public int $timeout = Whisper::TIMEOUT + 60;

    public int $tries = 1;

    public function __construct(public VoiceTake $take)
    {
        $queue = config('services.tts.check_queue');
        $this->onQueue(is_string($queue) && $queue !== '' ? $queue : RunBrowserChecks::QUEUE);
    }

    public function handle(): void
    {
        Voices::check($this->take);
    }
}
