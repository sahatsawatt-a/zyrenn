<?php

namespace App\Support\Spreadsheet;

use App\Models\Drive\DriveFile;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Storage;
use PhpOffice\PhpSpreadsheet\Cell\Coordinate;
use RuntimeException;

/**
 * A Drive spreadsheet as read (Workbook), kept on the local disk until its
 * bytes change: `drive-sheet/<file ref>/<version>/` holds `book.json` (its
 * sheets without their cells, and its looks), `sheet-<n>.json` (one sheet's
 * cells) and its pictures. Read once, then pages of it are handed out: to
 * the Drive's viewer (SheetController), MCP (get-file) and workflows.
 */
final class DriveSheets
{
    public const DIR = 'drive-sheet';

    /** What is kept changes shape now and then: a copy kept in an older shape is read again. */
    private const FORMAT = 2;

    /** The most rows handed out at once. */
    public const MOST_ROWS = 500;

    /** Whether `$file` is a spreadsheet this machine reads. */
    public static function wanted(DriveFile $file): bool
    {
        return Workbook::handles($file->name) || Workbook::handles('x.'.$file->ext);
    }

    /** Whether edits to it are saved in its own format; otherwise as a new xlsx beside it. */
    public static function writable(DriveFile $file): bool
    {
        return in_array(self::ext($file), SheetEdits::WRITERS_EXT, true);
    }

    /** Which bytes it has now: changes whenever it is saved. */
    public static function version(DriveFile $file): string
    {
        return substr($file->sha256 ?: hash('sha256', $file->path.'|'.$file->size), 0, 16);
    }

    /**
     * Its sheets without their cells -- `name`, `hidden`, `range`, `rows`,
     * `cols`, `cut`, `freeze` -- its looks, its version.
     *
     * @return array{version: string, sheets: list<array<string, mixed>>, styles: list<array<string, mixed>>, converted: bool}
     *
     * @throws RuntimeException when it can't be read
     */
    public static function book(DriveFile $file): array
    {
        $at = self::folder($file);
        $local = Storage::disk('local');

        if (! $local->exists($at.'/book.json')) {
            self::make($file);
        }

        return json_decode((string) $local->get($at.'/book.json'), true, flags: JSON_THROW_ON_ERROR);
    }

    /**
     * One sheet whole, by its number (from 0) or name.
     *
     * @return array<string, mixed>
     *
     * @throws RuntimeException
     */
    public static function sheet(DriveFile $file, int|string $which): array
    {
        $book = self::book($file);
        $index = self::indexOf($book, $which);

        return json_decode((string) Storage::disk('local')->get(self::folder($file).'/sheet-'.$index.'.json'), true, flags: JSON_THROW_ON_ERROR);
    }

    /**
     * A sheet's number from its number or name; throws when it has none such.
     *
     * @param  array<string, mixed>  $book
     */
    public static function indexOf(array $book, int|string $which): int
    {
        if (is_int($which) || ctype_digit($which)) {
            $index = (int) $which;

            if (isset($book['sheets'][$index])) {
                return $index;
            }
        }

        foreach ($book['sheets'] as $index => $sheet) {
            if (mb_strtolower($sheet['name']) === mb_strtolower(trim((string) $which))) {
                return $index;
            }
        }

        throw new RuntimeException('It has no sheet “'.$which.'”. Its sheets: '.implode(', ', array_column($book['sheets'], 'name')).'.');
    }

    /**
     * Rows `$from`..`$to` (from 1) of a sheet, with what touches them:
     * merges, row heights, pictures. Columns are all of the sheet's.
     *
     * @param  array<string, mixed>  $sheet
     * @return array<string, mixed>
     */
    public static function rows(array $sheet, int $from, int $to): array
    {
        $from = max(1, $from);
        $to = min(max($from, $to), $from + self::MOST_ROWS - 1);

        return [
            ...array_diff_key($sheet, array_flip(['grid'])),
            'from' => $from,
            'to' => min($to, max($sheet['rows'], $from)),
            'grid' => array_slice($sheet['grid'], $from - 1, $to - $from + 1),
            'merges' => array_values(array_filter($sheet['merges'], function (string $range) use ($from, $to) {
                [[, $r1], [, $r2]] = Coordinate::rangeBoundaries($range);

                return $r2 >= $from && $r1 <= $to;
            })),
        ];
    }

    /** Where one of its pictures is kept, or null. */
    public static function picture(DriveFile $file, string $name): ?string
    {
        if (! preg_match('/^\d+-\d+\.(png|jpg|gif|webp|bmp|svg)$/', $name)) {
            return null;
        }

        $path = self::folder($file).'/'.$name;

        return Storage::disk('local')->exists($path) ? Storage::disk('local')->path($path) : null;
    }

    /** Lets go of every copy read of it. */
    public static function forget(DriveFile $file): void
    {
        Storage::disk('local')->deleteDirectory(self::DIR.'/'.$file->ref_id);
    }

    /** Reads it, one at a time per file, and keeps what was read. */
    private static function make(DriveFile $file): void
    {
        $disk = Storage::disk(DriveFile::DISK);

        if (! $disk->exists($file->path)) {
            throw new RuntimeException('The file isn’t in the Drive any more.');
        }

        Cache::lock('drive-sheet:'.$file->id, 120)->block(60, function () use ($file, $disk) {
            $local = Storage::disk('local');
            $at = self::folder($file);

            if ($local->exists($at.'/book.json')) {
                return;
            }

            // Earlier versions go: only what it is now is kept
            $local->deleteDirectory(self::DIR.'/'.$file->ref_id);
            $local->makeDirectory($at);

            try {
                $read = Workbook::read($disk->path($file->path), self::nameOf($file), $local->path($at));
            } catch (RuntimeException $e) {
                $local->deleteDirectory(self::DIR.'/'.$file->ref_id);

                throw $e;
            }

            foreach ($read['sheets'] as $index => $sheet) {
                $local->put($at.'/sheet-'.$index.'.json', json_encode($sheet, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_INVALID_UTF8_SUBSTITUTE | JSON_THROW_ON_ERROR));
            }

            // Written last: there, the rest is
            $local->put($at.'/book.json', json_encode([
                'version' => self::version($file),
                'sheets' => array_map(fn (array $sheet) => array_diff_key($sheet, array_flip(['grid', 'merges', 'widths', 'heights', 'hidden_rows', 'hidden_cols', 'pictures'])), $read['sheets']),
                'styles' => $read['styles'],
                'converted' => $read['converted'],
            ], JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_THROW_ON_ERROR));
        });
    }

    private static function folder(DriveFile $file): string
    {
        return self::DIR.'/'.$file->ref_id.'/'.self::version($file).'-'.self::FORMAT;
    }

    /** The name it is read by: its own, or one with the extension it was stored with. */
    public static function nameOf(DriveFile $file): string
    {
        return Workbook::handles($file->name) ? $file->name : 'file.'.$file->ext;
    }

    private static function ext(DriveFile $file): string
    {
        return Workbook::ext(self::nameOf($file));
    }
}
