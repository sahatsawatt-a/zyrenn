<?php

namespace App\Support\Spreadsheet;

use PhpOffice\PhpSpreadsheet\Reader\IReadFilter;

/**
 * Reads each sheet only down to the row given for it, so a huge book is
 * read in part rather than not at all (Workbook::MOST_CELLS).
 */
final class ReadUpTo implements IReadFilter
{
    /** @param array<string, int> $lastRows a sheet's name to the last row read */
    public function __construct(private readonly array $lastRows) {}

    public function readCell(string $columnAddress, int $row, string $worksheetName = ''): bool
    {
        return $row <= ($this->lastRows[$worksheetName] ?? PHP_INT_MAX);
    }
}
