<?php

namespace App\Support\Workflow\Steps;

use App\Support\Spreadsheet\DriveSheets;
use App\Support\Spreadsheet\Workbook;
use PhpOffice\PhpSpreadsheet\Cell\Coordinate;
use RuntimeException;

/**
 * Spreadsheet: read rows -- one sheet of a Drive spreadsheet (Excel,
 * OpenDocument, CSV, Numbers), or a range of it, as rows: each a record named
 * by its first row (as the CSV step names them), or a list. Numbers come as
 * numbers, dates as "YYYY-MM-DD HH:MM:SS", a formula as what it gives.
 */
final class DriveSheetRead implements Step
{
    public function run(StepContext $step): StepResult
    {
        $file = DriveSteps::file($step);

        if (! DriveSheets::wanted($file)) {
            throw new StepFailed('"'.$file->name.'" isn\'t a spreadsheet this can read.');
        }

        try {
            $names = array_column(DriveSheets::book($file)['sheets'], 'name');
            $which = trim($step->text('sheet'));
            $sheet = DriveSheets::sheet($file, $which === '' ? 0 : $which);
        } catch (RuntimeException $e) {
            throw new StepFailed($e->getMessage());
        }

        $raw = $step->setting('values') === 'raw';
        $grid = $raw
            ? array_values(array_map(fn (array $row) => array_values(array_map(fn (?array $cell) => $cell['f'] ?? $cell['n'] ?? $cell['v'] ?? null, $row)), $sheet['grid']))
            : Workbook::values($sheet);
        $range = strtoupper(str_replace('$', '', trim($step->text('range'))));

        if ($range !== '') {
            if (! preg_match('/^[A-Z]{1,3}\d+:[A-Z]{1,3}\d+$/', $range)) {
                throw new StepFailed('"Range" is named like A1:H40.');
            }

            [[$c1, $r1], [$c2, $r2]] = Coordinate::rangeBoundaries($range);
            $grid = array_map(
                fn (array $row) => array_pad(array_slice($row, $c1 - 1, $c2 - $c1 + 1), $c2 - $c1 + 1, null),
                array_slice($grid, $r1 - 1, $r2 - $r1 + 1),
            );
        }

        // Rows with nothing in them are no rows when skip_empty isn't keep
        if ($step->setting('skip_empty') !== 'keep') {
            $grid = array_values(array_filter($grid, fn (array $row) => array_filter($row, fn ($cell) => $cell !== null && $cell !== '') !== []));
        }
        $limit = max(1, min(5000, (int) ($step->setting('limit') ?: 1000)));

        if ($step->setting('header') === 'none') {
            $rows = array_slice($grid, 0, $limit);

            return new StepResult(['rows' => $rows, 'columns' => [], 'count' => count($rows), 'sheet' => $sheet['name'], 'sheets' => $names, 'more' => count($grid) > $limit]);
        }

        $columns = CsvStep::names(array_map(fn ($cell) => (string) $cell, array_shift($grid) ?? []));
        $records = array_map(function (array $row) use ($columns) {
            $record = [];

            foreach ($columns as $at => $name) {
                $record[$name] = $row[$at] ?? null;
            }

            return $record;
        }, array_slice($grid, 0, $limit));

        return new StepResult([
            'rows' => $records,
            'columns' => $columns,
            'count' => count($records),
            'sheet' => $sheet['name'],
            'sheets' => $names,
            'more' => count($grid) > $limit,
        ]);
    }
}
