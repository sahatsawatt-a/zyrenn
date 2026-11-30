<?php

namespace App\Http\Controllers\Table;

use App\Events\TableChanged;
use App\Http\Controllers\Controller;
use App\Models\Table\Table;
use App\Support\Live\Live;
use App\Support\Table\RowValues;
use App\Support\Table\TableLimits;
use App\Support\Table\TableStorage;
use App\Support\Workflow\Inbound\TableWatch;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Gate;
use Illuminate\Validation\ValidationException;
use RuntimeException;

/**
 * The rows of a table. The grid edits them in place and saves each change as
 * it goes, so every action here answers with JSON.
 */
class TableRowController extends Controller
{
    /**
     * Add an empty row at the end, and hand it back with the id it was given.
     */
    public function store(Table $table): JsonResponse
    {
        Gate::authorize('update', $table);

        $id = TableStorage::insertRow($table);
        $row = TableStorage::row($table, $id);

        Live::tell(new TableChanged($table, 'row', ['row' => $row]));

        return response()->json(['row' => $row], 201);
    }

    /**
     * Change one cell. The column is named by the grid, and has to be one the
     * table has; the value is stored the way that column's kind is stored.
     */
    public function update(Request $request, Table $table, int $row): JsonResponse
    {
        Gate::authorize('update', $table);

        $validated = $request->validate([
            'column' => ['required', 'string', 'max:64'],
            'value' => ['present'],
        ]);

        // Only a column this table has, and never the id the database gives out
        $column = $table->columns()
            ->where('name', $validated['column'])
            ->where('is_primary', false)
            ->first();

        if (! $column) {
            throw ValidationException::withMessages([
                'column' => __('This table has no column “:name” to write to.', ['name' => $validated['column']]),
            ]);
        }

        abort_unless(TableStorage::updateRow($table, $row, [$column->name => $validated['value']]), 404);

        $changed = TableStorage::row($table, $row);
        Live::tell(new TableChanged($table, 'row', ['row' => $changed]));

        // The row as it now is: its formulas worked out again from the new value
        return response()->json(['updated_at' => $table->updated_at, 'row' => $changed]);
    }

    /**
     * Copy a row, and put the copy at the end.
     */
    public function duplicate(Table $table, int $row): JsonResponse
    {
        Gate::authorize('update', $table);

        $source = DB::table(TableStorage::physicalName($table))->where('id', $row)->first();
        abort_unless($source !== null, 404);

        // A column that takes each value once is left empty in the copy
        $values = collect((array) $source)
            ->except(['id', 'created_at', 'updated_at'])
            ->all();

        foreach ($table->columns as $column) {
            if (TableLimits::uniqueOf($column) && array_key_exists($column->name, $values)) {
                $values[$column->name] = null;
            }
        }

        $id = DB::table(TableStorage::physicalName($table))
            ->insertGetId([...$values, 'created_at' => now(), 'updated_at' => now()]);
        $table->touch();
        TableWatch::written($table, $id, TableWatch::ADDED);
        $copy = TableStorage::row($table, $id);

        Live::tell(new TableChanged($table, 'row', ['row' => $copy]));

        return response()->json(['row' => $copy], 201);
    }

    /**
     * Put back rows that were deleted, undone by the one who did it: under the
     * ids they had, so they fall back into their places. A row already there
     * is left as it is.
     */
    public function restore(Request $request, Table $table): JsonResponse
    {
        Gate::authorize('update', $table);

        $validated = $request->validate([
            'rows' => ['required', 'array', 'max:1000'],
            'rows.*.id' => ['required', 'integer', 'min:1'],
            'rows.*.values' => ['present', 'array'],
        ]);

        $ids = array_map(fn (array $row) => TableStorage::restoreRow($table, $row['id'], $row['values']), $validated['rows']);
        $rows = array_values(array_filter(array_map(fn (int $id) => TableStorage::row($table, $id), $ids)));

        foreach ($rows as $row) {
            Live::tell(new TableChanged($table, 'row', ['row' => $row]));
        }

        return response()->json(['rows' => $rows], 201);
    }

    /**
     * Rows brought in from a file, at the end of the table. All of them or
     * none, and those looking at it told once rather than for each row.
     */
    public function import(Request $request, Table $table): JsonResponse
    {
        Gate::authorize('update', $table);

        $validated = $request->validate([
            'rows' => ['required', 'array', 'max:1000'],
            'rows.*' => ['array'],
        ]);

        try {
            $ids = DB::transaction(fn () => array_map(
                // A value repeated in a unique column comes in, and is marked in the grid to choose from
                fn (array $values) => TableStorage::insertRow($table, RowValues::of($table, $values), repeats: true),
                $validated['rows'],
            ));
        } catch (RuntimeException $problem) {
            return response()->json(['message' => $problem->getMessage()], 422);
        }

        Live::tell(new TableChanged($table, 'reload'));

        return response()->json([
            'rows' => array_values(array_filter(array_map(fn (int $id) => TableStorage::row($table, $id), $ids))),
        ], 201);
    }

    /**
     * Delete several rows at once.
     */
    public function destroy(Request $request, Table $table): JsonResponse
    {
        Gate::authorize('update', $table);

        $validated = $request->validate([
            'ids' => ['required', 'array', 'max:1000'],
            'ids.*' => ['integer'],
        ]);

        $deleted = TableStorage::deleteRows($table, $validated['ids']);

        Live::tell(new TableChanged($table, 'rows.deleted', ['ids' => array_map('intval', $validated['ids'])]));

        return response()->json(['deleted' => $deleted]);
    }
}
