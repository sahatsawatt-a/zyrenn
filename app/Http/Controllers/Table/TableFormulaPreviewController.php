<?php

namespace App\Http\Controllers\Table;

use App\Http\Controllers\Controller;
use App\Models\Table\Table;
use App\Models\Table\TableColumn;
use App\Support\Formula\Functions;
use App\Support\Table\TableFormulas;
use App\Support\Table\TableStorage;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Gate;
use Illuminate\Validation\Rule;

class TableFormulaPreviewController extends Controller
{
    /** How many rows a formula is tried on while it is written. */
    public const ROWS = 5;

    /**
     * A formula as it is being written: what is wrong with it, or what it
     * comes to on the table's first rows -- each beside the row's own name --
     * and what it can use: the table's fields and parameters, and the
     * functions, as the evaluator has them.
     */
    public function __invoke(Request $request, Table $table): JsonResponse
    {
        Gate::authorize('view', $table);

        $validated = $request->validate([
            'expression' => ['nullable', 'string', 'max:2000'],
            'column' => ['nullable', 'string', Rule::in($table->columns->pluck('name'))],
        ]);

        $rows = TableStorage::page($table, self::ROWS)['rows'];
        // A row is known by its first field of words, or else its first field
        $named = $table->columns->first(fn (TableColumn $column) => in_array($column->type, ['varchar', 'text'], true))
            ?? $table->columns->firstWhere('is_primary', true)
            ?? $table->columns->first();
        $tried = TableFormulas::preview($table, (string) ($validated['expression'] ?? ''), $validated['column'] ?? null, $rows);

        return response()->json([
            'problem' => $tried['problem'],
            'rows' => array_map(fn (array $row, mixed $value) => [
                'id' => $row['id'] ?? null,
                'name' => $named ? self::words($row[$named->name] ?? null) : '',
                'value' => $value,
            ], $rows, $tried['values'] ?: array_fill(0, count($rows), null)),
            'fields' => $table->columns
                ->reject(fn (TableColumn $column) => $column->name === ($validated['column'] ?? null))
                ->map(fn (TableColumn $column) => ['name' => $column->name, 'label' => $column->label, 'type' => $column->type, 'primary' => $column->is_primary])
                ->values(),
            'parameters' => array_map(fn (array $one) => (string) $one['name'], $table->parameters ?? []),
            'functions' => Functions::SIGNATURES,
        ]);
    }

    /** A row's name as words: what its first field holds. */
    private static function words(mixed $value): string
    {
        return is_scalar($value) ? mb_strimwidth((string) $value, 0, 60, '…') : '';
    }
}
