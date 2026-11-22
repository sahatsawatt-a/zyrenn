<?php

namespace App\Support\Spreadsheet;

use App\Events\SheetChanged;
use App\Models\Drive\DriveFile;
use App\Models\User;
use App\Support\Live\Live;
use PhpOffice\PhpSpreadsheet\Cell\Coordinate;
use RuntimeException;
use Throwable;

/**
 * Everyone with a spreadsheet open told what changed in it (SheetChanged),
 * so their grid follows without being opened again: an edit saved -- with
 * the cells it reached as they show now -- or other bytes put in its place.
 * The one who made a change in the app isn't told (they show it already).
 * Told once the answer has gone, so the one editing doesn't wait on it.
 */
final class SheetLive
{
    /** The most cells sent with an edit; past it, the others read the sheet again. */
    private const MOST_CELLS = 500;

    private const STRUCTURE = '/^(insert_|delete_|width|height|picture|add_)/';

    /**
     * Edits saved into `$file`, by `$by`, from the app or by Claude.
     *
     * @param  list<array{sheet: string, range: string}>  $touched
     */
    public static function edited(DriveFile $file, array $touched, ?User $by, string $via): void
    {
        self::later(function () use ($file, $touched, $by, $via) {
            $cells = [];
            $count = 0;
            $reload = false;

            foreach ($touched as $one) {
                if (preg_match(self::STRUCTURE, $one['range']) || ! preg_match('/^[A-Z]+\d+(:[A-Z]+\d+)?$/', $one['range'])) {
                    $reload = true;

                    continue;
                }

                try {
                    $sheet = DriveSheets::sheet($file, $one['sheet']);
                } catch (RuntimeException) {
                    $reload = true;

                    continue;
                }

                $range = str_contains($one['range'], ':') ? $one['range'] : $one['range'].':'.$one['range'];
                [[$c1, $r1], [$c2, $r2]] = Coordinate::rangeBoundaries($range);

                for ($row = $r1; $row <= $r2; $row++) {
                    for ($col = $c1; $col <= $c2; $col++) {
                        if (++$count > self::MOST_CELLS) {
                            $reload = true;

                            break 3;
                        }

                        $cells[$one['sheet']][Coordinate::stringFromColumnIndex($col).$row] = $sheet['grid'][$row - 1][$col - 1] ?? null;
                    }
                }
            }

            Live::tell(new SheetChanged($file, 'edited', [
                'version' => DriveSheets::version($file),
                'by' => ['id' => $by?->id, 'name' => $by?->name, 'via' => $via],
                'cells' => $cells === [] ? (object) [] : $cells,
                'reload' => $reload,
            ]));
        });
    }

    /** Other bytes put in its place, some other way than an edit. */
    public static function version(DriveFile $file): void
    {
        self::later(fn () => Live::tell(new SheetChanged($file, 'version', ['version' => DriveSheets::version($file)])));
    }

    /**
     * After the answer has gone, in a page request; at once elsewhere (MCP
     * over stdio, tinker, a queued job), whose deferred work waits for exit.
     */
    private static function later(\Closure $tell): void
    {
        $safely = function () use ($tell) {
            try {
                $tell();
            } catch (Throwable $problem) {
                report($problem);
            }
        };

        app()->runningInConsole() ? $safely() : defer($safely);
    }
}
