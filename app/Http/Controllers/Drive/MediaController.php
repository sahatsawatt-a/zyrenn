<?php

namespace App\Http\Controllers\Drive;

use App\Http\Controllers\Concerns\ActsForOwner;
use App\Http\Controllers\Controller;
use App\Models\Drive\DriveFile;
use App\Models\Drive\DriveFolder;
use App\Support\Folders;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\Rule;
use Inertia\Inertia;
use Inertia\Response;

/**
 * The Media editor app: the videos, sounds and photos of wherever the page
 * is -- from every folder of its Drive, newest first -- each opened in its
 * editor (the media editor, or the photo editor) from here. What is made is
 * kept in the Drive, beside what it was made from.
 */
class MediaController extends Controller
{
    use ActsForOwner;

    /** The kinds it lists, as the Drive keeps them. */
    private const KINDS = ['video', 'audio', 'image'];

    private const MOST = 300;

    public function index(Request $request): Response
    {
        $owner = $this->owner($request);
        $filters = $request->validate([
            'q' => ['nullable', 'string', 'max:255'],
            'kind' => ['nullable', Rule::in(self::KINDS)],
        ]);
        $query = trim($filters['q'] ?? '');
        $kind = $filters['kind'] ?? null;
        $paths = DriveFolder::pathsById(Folders::all(DriveFolder::class, $owner));

        $files = $owner->driveFiles()
            ->with('source:id,ref_id,name,user_id,project_id')
            ->withCount('edits')
            ->whereIn('kind', $kind ? [$kind] : self::KINDS)
            ->when($query !== '', fn ($files) => $files->whereLike('name', "%{$query}%"))
            ->latest()
            ->orderByDesc('id')
            ->limit(self::MOST)
            ->get()
            ->map(fn (DriveFile $file) => [
                ...$file->card(),
                'path' => $paths[$file->folder_id] ?? null,
                // Made in an editor: what from, said in a few words
                'edited' => $file->source_id !== null && is_array($file->edit),
            ]);

        return Inertia::render('media/Index', [
            'files' => $files,
            'filters' => ['q' => $query, 'kind' => $kind],
            // How many of each there are, for the tabs
            'counts' => $owner->driveFiles()->whereIn('kind', self::KINDS)
                ->select('kind', DB::raw('count(*) as count'))->groupBy('kind')
                ->pluck('count', 'kind'),
        ]);
    }
}
