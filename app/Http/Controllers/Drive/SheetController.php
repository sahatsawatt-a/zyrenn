<?php

namespace App\Http\Controllers\Drive;

use App\Http\Controllers\Controller;
use App\Models\Drive\DriveFile;
use App\Support\Spreadsheet\DriveSheets;
use App\Support\Spreadsheet\SheetEdits;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Gate;
use RuntimeException;
use Symfony\Component\HttpFoundation\BinaryFileResponse;

/**
 * A Drive spreadsheet, seen and changed in the Drive: its sheets, a sheet's
 * rows a page at a time, its pictures, edits to it (SheetEdits, the same
 * MCP's edit-spreadsheet makes). Seen in the Drive's preview and in the
 * Spreadsheets app (Sheets\SpreadsheetController).
 */
class SheetController extends Controller
{
    /** Its sheets, without their cells, and what may be done with it. */
    public function show(DriveFile $file): JsonResponse
    {
        Gate::authorize('view', $file);
        abort_unless(DriveSheets::wanted($file), 422, 'It isn’t a spreadsheet this can read.');

        return response()->json($this->about($file));
    }

    /** Rows `from`..`to` of one sheet. */
    public function rows(Request $request, DriveFile $file, string $sheet): JsonResponse
    {
        Gate::authorize('view', $file);
        abort_unless(DriveSheets::wanted($file), 422, 'It isn’t a spreadsheet this can read.');
        $validated = $request->validate([
            'from' => ['nullable', 'integer', 'min:1'],
            'to' => ['nullable', 'integer', 'min:1'],
        ]);

        try {
            $read = DriveSheets::sheet($file, $sheet);
        } catch (RuntimeException $e) {
            abort(422, $e->getMessage());
        }

        $from = (int) ($validated['from'] ?? 1);

        return response()->json([
            'version' => DriveSheets::version($file),
            'sheet' => DriveSheets::rows($read, $from, (int) ($validated['to'] ?? $from + 199)),
        ]);
    }

    public function picture(DriveFile $file, string $name): BinaryFileResponse
    {
        Gate::authorize('view', $file);
        $path = DriveSheets::picture($file, $name);
        abort_if($path === null, 404);

        return response()->file($path, ['Cache-Control' => 'private, max-age=3600']);
    }

    /** Edits made, in order; what it is now. */
    public function update(Request $request, DriveFile $file): JsonResponse
    {
        Gate::authorize('update', $file);
        abort_unless(DriveSheets::wanted($file), 422, 'It isn’t a spreadsheet this can read.');
        $validated = $request->validate([
            'ops' => ['required', 'array', 'min:1', 'max:'.SheetEdits::MOST_OPS],
            'ops.*' => ['array'],
            'ops.*.op' => ['required', 'string', 'in:'.implode(',', SheetEdits::OPS)],
        ]);

        try {
            $done = SheetEdits::apply($file, $request->input('ops'), $request->user());
        } catch (RuntimeException $e) {
            abort(422, $e->getMessage());
        }

        return response()->json([
            ...$this->about($done['file']),
            'kept_original' => $done['kept_original'],
            // Saved as a new file beside it: the page goes on with that one
            'moved_to' => $done['file']->is($file) ? null : $done['file']->card(),
        ]);
    }

    /** @return array<string, mixed> */
    private function about(DriveFile $file): array
    {
        try {
            $book = DriveSheets::book($file);
        } catch (RuntimeException $e) {
            abort(422, $e->getMessage());
        }

        return [
            ...$book,
            'file' => $file->card(),
            'editable' => Gate::allows('update', $file),
            // Saved in its own format, or as a new xlsx beside it
            'writable' => DriveSheets::writable($file),
        ];
    }
}
