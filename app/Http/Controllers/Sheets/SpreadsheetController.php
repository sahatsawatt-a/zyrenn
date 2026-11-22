<?php

namespace App\Http\Controllers\Sheets;

use App\Http\Controllers\Concerns\ActsForOwner;
use App\Http\Controllers\Controller;
use App\Models\Drive\DriveFile;
use App\Models\Drive\DriveFolder;
use App\Support\Folders;
use App\Support\Spreadsheet\DriveSheets;
use App\Support\Spreadsheet\Office;
use App\Support\Spreadsheet\SheetEdits;
use App\Support\Spreadsheet\Workbook;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Gate;
use Inertia\Inertia;
use Inertia\Response;

/**
 * The Spreadsheets app (#189): the spreadsheets of wherever the page is --
 * from every folder of its Drive, latest changed first -- each opened in its
 * own page to see and edit, and a new, empty one made. The files stay in the
 * Drive, which only previews them.
 */
class SpreadsheetController extends Controller
{
    use ActsForOwner;

    private const MOST = 300;

    public function index(Request $request): Response
    {
        $owner = $this->owner($request);
        $filters = $request->validate(['q' => ['nullable', 'string', 'max:255']]);
        $query = trim($filters['q'] ?? '');
        $paths = DriveFolder::pathsById(Folders::all(DriveFolder::class, $owner));

        $files = $owner->driveFiles()
            ->with('editor:id,name')
            ->whereIn('ext', self::extensions())
            ->when($query !== '', fn ($files) => $files->whereLike('name', "%{$query}%"))
            ->latest('updated_at')
            ->orderByDesc('id')
            ->limit(self::MOST)
            ->get()
            ->map(fn (DriveFile $file) => [
                ...$file->card(),
                'path' => $paths[$file->folder_id] ?? null,
                'updated_at' => $file->updated_at,
                'edited_by' => $file->editor?->name,
            ]);

        return Inertia::render('sheets/Index', [
            'files' => $files,
            'filters' => ['q' => $query],
            'accept' => array_map(fn (string $ext) => '.'.$ext, self::extensions()),
        ]);
    }

    /** One spreadsheet, on its own page: seen, and edited by whoever may. */
    public function show(DriveFile $file): Response
    {
        Gate::authorize('view', $file);
        abort_unless(DriveSheets::wanted($file), 404);

        return Inertia::render('sheets/Show', [
            'file' => [
                ...$file->card(),
                'path' => $file->folder_id === null ? null : implode('/', array_map(fn (DriveFolder $folder) => $folder->name, $file->folder->ancestry())),
                'folder' => $file->folder?->ref_id,
            ],
            // Shared by link or sent by email, as in the Drive
            'canShare' => Gate::allows('update', $file),
        ]);
    }

    /** A new, empty spreadsheet in the Drive of wherever the page is. */
    public function store(Request $request): JsonResponse
    {
        $owner = $this->owner($request, 'contribute');
        $validated = $request->validate([
            'name' => ['nullable', 'string', 'max:200'],
            'folder' => ['nullable', 'string', Folders::rule(DriveFolder::class, $owner)],
        ]);
        $folder = filled($validated['folder'] ?? null)
            ? $owner->driveFolders()->where('ref_id', $validated['folder'])->first()
            : null;

        $file = SheetEdits::blank(trim((string) ($validated['name'] ?? '')) ?: 'Spreadsheet.xlsx', $owner, $folder, $request->user());

        return response()->json(['file' => $file->card()], 201);
    }

    /** @return list<string> the endings of the spreadsheets read here */
    private static function extensions(): array
    {
        return [...array_keys(Workbook::READERS), ...(Office::on() ? Workbook::CONVERTED : [])];
    }
}
