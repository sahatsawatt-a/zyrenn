<?php

namespace App\Jobs\Workflow;

use App\Models\Table\Table;
use App\Models\Workflow\WorkflowRun;
use App\Support\Table\TableStorage;
use App\Support\Workflow\Inbound\TableWatch;
use Illuminate\Contracts\Queue\ShouldBeUniqueUntilProcessing;
use Illuminate\Contracts\Queue\ShouldQueue;
use Illuminate\Foundation\Queue\Queueable;

/**
 * A row left alone long enough to count as written. Only one waits for a row at
 * a time, so a row just added and then typed into starts one run, as added.
 */
class FireTableRow implements ShouldBeUniqueUntilProcessing, ShouldQueue
{
    use Queueable;

    public int $uniqueFor = 120;

    public function __construct(
        public int $table,
        public int $row,
        public string $what,
        public ?int $origin = null,
    ) {}

    public function uniqueId(): string
    {
        return "{$this->table}:{$this->row}";
    }

    public function handle(): void
    {
        $table = Table::find($this->table);
        $row = $table ? TableStorage::row($table, $this->row) : null;

        // Deleted while it settled: that has been told by now
        if ($table !== null && $row !== null) {
            TableWatch::fire($table, $row, $this->what, $this->origin ? WorkflowRun::find($this->origin) : null, (string) microtime(true));
        }
    }
}
