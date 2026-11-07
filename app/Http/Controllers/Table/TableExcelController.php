<?php

namespace App\Http\Controllers\Table;

use App\Http\Controllers\Controller;
use App\Models\Table\Table;
use App\Models\Table\TableColumn;
use App\Support\Table\TableStorage;
use DateTimeImmutable;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Gate;
use Illuminate\Support\Str;
use OpenSpout\Common\Entity\Cell;
use OpenSpout\Common\Entity\Cell\StringCell;
use OpenSpout\Common\Entity\Row;
use OpenSpout\Common\Entity\Style\Style;
use OpenSpout\Writer\XLSX\Writer;
use Symfony\Component\HttpFoundation\BinaryFileResponse;
use Symfony\Component\HttpFoundation\HeaderUtils;

class TableExcelController extends Controller
{
    /** The most rows one download takes: a table's grid shows no more. */
    public const MOST_ROWS = 50000;

    /**
     * The rows and columns the page shows -- its search, filters and order
     * kept, as for a CSV -- as an Excel workbook, each value in a cell of its
     * kind: numbers as numbers (money in its symbol and decimal places, a
     * percent as one), dates as dates, yes or no as such, the rest as words.
     */
    public function store(Request $request, Table $table): BinaryFileResponse
    {
        Gate::authorize('view', $table);

        $validated = $request->validate([
            'columns' => ['required', 'array', 'max:200'],
            'columns.*' => ['string', 'max:64'],
            'rows' => ['present', 'array', 'max:'.self::MOST_ROWS],
            'rows.*' => ['integer'],
        ]);

        $byName = $table->columns()->get()->keyBy('name');
        $columns = array_values(array_filter(array_map(fn (string $name) => $byName->get($name), $validated['columns'])));
        $rows = collect(TableStorage::rows($table))->keyBy('id');

        $path = (string) tempnam(sys_get_temp_dir(), 'table-xlsx-');
        $writer = new Writer;
        $writer->openToFile($path);
        $writer->addRow(new Row(array_map(fn (TableColumn $column) => new StringCell($column->label, (new Style)->setFontBold()), $columns)));

        foreach ($validated['rows'] as $id) {
            if ($row = $rows->get($id)) {
                $writer->addRow(new Row(array_map(fn (TableColumn $column) => self::cell($column, $row[$column->name] ?? null), $columns)));
            }
        }

        $writer->close();
        $name = str_replace(['/', '\\'], '-', trim($table->title) ?: 'Table');

        return response()->download($path, $name.'.xlsx', [
            'Content-Type' => 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
            'Content-Disposition' => HeaderUtils::makeDisposition(HeaderUtils::DISPOSITION_ATTACHMENT, $name.'.xlsx', (Str::slug($name) ?: 'table').'.xlsx'),
            'Cache-Control' => 'private, no-store',
        ])->deleteFileAfterSend();
    }

    /**
     * One value as a cell of its column's kind.
     */
    private static function cell(TableColumn $column, mixed $value): Cell
    {
        if ($value === null || $value === '') {
            return Cell::fromValue(null);
        }

        $meta = $column->options_meta ?? [];
        $meta = array_is_list($meta) ? [] : $meta;
        $decimals = is_int($meta['decimals'] ?? null) ? $meta['decimals'] : null;
        $places = fn (int $usual) => ($decimals ?? $usual) > 0 ? '.'.str_repeat('0', $decimals ?? $usual) : '';

        return match (true) {
            in_array($column->type, ['integer', 'rating'], true) && is_numeric($value) => Cell::fromValue((int) $value),
            $column->type === 'numeric' && is_numeric($value) => Cell::fromValue((float) $value, $decimals === null ? null : (new Style)->setFormat('#,##0'.$places(0))),
            ($column->type === 'currency' || ($column->type === 'formula' && ($meta['currencySymbol'] ?? '') !== '')) && is_numeric($value) => Cell::fromValue(
                (float) $value,
                (new Style)->setFormat('"'.str_replace('"', '', (string) ($meta['currencySymbol'] ?? '$')).'"#,##0'.$places(2)),
            ),
            $column->type === 'percent' && is_numeric($value) => Cell::fromValue((float) $value / 100, (new Style)->setFormat('0'.$places(0).'%')),
            $column->type === 'formula' && is_numeric($value) => Cell::fromValue((float) $value, $decimals === null ? null : (new Style)->setFormat('#,##0'.$places(0))),
            $column->type === 'boolean' => Cell::fromValue((bool) $value),
            $column->type === 'date' && is_string($value) && ($date = DateTimeImmutable::createFromFormat('!Y-m-d', substr($value, 0, 10))) !== false => Cell::fromValue($date, (new Style)->setFormat('yyyy-mm-dd')),
            // Words always as words: Cell::fromValue would make "=..." a live formula,
            // and one member's text opens on another's machine
            default => new StringCell(self::words($value), null),
        };
    }

    /** Anything else as words: a list joined, a place by its name. */
    private static function words(mixed $value): string
    {
        return match (true) {
            is_array($value) && array_is_list($value) => implode(', ', array_map(fn ($one) => is_scalar($one) ? (string) $one : self::words($one), $value)),
            is_array($value) => (string) ($value['label'] ?? $value['name'] ?? json_encode($value, JSON_UNESCAPED_UNICODE)),
            is_bool($value) => $value ? 'Yes' : 'No',
            default => (string) $value,
        };
    }
}
