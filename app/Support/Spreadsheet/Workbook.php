<?php

namespace App\Support\Spreadsheet;

use PhpOffice\PhpSpreadsheet\Cell\Cell;
use PhpOffice\PhpSpreadsheet\Cell\Coordinate;
use PhpOffice\PhpSpreadsheet\Cell\StringValueBinder;
use PhpOffice\PhpSpreadsheet\IOFactory;
use PhpOffice\PhpSpreadsheet\Reader\BaseReader;
use PhpOffice\PhpSpreadsheet\Reader\Csv;
use PhpOffice\PhpSpreadsheet\Reader\IReader;
use PhpOffice\PhpSpreadsheet\RichText\RichText;
use PhpOffice\PhpSpreadsheet\Shared\Date;
use PhpOffice\PhpSpreadsheet\Shared\Drawing as SharedDrawing;
use PhpOffice\PhpSpreadsheet\Shared\Font as SharedFont;
use PhpOffice\PhpSpreadsheet\Spreadsheet;
use PhpOffice\PhpSpreadsheet\Style\Border;
use PhpOffice\PhpSpreadsheet\Style\Fill;
use PhpOffice\PhpSpreadsheet\Style\Font;
use PhpOffice\PhpSpreadsheet\Style\NumberFormat;
use PhpOffice\PhpSpreadsheet\Worksheet\Drawing;
use PhpOffice\PhpSpreadsheet\Worksheet\MemoryDrawing;
use PhpOffice\PhpSpreadsheet\Worksheet\Worksheet;
use RuntimeException;
use Throwable;

/**
 * A spreadsheet read as Excel shows it: each sheet's cells, each with the
 * text it shows (its number format applied, a formula's last result), the
 * formula behind it, its link and note, a few looks (bold, colours, where it
 * sits), and the sheet's merged cells, column widths, row heights, frozen
 * panes and pictures. Read by PhpSpreadsheet: Excel (xlsx, xlsm, xls),
 * OpenDocument (ods), Gnumeric and CSV/TSV. What it can't read -- Apple
 * Numbers, Excel's binary xlsb, old StarOffice and Lotus files -- is first
 * made an xlsx by LibreOffice (Office).
 *
 * A cell is `['v' => shown]` plus, when they apply: `t` its type (n number, d
 * date, b true/false, e error; text has none), `n` its value when that isn't
 * what it shows, `f` its formula, `l` its link, `c` its note, `s` its look
 * (an index into the book's `styles`). Shared by the Drive's viewer and
 * editor, MCP, the Tables import, workflows and the bank files (ThaiPay).
 */
final class Workbook
{
    /** Read here, by PhpSpreadsheet, by extension. */
    public const READERS = [
        'xlsx' => 'Xlsx', 'xlsm' => 'Xlsx', 'xltx' => 'Xlsx', 'xltm' => 'Xlsx',
        'xls' => 'Xls', 'xlt' => 'Xls',
        'ods' => 'Ods', 'ots' => 'Ods',
        'csv' => 'Csv', 'tsv' => 'Csv', 'tab' => 'Csv',
        'gnumeric' => 'Gnumeric',
    ];

    /** Made an xlsx by LibreOffice first (Office), then read. */
    public const CONVERTED = ['numbers', 'xlsb', 'fods', 'sxc', 'stc', 'wk1', 'wks', '123', 'wb2', 'sdc', 'dif', 'et', 'uos'];

    /** The most cells read from one book: past it, a sheet's later rows are left (`cut`). */
    public const MOST_CELLS = 300_000;

    /** The most columns read from a sheet. */
    public const MOST_COLUMNS = 256;

    /** A cell's text past this is cut, so one huge cell can't swamp a page. */
    private const MOST_TEXT = 32_000;

    private const ERRORS = ['#NULL!', '#DIV/0!', '#VALUE!', '#REF!', '#NAME?', '#NUM!', '#N/A', '#GETTING_DATA', '#SPILL!', '#CALC!'];

    /** Whether a file of this name is a spreadsheet read here. */
    public static function handles(string $name): bool
    {
        $ext = self::ext($name);

        return isset(self::READERS[$ext]) || (in_array($ext, self::CONVERTED, true) && Office::on());
    }

    /** A file's extension, in lower case. */
    public static function ext(string $name): string
    {
        return strtolower(pathinfo($name, PATHINFO_EXTENSION));
    }

    /**
     * The whole book: `sheets` (each `name`, `hidden`, `range`, `rows`,
     * `cols`, `cut`, `grid` -- rows of cells or nulls from A1 -- `merges`,
     * `widths`, `heights`, `hidden_rows`, `hidden_cols`, `freeze`,
     * `pictures`), `styles`, and `converted` when LibreOffice made it an xlsx.
     * Pictures are written into `$pictures` (a folder) when one is given.
     *
     * @return array{sheets: list<array<string, mixed>>, styles: list<array<string, mixed>>, converted: bool}
     *
     * @throws RuntimeException when it can't be read
     */
    public static function read(string $path, string $name, ?string $pictures = null, int $most = self::MOST_CELLS): array
    {
        [$book, $converted, $cuts] = self::open($path, $name, $most);

        try {
            $reading = new self($book, in_array(self::ext($name), ['csv', 'tsv', 'tab'], true));
            $sheets = [];

            foreach ($book->getWorksheetIterator() as $index => $sheet) {
                $sheets[] = $reading->sheet($sheet, $pictures === null ? null : [$pictures, $index], $cuts[$sheet->getTitle()] ?? null);
            }

            // A threaded comment's words, where Excel's note only says there is one
            $threads = ! $converted && XlsxParts::handles(self::ext($name)) ? XlsxParts::threads($path) : [];

            foreach ($sheets as $at => $sheet) {
                foreach ($threads[$sheet['name']] ?? [] as $ref => $words) {
                    [$col, $row] = Coordinate::indexesFromString($ref);

                    if (isset($sheets[$at]['grid'][$row - 1]) && $col <= count($sheets[$at]['grid'][$row - 1])) {
                        $sheets[$at]['grid'][$row - 1][$col - 1] = [...($sheets[$at]['grid'][$row - 1][$col - 1] ?? ['v' => '']), 'c' => mb_substr($words, 0, 2000)];
                    }
                }
            }

            return ['sheets' => $sheets, 'styles' => $reading->styles, 'converted' => $converted];
        } finally {
            $book->disconnectWorksheets();
        }
    }

    /**
     * One sheet's cells as plain values, a row a list: numbers as numbers,
     * dates as "Y-m-d H:i:s", true/false as booleans, the rest as the text
     * it shows. For the Tables import, workflows and bank files.
     *
     * @param  array<string, mixed>  $sheet
     * @return list<list<string|int|float|bool|null>>
     */
    public static function values(array $sheet): array
    {
        return array_values(array_map(fn (array $row) => array_values(array_map(self::value(...), $row)), $sheet['grid']));
    }

    /** @param array<string, mixed>|null $cell */
    public static function value(?array $cell): string|int|float|bool|null
    {
        if ($cell === null || ($cell['v'] ?? '') === '' && ! isset($cell['n'])) {
            return null;
        }

        return match ($cell['t'] ?? null) {
            'n' => $cell['n'] ?? self::number((string) $cell['v']),
            'd' => isset($cell['n']) ? Date::excelToDateTimeObject((float) $cell['n'])->format('Y-m-d H:i:s') : $cell['v'],
            'b' => $cell['v'] === 'TRUE',
            default => $cell['v'],
        };
    }

    /**
     * Opens it as PhpSpreadsheet holds it, made an xlsx first when it has to
     * be, with only as many rows as `$most` cells allow; for reading or, with
     * `$whole`, for changing (every row, its charts too).
     *
     * @return array{0: Spreadsheet, 1: bool, 2: array<string, int>}
     */
    public static function open(string $path, string $name, int $most = self::MOST_CELLS, bool $whole = false): array
    {
        $ext = self::ext($name);
        $converted = false;
        $made = null;

        // OpenDocument's number formats are kept only by LibreOffice: through it when it is here
        if (! isset(self::READERS[$ext]) || (in_array($ext, ['ods', 'ots'], true) && Office::on())) {
            if (! isset(self::READERS[$ext]) && ! in_array($ext, self::CONVERTED, true)) {
                throw new RuntimeException('“.'.$ext.'” isn’t a spreadsheet this can read.');
            }

            $made = Office::convert($path, $name);
            [$path, $ext, $converted] = [$made, 'xlsx', true];
        }

        try {
            $reader = self::reader($path, $ext);
            $reader->setReadEmptyCells(false);
            $cuts = [];

            if ($whole) {
                $reader->setIncludeCharts(true);
            } else {
                $cuts = self::cuts($reader, $path, $most);

                if ($cuts !== []) {
                    $reader->setReadFilter(new ReadUpTo($cuts));
                }
            }

            return [$reader->load($path), $converted, $cuts];
        } catch (RuntimeException $e) {
            throw $e;
        } catch (Throwable $e) {
            throw new RuntimeException('It couldn’t be read as a spreadsheet: '.$e->getMessage(), previous: $e);
        } finally {
            if ($made !== null) {
                @unlink($made);
            }
        }
    }

    /** The reader for an extension, set up for its file. */
    private static function reader(string $path, string $ext): IReader
    {
        $type = self::READERS[$ext];
        $reader = IOFactory::createReader($type);

        // Named one thing, made another (an xls called .xlsx): asked what it is
        if ($type !== 'Csv' && ! $reader->canRead($path)) {
            $reader = IOFactory::createReader(IOFactory::identify($path, ['Xlsx', 'Xls', 'Ods', 'Gnumeric']));
        }

        if ($reader instanceof Csv) {
            // Thai banks' and older Windows exports are often Windows-874, not UTF-8
            $reader->setInputEncoding(Csv::guessEncoding($path, 'CP874'));
            $reader->setDelimiter(in_array($ext, ['tsv', 'tab'], true) ? "\t" : null);
            // Kept as written: "0812345678" and "001" stay as they are
            $reader->setValueBinder(new StringValueBinder);
        }

        return $reader;
    }

    /**
     * Each sheet's last row read, when the book is bigger than `$most` cells
     * allow: the cells shared out by how many each sheet has.
     *
     * @return array<string, int>
     */
    private static function cuts(IReader $reader, string $path, int $most): array
    {
        if (! $reader instanceof BaseReader) {
            return [];
        }

        try {
            $info = $reader->listWorksheetInfo($path);
        } catch (Throwable) {
            return [];
        }

        $sizes = [];

        foreach ($info as $one) {
            $sizes[(string) $one['worksheetName']] = [max(1, (int) $one['totalRows']), max(1, min(self::MOST_COLUMNS, (int) $one['totalColumns']))];
        }

        $all = array_sum(array_map(fn (array $size) => $size[0] * $size[1], $sizes));

        if ($all <= $most) {
            return [];
        }

        $cuts = [];

        foreach ($sizes as $sheet => [$rows, $cols]) {
            $share = (int) floor($most * ($rows * $cols) / $all);
            $cuts[$sheet] = max(1, min($rows, intdiv($share, $cols)));
        }

        return $cuts;
    }

    /** @var list<array<string, mixed>> */
    private array $styles = [];

    /** @var array<int, int|null> a cell look (xf) to its index in `styles`, null when plain */
    private array $looks = [];

    private function __construct(private readonly Spreadsheet $book, private readonly bool $csv) {}

    /**
     * @param  array{0: string, 1: int}|null  $pictures
     * @return array<string, mixed>
     */
    private function sheet(Worksheet $sheet, ?array $pictures, ?int $cutAt): array
    {
        $cells = $sheet->getCellCollection();
        $rows = 0;
        $cols = 0;
        $placed = [];

        foreach ($cells->getCoordinates() as $at) {
            [$col, $row] = Coordinate::indexesFromString($at);

            if ($col > self::MOST_COLUMNS || ($cutAt !== null && $row > $cutAt)) {
                continue;
            }

            $cell = $cells->get($at);
            $made = $cell === null ? null : $this->cell($sheet, $cell, $at);

            if ($made !== null) {
                $placed[$row][$col] = $made;
                $rows = max($rows, $row);
                $cols = max($cols, $col);
            }
        }

        $merges = [];

        foreach ($sheet->getMergeCells() as $range) {
            [[$c1, $r1], [$c2, $r2]] = Coordinate::rangeBoundaries($range);

            if ($c1 <= self::MOST_COLUMNS && ($cutAt === null || $r1 <= $cutAt)) {
                $merges[] = [$r1, $c1, $r2, min($c2, self::MOST_COLUMNS)];
                // A merge of empty cells still takes room
                $rows = max($rows, $r2);
                $cols = max($cols, min($c2, self::MOST_COLUMNS));
            }
        }

        $drawn = $pictures === null ? $this->pictureSpots($sheet) : $this->pictures($sheet, $pictures);

        foreach ($drawn as $picture) {
            [$col, $row] = Coordinate::indexesFromString($picture['at']);
            $rows = max($rows, $row);
            $cols = max($cols, min($col, self::MOST_COLUMNS));
        }

        $grid = [];

        for ($row = 1; $row <= $rows; $row++) {
            $line = array_fill(0, $cols, null);

            foreach ($placed[$row] ?? [] as $col => $cell) {
                $line[$col - 1] = $cell;
            }

            $grid[] = $line;
        }

        return [
            'name' => $sheet->getTitle(),
            'hidden' => $sheet->getSheetState() !== Worksheet::SHEETSTATE_VISIBLE,
            'range' => $rows === 0 ? null : 'A1:'.Coordinate::stringFromColumnIndex($cols).$rows,
            'rows' => $rows,
            'cols' => $cols,
            'cut' => $cutAt !== null && $sheet->getHighestRow() >= $cutAt,
            'grid' => $grid,
            'merges' => array_map(fn (array $m) => Coordinate::stringFromColumnIndex($m[1]).$m[0].':'.Coordinate::stringFromColumnIndex($m[3]).$m[2], $merges),
            ...$this->sizes($sheet, $rows, $cols),
            'freeze' => $this->freeze($sheet),
            'pictures' => $drawn,
        ];
    }

    /** @return array<string, mixed>|null */
    private function cell(Worksheet $sheet, Cell $cell, string $at): ?array
    {
        $raw = $cell->getValue();
        $formula = null;

        if ($cell->isFormula()) {
            $formula = (string) $raw;
            $raw = $cell->getOldCalculatedValue();

            // Written by something that keeps no results: worked out here
            if ($raw === null) {
                try {
                    $raw = $cell->getCalculatedValue();
                } catch (Throwable) {
                    $raw = '#VALUE!';
                }
            }
        }

        if ($raw instanceof RichText) {
            $raw = $raw->getPlainText();
        }

        $look = $this->look($cell->getXfIndex());
        $link = $sheet->hyperlinkExists($at) ? $sheet->getHyperlink($at)->getUrl() : null;

        if ($link === null && $formula !== null && preg_match('/^=\s*HYPERLINK\(\s*"([^"]+)"/i', $formula, $m)) {
            $link = $m[1];
        }

        $note = isset($sheet->getComments()[$at]) ? trim($sheet->getComments()[$at]->getText()->getPlainText()) : '';

        if (($raw === null || $raw === '') && $look === null && $formula === null && $link === null && $note === '') {
            return null;
        }

        $made = $this->shown($cell, $raw);

        if ($formula !== null) {
            $made['f'] = $formula;
        }

        if ($link !== null && $link !== '') {
            $made['l'] = $link;
        }

        if ($note !== '') {
            $made['c'] = mb_substr($note, 0, 2000);
        }

        if ($look !== null) {
            $made['s'] = $look;
        }

        return $made;
    }

    /**
     * What a value shows, by its cell's number format, and what type it is.
     *
     * @return array<string, mixed>
     */
    private function shown(Cell $cell, mixed $raw): array
    {
        if (is_bool($raw)) {
            return ['v' => $raw ? 'TRUE' : 'FALSE', 't' => 'b'];
        }

        if (is_int($raw) || is_float($raw)) {
            $format = $cell->getStyle()->getNumberFormat()->getFormatCode() ?? NumberFormat::FORMAT_GENERAL;
            $shown = in_array($format, [NumberFormat::FORMAT_GENERAL, ''], true)
                ? self::general($raw)
                : trim(NumberFormat::toFormattedString($raw, $format));
            $date = Date::isDateTimeFormatCode($format);
            $made = ['v' => $shown, 't' => $date ? 'd' : 'n'];

            if ($shown !== (string) $raw) {
                $made['n'] = $raw;
            }

            return $made;
        }

        $text = mb_substr((string) $raw, 0, self::MOST_TEXT);

        if (in_array($text, self::ERRORS, true)) {
            return ['v' => $text, 't' => 'e'];
        }

        // A CSV's numbers, kept as written but known for numbers
        if ($this->csv && ($number = self::number($text)) !== null) {
            return ['v' => $text, 't' => 'n', 'n' => $number];
        }

        return ['v' => $text];
    }

    /**
     * A number as Excel's General format shows it: whole numbers whole,
     * others to about eleven characters, very big or small ones as 1.23E+11.
     */
    public static function general(int|float $number): string
    {
        if (is_int($number) || (floor($number) === $number && abs($number) < 1e11)) {
            return number_format($number, 0, '.', '');
        }

        $size = abs($number);

        if ($size >= 1e11 || $size < 1e-9) {
            [$mantissa, $power] = explode('E', sprintf('%.5E', $number));

            return rtrim(rtrim($mantissa, '0'), '.').'E'.((int) $power < 0 ? '-' : '+').sprintf('%02d', abs((int) $power));
        }

        $digits = $size >= 1 ? (int) floor(log10($size)) + 1 : 0;
        $shown = rtrim(rtrim(number_format($number, max(0, 10 - $digits), '.', ''), '0'), '.');

        return $shown === '-0' ? '0' : $shown;
    }

    /** A number written plainly -- "1234.5", "-3", "1,234" -- and not "0812" or "1e5". */
    private static function number(string $text): int|float|null
    {
        $plain = str_replace(',', '', trim($text));

        if (! preg_match('/^-?(0|[1-9]\d*)(\.\d+)?$/', $plain) || ($plain !== trim($text) && ! preg_match('/^-?\d{1,3}(,\d{3})+(\.\d+)?$/', trim($text)))) {
            return null;
        }

        return str_contains($plain, '.') ? (float) $plain : (int) $plain;
    }

    /** A cell look's index in `styles`, made the first time; null when plain. */
    private function look(int $xf): ?int
    {
        if (array_key_exists($xf, $this->looks)) {
            return $this->looks[$xf];
        }

        $style = $this->book->getCellXfByIndexOrNull($xf);
        $look = [];

        if ($style !== null) {
            $font = $style->getFont();
            $borders = $style->getBorders();
            $hasBorder = fn (Border $b) => $b->getBorderStyle() !== Border::BORDER_NONE && $b->getBorderStyle() !== '';
            $look = array_filter([
                'b' => $font->getBold() ?: null,
                'i' => $font->getItalic() ?: null,
                'u' => $font->getUnderline() !== Font::UNDERLINE_NONE ? true : null,
                'x' => $font->getStrikethrough() ?: null,
                'c' => self::colour($font->getColor()->getRGB(), '000000'),
                'bg' => $style->getFill()->getFillType() === Fill::FILL_SOLID ? self::colour($style->getFill()->getStartColor()->getRGB(), 'FFFFFF') : null,
                'h' => in_array($style->getAlignment()->getHorizontal(), ['left', 'center', 'right', 'centerContinuous', 'justify'], true)
                    ? str_replace('centerContinuous', 'center', (string) $style->getAlignment()->getHorizontal())
                    : null,
                'w' => $style->getAlignment()->getWrapText() ?: null,
                'pt' => $font->getSize() !== null && abs($font->getSize() - 11) >= 1 && $font->getSize() >= 6 ? round($font->getSize(), 1) : null,
                'bdt' => $hasBorder($borders->getTop()) ? true : null,
                'bdb' => $hasBorder($borders->getBottom()) ? true : null,
                'bdl' => $hasBorder($borders->getLeft()) ? true : null,
                'bdr' => $hasBorder($borders->getRight()) ? true : null,
            ], fn ($one) => $one !== null);
        }

        if ($look === []) {
            return $this->looks[$xf] = null;
        }

        $key = array_search($look, $this->styles, true);

        if ($key === false) {
            $this->styles[] = $look;
            $key = count($this->styles) - 1;
        }

        return $this->looks[$xf] = $key;
    }

    private static function colour(?string $rgb, string $plain): ?string
    {
        $rgb = strtoupper((string) $rgb);

        return preg_match('/^[0-9A-F]{6}$/', $rgb) && $rgb !== $plain ? '#'.$rgb : null;
    }

    /**
     * Widths and heights in screen pixels where they aren't the sheet's
     * usual, and which rows and columns are hidden.
     *
     * @return array{width: int, height: int, widths: array<int, int>, heights: array<int, int>, hidden_rows: list<int>, hidden_cols: list<int>}
     */
    private function sizes(Worksheet $sheet, int $rows, int $cols): array
    {
        $font = $this->book->getDefaultStyle()->getFont();
        $usual = $sheet->getDefaultColumnDimension()->getWidth();
        $width = $usual > 0 ? self::pixelsOf($usual, $font) : (int) SharedFont::getDefaultColumnWidthByFont($font, true);
        $tall = $sheet->getDefaultRowDimension()->getRowHeight();
        $height = $tall > 0 ? (int) round($tall * 4 / 3) : 20;
        $widths = [];
        $hiddenCols = [];

        foreach ($sheet->getColumnDimensions() as $letter => $dimension) {
            $index = Coordinate::columnIndexFromString((string) $letter);

            if ($index > max($cols, 1)) {
                continue;
            }

            if (! $dimension->getVisible()) {
                $hiddenCols[] = $index;
            }

            if ($dimension->getWidth() > 0 && self::pixelsOf($dimension->getWidth(), $font) !== $width) {
                $widths[$index] = self::pixelsOf($dimension->getWidth(), $font);
            }
        }

        $heights = [];
        $hiddenRows = [];

        foreach ($sheet->getRowDimensions() as $index => $dimension) {
            if ($index > max($rows, 1)) {
                continue;
            }

            if (! $dimension->getVisible()) {
                $hiddenRows[] = (int) $index;
            }

            if ($dimension->getRowHeight() > 0 && (int) round($dimension->getRowHeight() * 4 / 3) !== $height) {
                $heights[(int) $index] = (int) round($dimension->getRowHeight() * 4 / 3);
            }
        }

        return ['width' => $width, 'height' => $height, 'widths' => $widths, 'heights' => $heights, 'hidden_rows' => $hiddenRows, 'hidden_cols' => $hiddenCols];
    }

    /** Excel's column width (characters of its usual font) in screen pixels. */
    /**
     * A column width as Excel keeps it (characters of the book's usual font)
     * in screen pixels: by that font, as PhpSpreadsheet reckons it -- not
     * always Calibri 11's seven pixels a character (a book in Arial 12 has
     * wider columns, and its pictures sit by them).
     */
    public static function pixelsOf(float $chars, Font $font): int
    {
        return SharedDrawing::cellDimensionToPixels($chars, $font);
    }

    /** Screen pixels as a column width Excel keeps, by the book's usual font. */
    public static function charsOf(int $px, Font $font): float
    {
        return round((float) SharedDrawing::pixelsToCellDimension($px, $font), 4);
    }

    /** @return array{rows: int, cols: int}|null */
    private function freeze(Worksheet $sheet): ?array
    {
        $at = $sheet->getFreezePane();

        if ($at === null || $at === 'A1') {
            return null;
        }

        [$col, $row] = Coordinate::indexesFromString($at);

        return ['rows' => $row - 1, 'cols' => $col - 1];
    }

    /**
     * Where each picture sits, with no bytes kept.
     *
     * @return list<array<string, mixed>>
     */
    private function pictureSpots(Worksheet $sheet): array
    {
        $spots = [];

        foreach ($sheet->getDrawingCollection() as $n => $drawing) {
            if ($drawing instanceof Drawing || $drawing instanceof MemoryDrawing) {
                $spots[] = self::spot($drawing, (int) $n);
            }
        }

        return $spots;
    }

    /**
     * Each picture where it sits, its bytes written as `<sheet>-<n>.<ext>`.
     *
     * @param  array{0: string, 1: int}  $to
     * @return list<array<string, mixed>>
     */
    private function pictures(Worksheet $sheet, array $to): array
    {
        [$folder, $index] = $to;
        $kept = [];

        foreach ($sheet->getDrawingCollection() as $n => $drawing) {
            try {
                if ($drawing instanceof Drawing) {
                    $ext = strtolower($drawing->getExtension());
                    $bytes = $drawing->getPath() === '' ? false : @file_get_contents($drawing->getPath());
                } elseif ($drawing instanceof MemoryDrawing && $drawing->getImageResource() !== null) {
                    $ext = 'png';
                    ob_start();
                    imagepng($drawing->getImageResource());
                    $bytes = ob_get_clean();
                } else {
                    continue;
                }
            } catch (Throwable) {
                continue;
            }

            if (! is_string($bytes) || $bytes === '' || ! in_array($ext, ['png', 'jpg', 'jpeg', 'gif', 'webp', 'bmp', 'svg'], true)) {
                continue;
            }

            $ext = $ext === 'jpeg' ? 'jpg' : $ext;
            $file = $index.'-'.count($kept).'.'.$ext;

            if (@file_put_contents($folder.'/'.$file, $bytes) === false) {
                continue;
            }

            $kept[] = [...self::spot($drawing, (int) $n), 'file' => $file];
        }

        return $kept;
    }

    /**
     * Where a picture sits: its number on the sheet (`n`, as edits name it),
     * the cell its top left is in and how far into it, its size; and, for one
     * that grows with its cells (Excel's "move and size with cells"), the cell
     * its bottom right is in (`to`, `x2`, `y2`).
     *
     * @return array<string, mixed>
     */
    private static function spot(Drawing|MemoryDrawing $drawing, int $n): array
    {
        // Excel keeps most pictures by both corners' cells: placed by them, a
        // picture covers the same cells here as there, whatever columns measure
        $sized = $drawing->getCoordinates2() !== '';

        return [
            'n' => $n,
            'at' => $drawing->getCoordinates(),
            'x' => $drawing->getOffsetX(),
            'y' => $drawing->getOffsetY(),
            'w' => $drawing->getWidth(),
            'h' => $drawing->getHeight(),
            'name' => $drawing->getName() ?: $drawing->getDescription(),
            ...($sized ? ['to' => $drawing->getCoordinates2(), 'x2' => $drawing->getOffsetX2(), 'y2' => $drawing->getOffsetY2()] : []),
        ];
    }
}
