<?php

namespace App\Mcp\Tools\Drive;

use App\Models\Drive\DriveFile;
use App\Support\Spreadsheet\DriveSheets;
use PhpOffice\PhpSpreadsheet\Cell\Coordinate;
use RuntimeException;

/**
 * A Drive spreadsheet read over MCP in parts: its sheets with their used
 * ranges, then a sheet's cells by range or page, each cell as short as it
 * can be -- the text it shows, or with its formula, number, link and note
 * when it has them. Shared by get-file and edit-spreadsheet.
 */
trait ReadsSheets
{
    /** Rows in a page of a sheet. */
    protected int $sheetPage = 100;

    /** The most cells handed back at once. */
    protected int $mostCells = 3000;

    /**
     * Its sheets, without their cells.
     *
     * @return list<array<string, mixed>>
     */
    protected function sheetList(DriveFile $file): array
    {
        return array_map(fn (array $sheet) => array_filter([
            'name' => $sheet['name'],
            'range' => $sheet['range'],
            'rows' => $sheet['rows'],
            'cols' => $sheet['cols'],
            'hidden' => $sheet['hidden'] ?: null,
            'cut' => $sheet['cut'] ? 'only its first '.$sheet['rows'].' rows are read' : null,
            'frozen' => $sheet['freeze'],
        ], fn ($one) => $one !== null), DriveSheets::book($file)['sheets']);
    }

    /**
     * A sheet's cells within `$range` ("A1:H40"), or its page `$page` (from
     * 1) of rows: the rows that have anything, each with its cells by column.
     *
     * @return array<string, mixed>
     *
     * @throws RuntimeException
     */
    protected function sheetCells(DriveFile $file, int|string $which, ?string $range, int $page = 1): array
    {
        $sheet = DriveSheets::sheet($file, $which);
        // Read back from JSON: a number, made an int
        $cols = max(1, (int) $sheet['cols']);
        $rowCount = (int) $sheet['rows'];

        if ($range !== null && $range !== '') {
            $range = strtoupper(str_replace('$', '', trim($range)));

            if (preg_match('/^[A-Z]{1,3}\d+$/', $range)) {
                $range .= ':'.$range;
            }

            if (! preg_match('/^[A-Z]{1,3}\d+:[A-Z]{1,3}\d+$/', $range)) {
                throw new RuntimeException('A range is named like "A1:H40".');
            }

            [[$c1, $r1], [$c2, $r2]] = Coordinate::rangeBoundaries($range);
        } else {
            [$c1, $c2] = [1, $cols];
            $r1 = ($page - 1) * $this->sheetPage + 1;
            $r2 = $r1 + $this->sheetPage - 1;
        }

        $c2 = min($c2, $cols);
        $r2 = min($r2, max($rowCount, $r1));
        $wide = max(1, $c2 - $c1 + 1);

        // At most so many cells: fewer rows when the sheet is wide
        if (($r2 - $r1 + 1) * $wide > $this->mostCells) {
            $r2 = $r1 + intdiv($this->mostCells, $wide) - 1;
        }

        $rows = [];

        for ($row = $r1; $row <= $r2; $row++) {
            $cells = [];

            for ($col = $c1; $col <= $c2; $col++) {
                $cell = $sheet['grid'][$row - 1][$col - 1] ?? null;

                if ($cell === null || ($cell['v'] === '' && ! isset($cell['f']) && ! isset($cell['l']) && ! isset($cell['c']))) {
                    continue;
                }

                $cells[Coordinate::stringFromColumnIndex($col)] = self::shortCell($cell);
            }

            if ($cells !== []) {
                $rows[] = ['row' => $row, 'cells' => $cells];
            }
        }

        $shown = Coordinate::stringFromColumnIndex($c1).$r1.':'.Coordinate::stringFromColumnIndex($c2).$r2;
        $merges = array_values(array_filter($sheet['merges'], function (string $merge) use ($r1, $r2) {
            [[, $top], [, $end]] = Coordinate::rangeBoundaries($merge);

            return $end >= $r1 && $top <= $r2;
        }));

        return array_filter([
            'sheet' => $sheet['name'],
            'range' => $shown,
            'used_range' => $sheet['range'],
            'more_rows' => $r2 < $rowCount ? 'rows '.($r2 + 1).'-'.$rowCount.' are left: ask for range "A'.($r2 + 1).':…" or page '.(intdiv($r2, $this->sheetPage) + 1) : null,
            'rows' => $rows,
            'merges' => $merges ?: null,
            'pictures' => array_map(fn (array $p) => ['n' => $p['n'] ?? null, 'at' => $p['at'], 'x' => $p['x'], 'y' => $p['y'], 'width' => $p['w'], 'height' => $p['h'], 'name' => $p['name']], $sheet['pictures']) ?: null,
        ], fn ($one) => $one !== null);
    }

    /**
     * A cell as short as it can be: the text it shows alone, or that with
     * what else it has.
     *
     * @param  array<string, mixed>  $cell
     * @return string|array<string, mixed>
     */
    protected static function shortCell(array $cell): string|array
    {
        $more = array_filter([
            'formula' => $cell['f'] ?? null,
            'value' => $cell['n'] ?? null,
            'link' => $cell['l'] ?? null,
            'note' => $cell['c'] ?? null,
        ], fn ($one) => $one !== null);

        return $more === [] ? (string) $cell['v'] : ['shows' => (string) $cell['v'], ...$more];
    }

    /**
     * What `$touched` cells show now, after an edit: at most 200.
     *
     * @param  list<array{sheet: string, range: string}>  $touched
     * @return array<string, array<string, string|array<string, mixed>>>
     */
    protected function touchedCells(DriveFile $file, array $touched): array
    {
        $shown = [];
        $count = 0;

        foreach ($touched as $one) {
            if (! preg_match('/^[A-Z]+\d+(:[A-Z]+\d+)?$/', $one['range'])) {
                continue;
            }

            try {
                $sheet = DriveSheets::sheet($file, $one['sheet']);
            } catch (RuntimeException) {
                continue;
            }

            $range = str_contains($one['range'], ':') ? $one['range'] : $one['range'].':'.$one['range'];
            [[$c1, $r1], [$c2, $r2]] = Coordinate::rangeBoundaries($range);

            for ($row = $r1; $row <= $r2; $row++) {
                for ($col = $c1; $col <= $c2; $col++) {
                    if (++$count > 200) {
                        return $shown;
                    }

                    $cell = $sheet['grid'][$row - 1][$col - 1] ?? null;
                    $shown[$one['sheet']][Coordinate::stringFromColumnIndex($col).$row] = $cell === null ? '' : self::shortCell($cell);
                }
            }
        }

        return $shown;
    }
}
