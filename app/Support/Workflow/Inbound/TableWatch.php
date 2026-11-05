<?php

namespace App\Support\Workflow\Inbound;

use App\Jobs\Workflow\FireTableRow;
use App\Models\Table\Table;
use App\Models\Workflow\WorkflowListener;
use App\Models\Workflow\WorkflowRun;
use App\Support\Table\TableStorage;
use App\Support\Workflow\Engine;
use App\Support\Workflow\Ingest;
use App\Support\Workflow\Listeners;

/**
 * Workflows started by a table's rows. A row added or changed is told after it
 * settles, so typing into a row starts one run with what was typed in the end,
 * not a run for each letter. A workflow never starts itself by writing to the
 * table it watches, and runs that set each other off stop at Engine::MAX_DEPTH.
 */
final class TableWatch
{
    /** How long a row is left alone before it counts as written. */
    public const SETTLES_AFTER = 20;

    public const ADDED = 'added';

    public const CHANGED = 'changed';

    public const DELETED = 'deleted';

    /** A row was just added or changed. */
    public static function written(Table $table, int $id, string $what): void
    {
        if (self::heard($table)) {
            FireTableRow::dispatch($table->id, $id, $what, Engine::$stepping?->id)
                ->delay(now()->addSeconds(self::SETTLES_AFTER))
                ->afterCommit();
        }
    }

    /**
     * Rows that are about to go, read while they still can be.
     *
     * @param  list<int>  $ids
     */
    public static function deleting(Table $table, array $ids): void
    {
        if (! self::heard($table)) {
            return;
        }

        foreach ($ids as $id) {
            if (($row = TableStorage::row($table, $id)) !== null) {
                self::fire($table, $row, self::DELETED, Engine::$stepping, (string) microtime(true));
            }
        }
    }

    /**
     * Starts what listens to this table for this.
     *
     * @param  array<string, mixed>  $row
     */
    public static function fire(Table $table, array $row, string $what, ?WorkflowRun $origin, string $stamp): int
    {
        return Ingest::fire(
            "table:{$table->ref_id}",
            "{$what}:{$row['id']}:{$stamp}",
            [
                'event' => $what,
                'row' => $row,
                'table' => ['ref_id' => $table->ref_id, 'title' => $table->title],
            ],
            Listeners::for('table', $table->ref_id),
            // Only a workflow of the table's own owner can hear it, whatever was saved in its settings
            fn (WorkflowListener $listener) => DriveWatch::key($listener->workflow->owner()) === DriveWatch::key($table->owner())
                && $listener->workflow_id !== $origin?->workflow_id
                && in_array($listener->settings['on'] ?? self::ADDED, [$what, 'any'], true),
            $origin,
        );
    }

    private static function heard(Table $table): bool
    {
        return WorkflowListener::where('kind', 'table')->where('key', $table->ref_id)->exists();
    }
}
