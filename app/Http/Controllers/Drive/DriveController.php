<?php

namespace App\Http\Controllers\Drive;

use App\Http\Controllers\Concerns\ActsForOwner;
use App\Http\Controllers\Controller;
use App\Models\Drive\DriveFile;
use App\Models\Drive\DriveFolder;
use App\Models\Drive\PdfExtract;
use App\Models\Drive\Transcript;
use App\Models\Project;
use App\Support\Dino\Dino;
use App\Support\Drive\PictureLooks;
use App\Support\Folders;
use App\Support\ListSorts;
use App\Support\Whisper\Whisper;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Gate;
use Illuminate\Validation\Rule;
use Inertia\Inertia;
use Inertia\Response;
use RuntimeException;

class DriveController extends Controller
{
    use ActsForOwner;

    /**
     * How the file list can be sorted: key => [column, direction].
     */
    private const SORTS = [
        'newest' => ['created_at', 'desc'],
        'oldest' => ['created_at', 'asc'],
        'name' => ['name', 'asc'],
        'size' => ['size', 'desc'],
        // Each the other way round
        'name_desc' => ['name', 'desc'],
        'smallest' => ['size', 'asc'],
    ];

    private const KINDS = ['image', 'pdf', 'doc', 'audio', 'video', 'model', 'archive', 'other'];

    /**
     * Browse a folder of the user's or the project's Drive (the root when none
     * is given), or search every folder when there is a query -- or, given a
     * picture as `similar`, list the Drive's pictures that look like it.
     */
    public function index(Request $request): Response
    {
        $owner = $this->owner($request);

        $filters = $request->validate([
            'folder' => ['nullable', 'string'],
            'q' => ['nullable', 'string', 'max:255'],
            'sort' => ['nullable', Rule::in(array_keys(self::SORTS))],
            'type' => ['nullable', Rule::in(self::KINDS)],
            'similar' => ['nullable', 'string', 'max:32'],
        ]);

        $folder = Folders::open(DriveFolder::class, $owner, $filters['folder'] ?? null);
        $query = trim($filters['q'] ?? '');
        $searching = $query !== '';
        $mayChange = ! $owner instanceof Project || Gate::allows('contribute', $owner);
        // Each folder stays in the order this person last put it in
        $sort = ListSorts::settle($request->user(), DriveFolder::class, $owner, $folder, $filters['sort'] ?? null, array_keys(self::SORTS), 'newest');
        $type = $filters['type'] ?? null;
        [$column, $direction] = self::SORTS[$sort];

        $allFolders = Folders::all(DriveFolder::class, $owner);
        $paths = DriveFolder::pathsById($allFolders);

        $similar = isset($filters['similar']) && Dino::on()
            ? $this->similar($owner->driveFiles()->where('ref_id', $filters['similar'])->firstOrFail(), $paths)
            : null;

        $files = $similar !== null ? $similar['files'] : $owner->driveFiles()
            ->with(['source:id,ref_id,name,user_id,project_id', 'transcript:id,drive_file_id,state,progress,truth_checked_at', 'pdfExtract:id,drive_file_id,state,kind'])
            ->withCount('edits')
            ->when(! $searching, fn ($files) => $files->where('folder_id', $folder?->id))
            // By its name, a recording by what it says, or a PDF by its words (#77)
            ->when($searching, fn ($files) => $files->where(fn ($found) => $found
                ->whereLike('name', "%{$query}%")
                ->orWhereHas('pdfExtract', fn ($pdf) => $pdf->where('state', PdfExtract::DONE)->whereLike('text', "%{$query}%"))
                ->orWhereHas('transcript', fn ($transcript) => $transcript->where('state', Transcript::DONE)
                    // Someone who can only look finds it once it is checked to the end
                    ->when(! $mayChange, fn ($checked) => $checked->whereNotNull('truth_checked_at'))
                    ->where(fn ($words) => $words->whereLike('truth', "%{$query}%")->orWhere(fn ($heard) => $heard->whereNull('truth')->whereLike('text', "%{$query}%"))))))
            ->when($type, fn ($files) => $files->where('kind', $type))
            ->orderBy($column, $direction)
            ->orderByDesc('id')
            ->get()
            ->map(fn (DriveFile $file) => [
                ...$file->card(),
                // Search results come from every folder, so say where each one lives
                ...($searching ? ['path' => $paths[$file->folder_id] ?? null] : []),
            ]);

        return Inertia::render('drive/Index', [
            'folder' => $folder?->only(['ref_id', 'name']),
            'breadcrumbs' => Folders::crumbs($folder),
            // A type filter is about files, so it hides folders; look-alikes too
            'folders' => Folders::listed($allFolders, $folder, $query, $paths, hide: $type !== null || $similar !== null),
            'files' => $files,
            'filters' => ['q' => $query, 'sort' => $sort, 'type' => $type],
            // The picture whose look-alikes these are, or why they could not be found
            'similar' => $similar === null ? null : ['file' => $similar['file'], 'problem' => $similar['problem']],
            // Whether a picture's menu offers "Find similar": this machine has the model
            'findSimilar' => Dino::on(),
            // Whether a recording's menu offers "Transcribe": this machine has speech-to-text
            'transcribe' => Whisper::on(),
            'allFolders' => fn () => DriveFolder::paths($allFolders),
            // How much the whole Drive holds, and how much more waits in the trash
            'usage' => fn () => [
                'bytes' => (int) $owner->driveFiles()->sum('size'),
                'files' => $owner->driveFiles()->count(),
                'trash' => (int) $owner->driveFiles()->onlyTrashed()->sum('size'),
            ],
        ]);
    }

    /**
     * The pictures in `$picture`'s Drive that look like it, most alike first,
     * from every folder, so each says where it lives, and whether it is
     * almost the same picture.
     *
     * @param  array<int, string>  $paths
     * @return array{file: array<string, mixed>, files: list<array<string, mixed>>, problem: string|null}
     */
    private function similar(DriveFile $picture, array $paths): array
    {
        try {
            $found = PictureLooks::similar($picture);
            $problem = null;
        } catch (RuntimeException $e) {
            report($e);
            $found = [];
            $problem = 'Pictures can’t be compared right now: the picture model isn’t answering.';
        }

        return [
            'file' => $picture->card(),
            'files' => array_map(fn (array $one) => [
                ...$one['file']->card(),
                'path' => $paths[$one['file']->folder_id] ?? null,
                // How alike, 0 to 1; and almost the same picture: a copy resized,
                // recompressed, cropped a little
                'alike' => $one['score'],
                'same' => $one['score'] >= PictureLooks::SAME,
            ], $found),
            'problem' => $problem,
        ];
    }

    /**
     * The user's or the project's images -- or videos -- newest first, for
     * the pickers in notes and on boards.
     */
    public function pick(Request $request): JsonResponse
    {
        $request->validate([
            'q' => ['nullable', 'string', 'max:255'],
            'kind' => ['nullable', Rule::in(['image', 'video', 'media', 'model', 'any'])],
        ]);

        $kind = $request->input('kind');
        // "media": pictures and videos together, as a note's carousel takes them
        $mimes = match ($kind) {
            'video' => DriveFile::VIDEO_MIMES,
            'media' => [...DriveFile::IMAGE_MIMES, ...DriveFile::VIDEO_MIMES],
            default => DriveFile::IMAGE_MIMES,
        };

        $files = $this->owner($request)->driveFiles()
            // A 3D model is told by its kind, its mime types being many
            ->when($kind === 'model', fn ($query) => $query->where('kind', 'model'))
            // Any file at all: one a browser check adds to a page, say
            ->when(! in_array($kind, ['any', 'model'], true), fn ($query) => $query->whereIn('mime', $mimes))
            ->when($request->filled('q'), fn ($query) => $query->whereLike('name', '%'.$request->string('q').'%'))
            ->latest()
            ->limit(120)
            ->get();

        return response()->json([
            'files' => $files->map(fn (DriveFile $file) => $file->card()),
        ]);
    }
}
