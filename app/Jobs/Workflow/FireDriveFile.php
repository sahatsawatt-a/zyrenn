<?php

namespace App\Jobs\Workflow;

use App\Models\Drive\DriveFile;
use App\Models\Workflow\WorkflowRun;
use App\Support\Workflow\Inbound\DriveWatch;
use Illuminate\Contracts\Queue\ShouldQueue;
use Illuminate\Foundation\Queue\Queueable;

/** A file come into a Drive, told to what listens for it. */
class FireDriveFile implements ShouldQueue
{
    use Queueable;

    public function __construct(
        public int $file,
        public ?int $origin = null,
    ) {}

    public function handle(): void
    {
        if (($file = DriveFile::find($this->file)) !== null) {
            DriveWatch::fire($file, $this->origin ? WorkflowRun::find($this->origin) : null);
        }
    }
}
