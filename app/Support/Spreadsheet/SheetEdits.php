<?php

namespace App\Support\Spreadsheet;

use App\Models\Drive\DriveFile;
use App\Models\Drive\DriveFolder;
use App\Models\Owner;
use App\Models\User;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Storage;
use PhpOffice\PhpSpreadsheet\Calculation\Calculation;
use PhpOffice\PhpSpreadsheet\Cell\AdvancedValueBinder;
use PhpOffice\PhpSpreadsheet\Cell\Coordinate;
use PhpOffice\PhpSpreadsheet\Cell\DataType;
use PhpOffice\PhpSpreadsheet\Cell\IValueBinder;
use PhpOffice\PhpSpreadsheet\Cell\StringValueBinder;
use PhpOffice\PhpSpreadsheet\IOFactory;
use PhpOffice\PhpSpreadsheet\RichText\RichText;
use PhpOffice\PhpSpreadsheet\Shared\Font as SharedFont;
use PhpOffice\PhpSpreadsheet\Spreadsheet;
use PhpOffice\PhpSpreadsheet\Style\Alignment;
use PhpOffice\PhpSpreadsheet\Style\Border;
use PhpOffice\PhpSpreadsheet\Style\Fill;
use PhpOffice\PhpSpreadsheet\Style\Font;
use PhpOffice\PhpSpreadsheet\Worksheet\BaseDrawing;
use PhpOffice\PhpSpreadsheet\Worksheet\Drawing;
use PhpOffice\PhpSpreadsheet\Worksheet\Worksheet;
use PhpOffice\PhpSpreadsheet\Writer\Csv as CsvWriter;
use RuntimeException;
use Throwable;

/**
 * Changes to a Drive spreadsheet, as the Drive's editor and MCP's
 * edit-spreadsheet send them: a list of edits applied in order, one list at
 * a time per file, so two people (or a person and Claude) editing at once
 * each land whole and neither undoes the other. Cells are named as Excel
 * names them ("B3", "A1:C4"); a value starting "=" is a formula, one
 * starting "'" is text as typed, numbers, percentages and dates typed as
 * text become numbers as Excel makes them.
 *
 * The edits:
 * - set: `cell` and `value` (empty clears it), or `cell` and `values` (rows
 *   of values, from that cell rightward and down)
 * - clear: `range`
 * - insert_rows / delete_rows: `at` (a row number), `count`
 * - insert_cols / delete_cols: `at` (a column letter), `count`
 * - add_sheet: `name`, `at`; rename_sheet: `sheet`, `name`; delete_sheet: `sheet`
 * - link: `cell`, `url` (empty takes it off)
 * - style: `range` and any of bold, italic, color, fill, align, wrap, format
 * - width: `at` (a column letter), `count`, `px` (screen pixels; null: the usual)
 * - height: `at` (a row number), `count`, `px` (null: the usual)
 * - picture: `n` (its number on the sheet, as read) and any of `at` (the cell
 *   its top left is in), `x`, `y` (pixels into that cell), `w`, `h`, and `to`,
 *   `x2`, `y2` (the cell its bottom right is in); or `remove`
 * - add_picture: `file` (a picture in the Drive, by ref_id), `at`, and `w`, `h`
 * Each but add_sheet takes `sheet` (its name or number from 0; the first
 * when left out).
 *
 * Saved in the file's own format when it can be written (xlsx, xlsm with
 * its macros, xls, ods, csv/tsv); a Numbers or xlsb file is saved as a new
 * xlsx beside it. The first change keeps the file as it was, "(original)".
 */
final class SheetEdits
{
    /** Written back in their own format. */
    public const WRITERS_EXT = ['xlsx', 'xlsm', 'xltx', 'xltm', 'xls', 'ods', 'csv', 'tsv', 'tab'];

    public const OPS = ['set', 'clear', 'merge_cells', 'unmerge_cells', 'insert_rows', 'delete_rows', 'insert_cols', 'delete_cols', 'add_sheet', 'rename_sheet', 'delete_sheet', 'link', 'style', 'width', 'height', 'picture', 'add_picture'];

    /** The most edits in one go. */
    public const MOST_OPS = 1000;

    /** The most cells one edit may reach. */
    public const MOST_CELLS = 100_000;

    private bool $csv;

    /** @var list<array{sheet: string, range: string}> */
    private array $touched = [];

    /** Who edits: a picture added from the Drive must be one they may see. */
    private ?User $by = null;

    private function __construct(private readonly Spreadsheet $book, string $ext)
    {
        $this->csv = in_array($ext, ['csv', 'tsv', 'tab'], true);
    }

    /**
     * Applies `$ops` to `$file` and saves it. The file saved to -- itself, or
     * a new xlsx beside a file that can't be written -- and the cells each
     * edit reached, by sheet name.
     *
     * @param  array<int, mixed>  $ops
     * @return array{file: DriveFile, touched: list<array{sheet: string, range: string}>, kept_original: bool}
     *
     * @throws RuntimeException when an edit can't be made: nothing is saved then
     */
    public static function apply(DriveFile $file, array $ops, ?User $by = null, bool $keepOriginal = true, string $via = 'app'): array
    {
        if ($ops === []) {
            throw new RuntimeException('No edits were given.');
        }

        if (count($ops) > self::MOST_OPS) {
            throw new RuntimeException('At most '.self::MOST_OPS.' edits at once.');
        }

        return Cache::lock('drive-sheet-edit:'.$file->id, 120)->block(30, function () use ($file, $ops, $by, $keepOriginal, $via) {
            $file->refresh();
            $disk = Storage::disk(DriveFile::DISK);

            if (! $disk->exists($file->path)) {
                throw new RuntimeException('The file isn’t in the Drive any more.');
            }

            $name = DriveSheets::nameOf($file);
            $ext = Workbook::ext($name);
            $was = $disk->path($file->path);
            [$book] = Workbook::open($was, $name, whole: true);
            $writable = DriveSheets::writable($file);
            // An Excel package: what PhpSpreadsheet can't write is kept from it (XlsxParts)
            $package = XlsxParts::handles($ext);

            try {
                $editing = new self($book, $ext);
                $editing->by = $by;

                // Threaded comments aren't written: their words go into the cell's note first,
                // so they move with the cells and are kept
                if ($package) {
                    $editing->threadsAsNotes(XlsxParts::threads($was));
                }

                foreach (array_values($ops) as $n => $op) {
                    try {
                        $editing->one(is_array($op) ? $op : []);
                    } catch (Throwable $e) {
                        throw new RuntimeException('Edit '.($n + 1).' ('.(is_array($op) ? ($op['op'] ?? '?') : '?').'): '.$e->getMessage(), previous: $e);
                    }
                }

                Calculation::getInstance($book)->clearCalculationCache();
                $made = $editing->save($writable ? $ext : 'xlsx', $was);
            } finally {
                $book->disconnectWorksheets();
            }

            if ($package && $writable) {
                try {
                    XlsxParts::carry($was, $made);
                } catch (Throwable $e) {
                    @unlink($made);

                    throw new RuntimeException('It wasn’t saved: what the workbook holds besides its cells couldn’t be kept. '.$e->getMessage(), previous: $e);
                }
            }

            try {
                [$saved, $kept] = DB::transaction(fn () => $writable
                    ? self::replace($file, $made, $by, $keepOriginal)
                    : [self::beside($file, $made, $by), false]);
            } finally {
                @unlink($made);
            }

            // Everyone else with it open follows (the file saved: a new one beside it has nobody yet)
            SheetLive::edited($saved, $editing->touched, $by, $via);

            return ['file' => $saved, 'touched' => $editing->touched, 'kept_original' => $kept];
        });
    }

    /**
     * A new, empty spreadsheet in the Drive: one sheet, or those named.
     *
     * @param  list<string>  $sheets
     */
    public static function blank(string $name, Owner $owner, ?DriveFolder $folder, ?User $by, array $sheets = []): DriveFile
    {
        $ext = in_array(Workbook::ext($name), ['xlsx', 'ods', 'csv'], true) ? Workbook::ext($name) : 'xlsx';
        $base = trim(pathinfo($name, PATHINFO_FILENAME)) ?: 'Spreadsheet';
        $book = new Spreadsheet;
        $book->getActiveSheet()->setTitle(self::sheetName($sheets[0] ?? 'Sheet1'));

        foreach (array_slice($ext === 'csv' ? [] : $sheets, 1) as $one) {
            $book->createSheet()->setTitle(self::sheetName($one));
        }

        $made = (new self($book, $ext))->save($ext, null);

        try {
            $file = DriveFile::keep($made, DriveFile::freeName($owner, $folder?->id, $base, $ext), $owner, $folder, $by);
        } finally {
            @unlink($made);
            $book->disconnectWorksheets();
        }

        return $file;
    }

    /** @return array{0: DriveFile, 1: bool} */
    private static function replace(DriveFile $file, string $made, ?User $by, bool $keepOriginal): array
    {
        $kept = $keepOriginal && $file->keepOriginal();
        $mime = $file->mime;
        $file->replaceWith(new UploadedFile($made, $file->name, $mime, null, true), keepOld: $kept);
        // What it is stays what it was: a guess from its bytes may differ
        $file->forceFill(['mime' => $mime, ...($by !== null ? ['updated_by' => $by->id] : [])])->save();

        return [$file, $kept];
    }

    private static function beside(DriveFile $file, string $made, ?User $by): DriveFile
    {
        $owner = $file->owner();
        $saved = DriveFile::keep($made, DriveFile::freeName($owner, $file->folder_id, pathinfo($file->name, PATHINFO_FILENAME), 'xlsx'), $owner, $file->folder, $by);
        $saved->forceFill(['source_id' => $file->id])->save();

        return $saved;
    }

    /**
     * Each threaded comment's words made its cell's note, in the place of
     * the line Excel leaves there for a version without threads.
     *
     * @param  array<string, array<string, string>>  $threads
     */
    private function threadsAsNotes(array $threads): void
    {
        foreach ($threads as $name => $cells) {
            $sheet = $this->book->getSheetByName($name);

            foreach ($sheet === null ? [] : $cells as $ref => $words) {
                $text = new RichText;
                $text->createText($words);
                $note = $sheet->getComment($ref);
                $note->setText($text);
                $note->setAuthor((string) strtok($words, ':'));
                $note->setWidth('240pt');
                $note->setHeight(max(60, 15 * (substr_count($words, "\n") + 2)).'pt');
            }
        }
    }

    /** @param array<string, mixed> $op */
    private function one(array $op): void
    {
        $kind = (string) ($op['op'] ?? '');

        if (! in_array($kind, self::OPS, true)) {
            throw new RuntimeException('Not an edit. The edits: '.implode(', ', self::OPS).'.');
        }

        if ($kind === 'add_sheet') {
            $this->noCsv('A CSV file has one sheet.');
            $at = isset($op['at']) ? max(0, min((int) $op['at'], $this->book->getSheetCount())) : null;
            $this->book->createSheet($at)->setTitle($this->freeSheetName((string) ($op['name'] ?? 'Sheet'.($this->book->getSheetCount() + 1))));

            return;
        }

        $sheet = $this->sheetOf($op['sheet'] ?? 0);

        match ($kind) {
            'set' => $this->set($sheet, $op),
            'clear' => $this->clear($sheet, $op),
            'merge_cells' => $this->mergeCells($sheet, $op),
            'unmerge_cells' => $this->unmergeCells($sheet, $op),
            'insert_rows' => $sheet->insertNewRowBefore($this->rowOf($op['at'] ?? null), $this->count($op)),
            'delete_rows' => $sheet->removeRow($this->rowOf($op['at'] ?? null), $this->count($op)),
            'insert_cols' => $sheet->insertNewColumnBefore($this->colOf($op['at'] ?? null), $this->count($op)),
            'delete_cols' => $sheet->removeColumn($this->colOf($op['at'] ?? null), $this->count($op)),
            'rename_sheet' => $sheet->setTitle($this->freeSheetName((string) ($op['name'] ?? ''), $sheet)),
            'delete_sheet' => $this->deleteSheet($sheet),
            'link' => $this->link($sheet, $op),
            'style' => $this->style($sheet, $op),
            'width' => $this->width($sheet, $op),
            'height' => $this->height($sheet, $op),
            'picture' => $this->picture($sheet, $op),
            'add_picture' => $this->addPicture($sheet, $op),
        };

        if (in_array($kind, ['insert_rows', 'delete_rows', 'insert_cols', 'delete_cols', 'width', 'height'], true)) {
            $this->touched[] = ['sheet' => $sheet->getTitle(), 'range' => $kind.' '.$op['at']];
        }
    }

    /**
     * Columns made so many screen pixels wide (Excel keeps characters of the
     * book's usual font: Workbook::charsOf), or the sheet's usual width.
     *
     * @param  array<string, mixed>  $op
     */
    private function width(Worksheet $sheet, array $op): void
    {
        $first = Coordinate::columnIndexFromString($this->colOf($op['at'] ?? null));
        $px = $this->pixels($op['px'] ?? null);
        // The usual is written as the sheet's own: a width left "unset" is saved as one of its own
        $font = $this->book->getDefaultStyle()->getFont();
        $usual = $sheet->getDefaultColumnDimension()->getWidth();
        $chars = $px === null
            ? ($usual > 0 ? $usual : (float) SharedFont::getDefaultColumnWidthByFont($font))
            : Workbook::charsOf($px, $font);

        for ($col = $first; $col < $first + $this->count($op); $col++) {
            $sheet->getColumnDimension(Coordinate::stringFromColumnIndex($col))->setWidth($chars);
        }
    }

    /**
     * Rows made so many screen pixels tall (Excel keeps points: 3/4 of a
     * pixel), or the sheet's usual height.
     *
     * @param  array<string, mixed>  $op
     */
    private function height(Worksheet $sheet, array $op): void
    {
        $first = $this->rowOf($op['at'] ?? null);
        $px = $this->pixels($op['px'] ?? null);

        for ($row = $first; $row < $first + $this->count($op); $row++) {
            $sheet->getRowDimension($row)->setRowHeight($px === null ? -1 : round($px * 0.75, 2));
        }
    }

    private function pixels(mixed $px): ?int
    {
        if ($px === null || $px === '') {
            return null;
        }

        return is_numeric($px) && (int) $px >= 2 && (int) $px <= 4000 ? (int) $px : throw new RuntimeException('"px" is from 2 to 4000, or null for the usual.');
    }

    /**
     * A picture moved, sized or taken away: by its number on the sheet as
     * it was read (Workbook's `n`). Moved, it keeps its size, not the cells
     * it once reached.
     *
     * @param  array<string, mixed>  $op
     */
    private function picture(Worksheet $sheet, array $op): void
    {
        $drawings = $sheet->getDrawingCollection();
        $n = $op['n'] ?? null;

        if (! is_numeric($n) || ! isset($drawings[(int) $n])) {
            throw new RuntimeException('It has no picture '.(is_scalar($n) ? $n : '?').' on “'.$sheet->getTitle().'”.');
        }

        $drawing = $drawings[(int) $n];

        if (! empty($op['remove'])) {
            $drawings->offsetUnset((int) $n);
            $this->touched[] = ['sheet' => $sheet->getTitle(), 'range' => 'picture '.$n.' removed'];

            return;
        }

        $this->place($drawing, $op);
        $this->touched[] = ['sheet' => $sheet->getTitle(), 'range' => 'picture '.$n.' at '.$drawing->getCoordinates()];
    }

    /**
     * A picture in the Drive put on the sheet, its top left in `at`, at its
     * own size unless `w` and `h` say (at most 800 pixels across at first).
     *
     * @param  array<string, mixed>  $op
     */
    private function addPicture(Worksheet $sheet, array $op): void
    {
        $file = DriveFile::query()->where('ref_id', (string) ($op['file'] ?? ''))->first();

        if ($file === null || ($this->by !== null && ! $this->by->can('view', $file))) {
            throw new RuntimeException('That picture isn’t in the Drive, or isn’t yours to use.');
        }

        $path = Storage::disk(DriveFile::DISK)->path($file->path);
        $size = $file->isImage() ? @getimagesize($path) : false;

        if ($size === false || ! in_array($size[2], [IMAGETYPE_PNG, IMAGETYPE_JPEG, IMAGETYPE_GIF], true)) {
            throw new RuntimeException('Only a PNG, JPEG or GIF picture can go on a sheet.');
        }

        $drawing = new Drawing;
        $drawing->setName(pathinfo($file->name, PATHINFO_FILENAME));
        $drawing->setPath($path);
        $scale = min(1, 800 / max(1, $size[0]));
        $drawing->setResizeProportional(false);
        $drawing->setWidth((int) round($size[0] * $scale));
        $drawing->setHeight((int) round($size[1] * $scale));
        $this->place($drawing, ['at' => $op['at'] ?? 'A1', ...array_intersect_key($op, array_flip(['x', 'y', 'w', 'h']))]);
        $drawing->setWorksheet($sheet);
        $this->touched[] = ['sheet' => $sheet->getTitle(), 'range' => 'picture added at '.$drawing->getCoordinates()];
    }

    /** @param array<string, mixed> $op */
    private function place(BaseDrawing $drawing, array $op): void
    {
        if (isset($op['at'])) {
            $drawing->setCoordinates($this->cellOf($op['at']));
        }

        foreach (['x' => 'setOffsetX', 'y' => 'setOffsetY'] as $key => $setter) {
            if (isset($op[$key])) {
                $drawing->{$setter}(max(0, min(4000, (int) $op[$key])));
            }
        }

        $drawing->setResizeProportional(false);

        foreach (['w' => 'setWidth', 'h' => 'setHeight'] as $key => $setter) {
            if (isset($op[$key])) {
                $drawing->{$setter}(max(4, min(8000, (int) $op[$key])));
            }
        }

        // The cell its bottom right is in, as seen when it was placed: Excel
        // then puts it over the same cells, whatever its columns measure there
        if (isset($op['to'])) {
            $drawing->setCoordinates2($this->cellOf($op['to']));
            $drawing->setOffsetX2(max(0, min(4000, (int) ($op['x2'] ?? 0))));
            $drawing->setOffsetY2(max(0, min(4000, (int) ($op['y2'] ?? 0))));

            if (! $drawing->validEditAs()) {
                $drawing->setEditAs(BaseDrawing::EDIT_AS_ONECELL);
            }

            return;
        }

        // Held by its top left cell and its own size from now on
        $drawing->setCoordinates2('');
        $drawing->setEditAs(BaseDrawing::EDIT_AS_ONECELL);
    }

    /** @param array<string, mixed> $op */
    private function set(Worksheet $sheet, array $op): void
    {
        $start = $this->cellOf($op['cell'] ?? null);
        [$col, $row] = Coordinate::indexesFromString($start);

        if (array_key_exists('values', $op)) {
            $rows = is_array($op['values']) ? array_values($op['values']) : throw new RuntimeException('“values” is rows of values: [["a", 1], ["b", 2]].');
            $wide = max(array_map(fn ($line) => is_array($line) ? count($line) : 1, $rows ?: [[]]));

            if (count($rows) * $wide > self::MOST_CELLS) {
                throw new RuntimeException('At most '.self::MOST_CELLS.' cells in one edit.');
            }

            foreach ($rows as $r => $line) {
                foreach (array_values(is_array($line) ? $line : [$line]) as $c => $value) {
                    $this->put($sheet, Coordinate::stringFromColumnIndex($col + $c).($row + $r), $value);
                }
            }

            if ($rows !== []) {
                $this->touched[] = ['sheet' => $sheet->getTitle(), 'range' => $start.':'.Coordinate::stringFromColumnIndex($col + max($wide, 1) - 1).($row + count($rows) - 1)];
            }

            return;
        }

        if (! array_key_exists('value', $op)) {
            throw new RuntimeException('Give its “value” (or “values”, rows of them).');
        }

        $this->put($sheet, $start, $op['value']);
        $this->touched[] = ['sheet' => $sheet->getTitle(), 'range' => $start];
    }

    /** One cell given what was typed or sent. */
    private function put(Worksheet $sheet, string $at, mixed $value): void
    {
        $cell = $sheet->getCell($at);

        if ($value === null || $value === '') {
            $cell->setValueExplicit(null, DataType::TYPE_NULL);

            return;
        }

        if (is_bool($value)) {
            $cell->setValueExplicit($value, DataType::TYPE_BOOL);

            return;
        }

        if (is_int($value) || is_float($value)) {
            $cell->setValueExplicit($value, DataType::TYPE_NUMERIC);

            return;
        }

        if (is_array($value)) {
            throw new RuntimeException($at.': a value is text, a number or true/false.');
        }

        $text = (string) $value;

        if (str_starts_with($text, '=') && mb_strlen($text) > 1) {
            if (mb_strlen($text) > 8192) {
                throw new RuntimeException($at.': a formula is at most 8192 characters.');
            }

            $cell->setValueExplicit($text, DataType::TYPE_FORMULA);

            return;
        }

        if (str_starts_with($text, "'")) {
            $cell->setValueExplicit(mb_substr($text, 1), DataType::TYPE_STRING);

            return;
        }

        $cell->setValue($text, $this->binder());
    }

    /** How typed text becomes a value: as Excel makes it, or kept as text in a CSV. */
    private function binder(): IValueBinder
    {
        return $this->csv ? new StringValueBinder : new AdvancedValueBinder;
    }

    /** @param array<string, mixed> $op */
    private function clear(Worksheet $sheet, array $op): void
    {
        $range = $this->range($op['range'] ?? null);
        $clearContents = ($op['contents'] ?? true) !== false;
        $clearFormats = (bool) ($op['formats'] ?? false);

        if ($clearContents) {
            foreach ($this->cellsIn($range) as $at) {
                if ($sheet->cellExists($at)) {
                    $sheet->getCell($at)->setValueExplicit(null, DataType::TYPE_NULL);

                    if ($sheet->hyperlinkExists($at)) {
                        $sheet->setHyperlink($at, null);
                    }
                }
            }
        }

        if ($clearFormats) {
            $sheet->getStyle($range)->applyFromArray([
                'font' => [
                    'bold' => false,
                    'italic' => false,
                    'underline' => Font::UNDERLINE_NONE,
                    'strikethrough' => false,
                    'size' => 11,
                    'color' => ['rgb' => '000000'],
                ],
                'fill' => [
                    'fillType' => Fill::FILL_NONE,
                ],
                'alignment' => [
                    'horizontal' => Alignment::HORIZONTAL_GENERAL,
                    'wrapText' => false,
                ],
                'numberFormat' => [
                    'formatCode' => 'General',
                ],
                'borders' => [
                    'allBorders' => [
                        'borderStyle' => Border::BORDER_NONE,
                    ],
                ],
            ]);
        }

        $this->touched[] = ['sheet' => $sheet->getTitle(), 'range' => $range];
    }

    /** @param array<string, mixed> $op */
    private function mergeCells(Worksheet $sheet, array $op): void
    {
        $this->noCsv('A CSV file keeps no merges.');
        $range = $this->range($op['range'] ?? null);

        if (! str_contains($range, ':')) {
            throw new RuntimeException('A merge needs at least two cells, such as “A1:B2”.');
        }

        $sheet->mergeCells($range);
        $this->touched[] = ['sheet' => $sheet->getTitle(), 'range' => $range];
    }

    /** @param array<string, mixed> $op */
    private function unmergeCells(Worksheet $sheet, array $op): void
    {
        $this->noCsv('A CSV file keeps no merges.');
        $range = $this->range($op['range'] ?? null);
        $merges = $sheet->getMergeCells();
        $unmerged = false;

        if (isset($merges[$range])) {
            $sheet->unmergeCells($range);
            $unmerged = true;
        } else {
            [[$c1, $r1], [$c2, $r2]] = Coordinate::rangeBoundaries(str_contains($range, ':') ? $range : $range.':'.$range);
            foreach ($merges as $mergeRange) {
                [[$mc1, $mr1], [$mc2, $mr2]] = Coordinate::rangeBoundaries($mergeRange);
                if (max($r1, $mr1) <= min($r2, $mr2) && max($c1, $mc1) <= min($c2, $mc2)) {
                    $sheet->unmergeCells($mergeRange);
                    $unmerged = true;
                }
            }
        }

        if (! $unmerged) {
            throw new RuntimeException('No merged cells found in '.$range.'.');
        }

        $this->touched[] = ['sheet' => $sheet->getTitle(), 'range' => $range];
    }

    /** @param array<string, mixed> $op */
    private function link(Worksheet $sheet, array $op): void
    {
        $at = $this->cellOf($op['cell'] ?? null);
        $url = trim((string) ($op['url'] ?? ''));

        if ($url === '') {
            $sheet->setHyperlink($at, null);
        } else {
            if (! preg_match('#^(https?://|mailto:|sheet://)#i', $url)) {
                throw new RuntimeException('A link starts with http://, https:// or mailto:.');
            }

            $sheet->getCell($at)->getHyperlink()->setUrl($url);

            // A link on an empty cell shows where it goes
            if ($sheet->getCell($at)->getValue() === null) {
                $sheet->getCell($at)->setValueExplicit($url, DataType::TYPE_STRING);
            }
        }

        $this->touched[] = ['sheet' => $sheet->getTitle(), 'range' => $at];
    }

    /** @param array<string, mixed> $op */
    private function style(Worksheet $sheet, array $op): void
    {
        $range = $this->range($op['range'] ?? null);
        $style = $sheet->getStyle($range);

        if (array_key_exists('bold', $op)) {
            $style->getFont()->setBold((bool) $op['bold']);
        }

        if (array_key_exists('italic', $op)) {
            $style->getFont()->setItalic((bool) $op['italic']);
        }

        if (array_key_exists('underline', $op)) {
            $style->getFont()->setUnderline($op['underline'] ? Font::UNDERLINE_SINGLE : Font::UNDERLINE_NONE);
        }

        if (array_key_exists('strikethrough', $op)) {
            $style->getFont()->setStrikethrough((bool) $op['strikethrough']);
        }

        if (array_key_exists('size', $op)) {
            $size = is_numeric($op['size']) && (float) $op['size'] >= 6 && (float) $op['size'] <= 72
                ? (float) $op['size']
                : throw new RuntimeException('“size” is between 6 and 72 pt.');
            $style->getFont()->setSize($size);
        }

        if (array_key_exists('color', $op)) {
            $style->getFont()->getColor()->setRGB($this->hex($op['color']) ?? '000000');
        }

        if (array_key_exists('fill', $op)) {
            $fill = $this->hex($op['fill']);
            $fill === null
                ? $style->getFill()->setFillType(Fill::FILL_NONE)
                : $style->getFill()->setFillType(Fill::FILL_SOLID)->getStartColor()->setRGB($fill);
        }

        if (array_key_exists('align', $op)) {
            $align = $op['align'] ?: Alignment::HORIZONTAL_GENERAL;

            if (! in_array($align, ['left', 'center', 'right', Alignment::HORIZONTAL_GENERAL], true)) {
                throw new RuntimeException('“align” is left, center, right or empty.');
            }

            $style->getAlignment()->setHorizontal((string) $align);
        }

        if (array_key_exists('wrap', $op)) {
            $style->getAlignment()->setWrapText((bool) $op['wrap']);
        }

        if (array_key_exists('format', $op)) {
            $style->getNumberFormat()->setFormatCode(mb_substr((string) ($op['format'] ?: 'General'), 0, 255));
        }

        if (array_key_exists('border', $op)) {
            $border = (string) $op['border'];
            $borderColor = $this->hex($op['border_color'] ?? null) ?? '000000';
            match ($border) {
                'all' => $style->getBorders()->getAllBorders()->setBorderStyle(Border::BORDER_THIN)->getColor()->setRGB($borderColor),
                'outline' => $style->getBorders()->getOutline()->setBorderStyle(Border::BORDER_THIN)->getColor()->setRGB($borderColor),
                'bottom' => $style->getBorders()->getBottom()->setBorderStyle(Border::BORDER_THIN)->getColor()->setRGB($borderColor),
                'top' => $style->getBorders()->getTop()->setBorderStyle(Border::BORDER_THIN)->getColor()->setRGB($borderColor),
                'top_bottom' => (function () use ($style, $borderColor) {
                    $style->getBorders()->getTop()->setBorderStyle(Border::BORDER_THIN)->getColor()->setRGB($borderColor);
                    $style->getBorders()->getBottom()->setBorderStyle(Border::BORDER_THIN)->getColor()->setRGB($borderColor);
                })(),
                'none' => $style->getBorders()->getAllBorders()->setBorderStyle(Border::BORDER_NONE),
                default => throw new RuntimeException('“border” is all, outline, bottom, top, top_bottom or none.'),
            };
        }

        $this->touched[] = ['sheet' => $sheet->getTitle(), 'range' => $range];
    }

    private function hex(mixed $colour): ?string
    {
        if ($colour === null || $colour === '') {
            return null;
        }

        $hex = ltrim((string) $colour, '#');

        return preg_match('/^[0-9a-fA-F]{6}$/', $hex) ? strtoupper($hex) : throw new RuntimeException('A colour is written “#RRGGBB”.');
    }

    private function deleteSheet(Worksheet $sheet): void
    {
        if ($this->book->getSheetCount() === 1) {
            throw new RuntimeException('A spreadsheet keeps at least one sheet.');
        }

        $this->book->removeSheetByIndex($this->book->getIndex($sheet));
    }

    private function sheetOf(mixed $which): Worksheet
    {
        if (is_int($which) || (is_string($which) && ctype_digit($which))) {
            $sheet = $this->book->getSheet((int) $which <= $this->book->getSheetCount() - 1 ? (int) $which : throw new RuntimeException('It has no sheet '.$which.'.'));

            return $sheet;
        }

        foreach ($this->book->getWorksheetIterator() as $sheet) {
            if (mb_strtolower($sheet->getTitle()) === mb_strtolower(trim((string) $which))) {
                return $sheet;
            }
        }

        throw new RuntimeException('It has no sheet “'.$which.'”. Its sheets: '.implode(', ', $this->book->getSheetNames()).'.');
    }

    /** A name for a sheet no other sheet has, as Excel allows one. */
    private function freeSheetName(string $name, ?Worksheet $self = null): string
    {
        $name = self::sheetName($name);

        foreach ($this->book->getWorksheetIterator() as $sheet) {
            if ($sheet !== $self && mb_strtolower($sheet->getTitle()) === mb_strtolower($name)) {
                throw new RuntimeException('It already has a sheet “'.$name.'”.');
            }
        }

        return $name;
    }

    private static function sheetName(string $name): string
    {
        $name = trim(str_replace(['[', ']', ':', '*', '?', '/', '\\'], ' ', $name), " '");

        if ($name === '') {
            throw new RuntimeException('A sheet needs a name.');
        }

        return mb_substr($name, 0, 31);
    }

    private function noCsv(string $why): void
    {
        if ($this->csv) {
            throw new RuntimeException($why);
        }
    }

    private function cellOf(mixed $at): string
    {
        $at = strtoupper(trim((string) $at));

        if (! preg_match('/^\$?[A-Z]{1,3}\$?[1-9]\d{0,6}$/', $at)) {
            throw new RuntimeException('A cell is named like “B3”.');
        }

        return str_replace('$', '', $at);
    }

    private function range(mixed $range): string
    {
        $range = strtoupper(str_replace('$', '', trim((string) $range)));

        if (preg_match('/^[A-Z]{1,3}[1-9]\d{0,6}$/', $range)) {
            return $range;
        }

        if (! preg_match('/^[A-Z]{1,3}[1-9]\d{0,6}:[A-Z]{1,3}[1-9]\d{0,6}$/', $range)) {
            throw new RuntimeException('A range is named like “A1:C4”.');
        }

        [[$c1, $r1], [$c2, $r2]] = Coordinate::rangeBoundaries($range);

        if (($c2 - $c1 + 1) * ($r2 - $r1 + 1) > self::MOST_CELLS) {
            throw new RuntimeException('At most '.self::MOST_CELLS.' cells in one edit.');
        }

        return $range;
    }

    /** @return list<string> */
    private function cellsIn(string $range): array
    {
        return str_contains($range, ':') ? array_values(Coordinate::extractAllCellReferencesInRange($range)) : [$range];
    }

    private function rowOf(mixed $at): int
    {
        return is_numeric($at) && (int) $at >= 1 && (int) $at <= 1_048_576 ? (int) $at : throw new RuntimeException('“at” is a row number, from 1.');
    }

    private function colOf(mixed $at): string
    {
        if (is_numeric($at) && (int) $at >= 1) {
            return Coordinate::stringFromColumnIndex((int) $at);
        }

        $at = strtoupper(trim((string) $at));

        return preg_match('/^[A-Z]{1,3}$/', $at) ? $at : throw new RuntimeException('“at” is a column letter, like “C”.');
    }

    /** @param array<string, mixed> $op */
    private function count(array $op): int
    {
        $count = (int) ($op['count'] ?? 1);

        return $count >= 1 && $count <= 10_000 ? $count : throw new RuntimeException('“count” is from 1 to 10000.');
    }

    /** Writes the book as `$ext` into a file of its own; the caller deletes it. */
    private function save(string $ext, ?string $was): string
    {
        // OpenDocument written by LibreOffice when it is here: its number formats kept
        if ($ext === 'ods' && Office::on()) {
            $xlsx = $this->save('xlsx', null);

            try {
                return Office::convert($xlsx, 'book.xlsx', 'ods');
            } finally {
                @unlink($xlsx);
            }
        }

        $made = tempnam(sys_get_temp_dir(), 'sheet') ?: throw new RuntimeException('No room to save it.');
        $type = match ($ext) {
            'xls' => 'Xls',
            'ods' => 'Ods',
            'csv', 'tsv', 'tab' => 'Csv',
            default => 'Xlsx',
        };
        $writer = IOFactory::createWriter($this->book, $type);

        if ($writer instanceof CsvWriter) {
            $writer->setDelimiter($ext === 'csv' ? self::delimiterOf($was) : "\t");
            // Thai is read right by Excel only with the mark UTF-8 starts with
            $writer->setUseBOM($was === null || self::hadBom($was) || ! mb_check_encoding((string) file_get_contents($was, length: 65536), 'UTF-8'));
            $writer->setSheetIndex(0);
        } elseif (method_exists($writer, 'setIncludeCharts')) {
            $writer->setIncludeCharts(true);
        }

        try {
            $writer->save($made);
        } catch (Throwable $e) {
            @unlink($made);

            throw new RuntimeException('It couldn’t be saved: '.$e->getMessage(), previous: $e);
        }

        return $made;
    }

    private static function delimiterOf(?string $was): string
    {
        $first = $was === null ? '' : (string) strtok((string) file_get_contents($was, length: 65536), "\n");

        return substr_count($first, ';') > substr_count($first, ',') ? ';' : (substr_count($first, "\t") > substr_count($first, ',') ? "\t" : ',');
    }

    private static function hadBom(string $was): bool
    {
        return (string) file_get_contents($was, length: 3) === "\xEF\xBB\xBF";
    }
}
