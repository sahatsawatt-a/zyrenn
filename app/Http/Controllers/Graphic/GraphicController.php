<?php

namespace App\Http\Controllers\Graphic;

use App\Http\Controllers\Concerns\ActsForOwner;
use App\Http\Controllers\Concerns\SavesRevisions;
use App\Http\Controllers\Controller;
use App\Models\Drive\DriveFile;
use App\Models\Graphic\BrandKit;
use App\Models\Graphic\Graphic;
use App\Models\Project;
use App\Support\Graphic\GraphicPages;
use App\Support\OwnerUrl;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\RedirectResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Gate;
use Illuminate\Support\Facades\Storage;
use Inertia\Inertia;
use Inertia\Response;
use Symfony\Component\HttpFoundation\StreamedResponse;

/**
 * Graphics, the Media app's designs: listed, started at a size (blank, from
 * a template, or another graphic made again at another size), opened in the
 * design editor, saved a moment after each change -- a save from an older
 * revision than the one kept refused (409) -- and deleted. Each keeps a
 * small picture of its first page for its list.
 */
class GraphicController extends Controller
{
    use ActsForOwner, SavesRevisions;

    /** The largest picture of a first page kept, as a data URL. */
    private const MOST_PREVIEW = 600_000;

    public function index(Request $request): Response
    {
        $owner = $this->owner($request);

        return Inertia::render('media/Graphics', [
            'graphics' => $owner->graphics()->latest('updated_at')->orderByDesc('id')->limit(300)->get()
                ->map(fn (Graphic $graphic) => $graphic->card()),
            'editable' => ! $owner instanceof Project || Gate::allows('contribute', $owner),
        ]);
    }

    /**
     * A new graphic at a size: one white page, or the pages it is given (a
     * template, or another graphic made again at this size).
     */
    public function store(Request $request): JsonResponse|RedirectResponse
    {
        $owner = $this->owner($request, 'contribute');
        [$least, $most] = GraphicPages::SIDES;

        $validated = $request->validate([
            'name' => ['nullable', 'string', 'max:255'],
            'width' => ['required', 'integer', "between:{$least},{$most}"],
            'height' => ['required', 'integer', "between:{$least},{$most}"],
            ...GraphicPages::rules(),
        ]);

        $width = (int) $validated['width'];
        $height = (int) $validated['height'];
        $graphic = (new Graphic)->ownedBy($owner, $request->user());
        $graphic->name = trim((string) ($validated['name'] ?? '')) ?: __('Untitled design');
        $graphic->width = $width;
        $graphic->height = $height;
        $graphic->pages = isset($validated['pages'])
            ? GraphicPages::clean($validated['pages'], $width, $height)
            : GraphicPages::starter($width, $height);
        $graphic->save();

        return $request->expectsJson()
            ? response()->json(['graphic' => $graphic->card(), 'url' => route('graphics.show', $graphic)], 201)
            : to_route('graphics.show', $graphic);
    }

    public function show(Graphic $graphic): Response
    {
        Gate::authorize('view', $graphic);
        $owner = $graphic->owner();

        return Inertia::render('media/Graphic', [
            'graphic' => [
                ...$graphic->only(['ref_id', 'name', 'width', 'height', 'pages', 'revision', 'updated_at']),
                // None yet (a copy at another size, a template just started): drawn when it is opened
                'previewed' => $graphic->preview !== null,
            ],
            'editable' => Gate::allows('update', $graphic),
            'back' => OwnerUrl::to($owner, 'graphics.index'),
            // A project's can be sent to its content planner
            'project' => $owner instanceof Project ? $owner->only(['ref_id', 'name']) : null,
            'brand' => $owner->brandKit()->first()?->content ?? BrandKit::EMPTY,
        ]);
    }

    /**
     * Autosave its name, size and pages, and the picture of its first page.
     */
    public function update(Request $request, Graphic $graphic): JsonResponse
    {
        Gate::authorize('update', $graphic);
        [$least, $most] = GraphicPages::SIDES;

        $validated = $request->validate([
            'name' => ['sometimes', 'nullable', 'string', 'max:255'],
            'width' => ['sometimes', 'integer', "between:{$least},{$most}"],
            'height' => ['sometimes', 'integer', "between:{$least},{$most}"],
            ...GraphicPages::rules(),
            'revision' => ['sometimes', 'integer', 'min:0'],
            'preview' => ['sometimes', 'nullable', 'string', 'max:'.self::MOST_PREVIEW, 'starts_with:data:image/jpeg;base64,'],
        ]);

        if ($stale = $this->staleSave($graphic, $validated['revision'] ?? null, 'graphic', ['name', 'width', 'height', 'pages'], __('Someone else changed this design since you opened it.'))) {
            return $stale;
        }

        if (array_key_exists('name', $validated)) {
            $graphic->name = trim((string) $validated['name']) ?: __('Untitled design');
        }

        $graphic->width = (int) ($validated['width'] ?? $graphic->width);
        $graphic->height = (int) ($validated['height'] ?? $graphic->height);

        if (isset($validated['pages'])) {
            $graphic->pages = GraphicPages::clean($validated['pages'], $graphic->width, $graphic->height);
        }

        if (! empty($validated['preview'])) {
            $bytes = base64_decode(substr($validated['preview'], strlen('data:image/jpeg;base64,')), true);

            if ($bytes !== false && str_starts_with($bytes, "\xFF\xD8")) {
                $path = $graphic->preview ?? $graphic->owner()->driveDirectory().'/graphics/'.$graphic->ref_id.'.jpg';
                Storage::disk(DriveFile::DISK)->put($path, $bytes);
                $graphic->preview = $path;
                // A new picture of it is a change its list shows
                $graphic->touch();
            }
        }

        $graphic->save();

        return response()->json($graphic->only(['revision', 'updated_at']));
    }

    public function destroy(Graphic $graphic): JsonResponse|RedirectResponse
    {
        Gate::authorize('delete', $graphic);
        $back = OwnerUrl::to($graphic->owner(), 'graphics.index');
        $graphic->delete();

        return request()->expectsJson() ? response()->json(['deleted' => true]) : redirect($back);
    }

    /** The picture of its first page, for its list. */
    public function preview(Graphic $graphic): StreamedResponse
    {
        Gate::authorize('view', $graphic);
        abort_if($graphic->preview === null || ! Storage::disk(DriveFile::DISK)->exists($graphic->preview), 404);

        return Storage::disk(DriveFile::DISK)->response($graphic->preview, $graphic->ref_id.'.jpg', [
            'Cache-Control' => 'private, max-age=31536000, immutable',
        ]);
    }
}
