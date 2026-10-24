<?php

namespace App\Http\Controllers\Design;

use App\Http\Controllers\Concerns\BrowsesFolders;
use App\Http\Controllers\Concerns\SavesRevisions;
use App\Http\Controllers\Controller;
use App\Models\Design\Design;
use App\Models\Design\DesignFolder;
use App\Support\Design\Components;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\RedirectResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Gate;
use Inertia\Inertia;
use Inertia\Response;

class DesignController extends Controller
{
    use BrowsesFolders, SavesRevisions;

    /** The longest a design may be written: far more than any part needs. */
    public const MAX_SOURCE = 50000;

    /** A preview is a small PNG; anything larger is not one. */
    private const MAX_PREVIEW = 300000;

    /**
     * Browse a folder of the user's or the project's designs (the top level
     * when none is given), or search every folder when there is a query.
     */
    public function index(Request $request): Response
    {
        return $this->browse(
            $request,
            'designs/Index',
            'designs',
            $this->owner($request)->designs(),
            ['title', 'source'],
            fn (Design $design) => [
                'parts' => $design->partCount(),
                'picture' => $design->preview,
            ],
        );
    }

    /**
     * Start a design -- the starter box, or text brought along -- in a folder
     * when one is given, and open it.
     */
    public function store(Request $request): RedirectResponse
    {
        $owner = $this->owner($request, 'contribute');

        $validated = $request->validate([
            'folder' => ['nullable', 'string', self::ownFolder($owner)],
            'title' => ['nullable', 'string', 'max:255'],
            'source' => ['nullable', 'string', 'max:'.self::MAX_SOURCE],
        ]);

        $design = (new Design)->ownedBy($owner, $request->user());
        $design->folder_id = self::folderId($validated['folder'] ?? null);
        $design->title = trim((string) ($validated['title'] ?? '')) ?: __('New design');
        $design->source = $validated['source'] ?? Design::STARTER;
        $design->save();

        return to_route('designs.show', $design);
    }

    /**
     * Show the design, to change.
     */
    public function show(Request $request, Design $design): Response
    {
        Gate::authorize('view', $design);

        return Inertia::render('designs/Show', [
            'design' => [
                ...$design->only(['ref_id', 'title', 'source', 'revision', 'updated_at']),
                // Without one, the page sends a picture of it once it is built
                'has_preview' => $design->preview !== null,
            ],
            // The designs it uses whole, to build it with
            'components' => Components::of($design, $request->user()),
            'breadcrumbs' => self::crumbs($design->folder),
            // Whether this person builds by hand or reads the text first
            'code' => $request->user()->design_code,
            // The system's own design it stands in for, if it is one (SystemParts)
            'system' => $design->system_name,
        ]);
    }

    /**
     * Whether designs open on their text for the person, or on the builder:
     * theirs alone, on every device.
     */
    public function code(Request $request): JsonResponse
    {
        $validated = $request->validate(['open' => ['required', 'boolean']]);

        $request->user()->forceFill(['design_code' => $validated['open']])->save();

        return response()->json(['open' => $validated['open']]);
    }

    /**
     * The user's or the project's designs, newest first, for choosing one to
     * show somewhere else -- in a note.
     */
    public function pick(Request $request): JsonResponse
    {
        $request->validate(['q' => ['nullable', 'string', 'max:255']]);

        $designs = $this->owner($request)->designs()
            ->when($request->filled('q'), fn ($query) => $query
                ->whereLike('title', '%'.$request->string('q').'%'))
            ->latest('updated_at')
            ->limit(100)
            ->get(['ref_id', 'title', 'preview', 'updated_at']);

        return response()->json([
            'designs' => $designs->map(fn (Design $design) => [
                'ref_id' => $design->ref_id,
                'title' => $design->title,
                'preview' => $design->preview,
                'updated_at' => $design->updated_at?->toIso8601String(),
            ]),
        ]);
    }

    /**
     * A design's text, for building it somewhere other than its own page.
     */
    public function source(Request $request, Design $design): JsonResponse
    {
        Gate::authorize('view', $design);

        return response()->json([
            ...$design->only(['ref_id', 'title', 'source', 'revision']),
            'components' => Components::of($design, $request->user()),
        ]);
    }

    /**
     * Autosave the design's title and text, keep a picture of it for the
     * list, or move it to another folder.
     *
     * The page says which revision it last saw. When someone has saved since,
     * this save was made from an older copy: it is refused (409) with what is
     * there now, rather than quietly undoing their change.
     */
    public function update(Request $request, Design $design): JsonResponse|RedirectResponse
    {
        Gate::authorize('update', $design);

        $validated = $request->validate([
            'title' => ['sometimes', 'nullable', 'string', 'max:255'],
            'source' => ['sometimes', 'string', 'max:'.self::MAX_SOURCE],
            'preview' => ['sometimes', 'nullable', 'string', 'max:'.self::MAX_PREVIEW, 'starts_with:data:image/png;base64,'],
            'folder' => ['sometimes', 'nullable', 'string', self::ownFolder($design->owner())],
            'revision' => ['sometimes', 'integer', 'min:0'],
        ]);

        if ($stale = $this->staleSave($design, $validated['revision'] ?? null, 'design', ['title', 'source'], __('Someone else changed this design since you opened it.'))) {
            return $stale;
        }

        if (array_key_exists('title', $validated)) {
            $design->title = (string) $validated['title'];
        }

        if (array_key_exists('source', $validated)) {
            $design->source = $validated['source'];
        }

        if (array_key_exists('preview', $validated)) {
            $design->preview = $validated['preview'];
        }

        if (array_key_exists('folder', $validated)) {
            $design->folder_id = self::folderId($validated['folder']);
        }

        $design->save();

        // The design page autosaves with fetch; the list moves designs through Inertia
        if (! $request->expectsJson()) {
            return back();
        }

        return response()->json($design->only(['revision', 'updated_at']));
    }

    /**
     * Delete the design.
     */
    public function destroy(Design $design): RedirectResponse
    {
        Gate::authorize('delete', $design);

        $owner = $design->owner();
        $folder = $design->folder;
        $design->delete();

        Inertia::flash('toast', ['type' => 'success', 'message' => __('Design deleted.')]);

        return redirect(self::ownerRoute($owner, 'designs.index', $folder ? ['folder' => $folder->ref_id] : []));
    }

    protected static function folderModel(): string
    {
        return DesignFolder::class;
    }
}
