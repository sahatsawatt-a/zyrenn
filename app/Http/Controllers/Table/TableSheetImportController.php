<?php

namespace App\Http\Controllers\Table;

use App\Http\Controllers\Controller;
use App\Models\Drive\DriveFile;
use App\Models\Table\Table;
use App\Support\Spreadsheet\DriveSheets;
use App\Support\Spreadsheet\Workbook;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Gate;
use RuntimeException;

/**
 * A spreadsheet brought into a table, read for its import (TableImportDialog):
 * each sheet's rows as words, as a CSV's would be -- numbers plainly, dates
 * as YYYY-MM-DD, the rest as Excel shows it -- for the same column matching.
 * From a file sent from the device, or one in the Drive.
 */
class TableSheetImportController extends Controller
{
    /** As many rows as an import takes (csvImport.ts MOST_ROWS), and one more to say there were more. */
    public const MOST_ROWS = 20001;

    public function __invoke(Request $request, Table $table): JsonResponse
    {
        Gate::authorize('update', $table);
        $validated = $request->validate([
            'file' => ['required_without:drive', 'file', 'max:'.DriveFile::MAX_KB],
            'drive' => ['required_without:file', 'string', 'max:16'],
        ]);

        $file = isset($validated['drive']) ? DriveFile::query()->where('ref_id', $validated['drive'])->first() : null;
        abort_if(isset($validated['drive']) && ($file === null || Gate::denies('view', $file)), 404);

        try {
            $sheets = $file !== null ? $this->fromDrive($file) : $this->fromUpload($request);
        } catch (RuntimeException $e) {
            abort(422, $e->getMessage());
        }

        return response()->json(['sheets' => array_values(array_filter(array_map(fn (array $sheet) => $sheet['hidden'] ? null : [
            'name' => $sheet['name'],
            'rows' => array_map(
                fn (array $row) => array_map(self::words(...), $row),
                array_slice(Workbook::values($sheet), 0, self::MOST_ROWS),
            ),
        ], $sheets)))]);
    }

    /** @return list<array<string, mixed>> */
    private function fromUpload(Request $request): array
    {
        $upload = $request->file('file');
        $name = $upload->getClientOriginalName();

        if (! Workbook::handles($name)) {
            throw new RuntimeException('“'.$name.'” isn’t a spreadsheet this can read.');
        }

        return Workbook::read((string) $upload->getRealPath(), $name)['sheets'];
    }

    /** @return list<array<string, mixed>> */
    private function fromDrive(DriveFile $file): array
    {
        if (! DriveSheets::wanted($file)) {
            throw new RuntimeException('“'.$file->name.'” isn’t a spreadsheet this can read.');
        }

        $book = DriveSheets::book($file);

        return array_map(fn (array $about) => DriveSheets::sheet($file, $about['name']), $book['sheets']);
    }

    /** A value as words, as the import reads them. */
    private static function words(string|int|float|bool|null $value): string
    {
        return match (true) {
            $value === null => '',
            is_bool($value) => $value ? 'TRUE' : 'FALSE',
            // Every digit it has, as few as say it exactly
            is_float($value) => (string) json_encode($value),
            default => str_ends_with((string) $value, ' 00:00:00') ? substr((string) $value, 0, 10) : (string) $value,
        };
    }
}
