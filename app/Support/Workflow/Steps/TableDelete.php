<?php

namespace App\Support\Workflow\Steps;

use App\Events\TableChanged;
use App\Support\Live\Live;
use App\Support\Table\TableStorage;

/**
 * Delete a row, found by its id. A row already gone fails the step, as a row
 * to change that isn't there does.
 */
final class TableDelete implements Step
{
    public function run(StepContext $step): StepResult
    {
        $table = TableSteps::table($step);
        $id = $step->template('row');

        if (! is_numeric($id)) {
            throw new StepFailed('The row id should be a number, not '.json_encode($id).'.');
        }

        if (TableStorage::deleteRows($table, [(int) $id]) === 0) {
            throw new StepFailed("This table has no row {$id}.");
        }

        Live::tellEveryone(new TableChanged($table, 'rows.deleted', ['ids' => [(int) $id]]));

        return new StepResult(['deleted' => (int) $id]);
    }
}
