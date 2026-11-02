<?php

namespace App\Http\Controllers\Music;

use App\Http\Controllers\Concerns\BrowsesFolders;
use App\Http\Controllers\Concerns\SavesRevisions;
use App\Http\Controllers\Controller;
use App\Models\Music\Song;
use App\Models\Music\SongFolder;
use App\Models\Owner;
use App\Support\Music\SongContent;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\RedirectResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Gate;
use Inertia\Inertia;
use Inertia\Response;

class SongController extends Controller
{
    use BrowsesFolders, SavesRevisions;

    /**
     * Browse a folder of the user's or the project's songs (the top level
     * when none is given), or search every folder when there is a query.
     */
    public function index(Request $request): Response
    {
        return $this->browse(
            $request,
            'songs/Index',
            'songs',
            $this->owner($request)->songs(),
            ['title'],
            fn (Song $song) => ['summary' => $song->summary()],
        );
    }

    /**
     * Start a song -- a drum kit and a piano -- in a folder when one is
     * given, and open it.
     */
    public function store(Request $request): RedirectResponse
    {
        $owner = $this->owner($request, 'contribute');

        $validated = $request->validate([
            'folder' => ['nullable', 'string', self::ownFolder($owner)],
            'title' => ['nullable', 'string', 'max:255'],
        ]);

        $song = (new Song)->ownedBy($owner, $request->user());
        $song->folder_id = self::folderId($validated['folder'] ?? null);
        $song->title = trim((string) ($validated['title'] ?? '')) ?: __('New song');
        $song->content = SongContent::starter();
        $song->save();

        return to_route('songs.show', $song);
    }

    /**
     * The song, to play and change.
     */
    public function show(Song $song): Response
    {
        Gate::authorize('view', $song);

        return Inertia::render('songs/Show', [
            'song' => $song->only(['ref_id', 'title', 'content', 'revision', 'updated_at']),
            'editable' => Gate::allows('update', $song),
            'breadcrumbs' => self::crumbs($song->folder),
        ]);
    }

    /**
     * The user's or the project's songs, newest first, for choosing one to
     * show somewhere else.
     */
    public function pick(Request $request): JsonResponse
    {
        return $this->picker($request, 'songs', fn (Owner $owner) => $owner->songs());
    }

    /**
     * What the song holds, for playing it somewhere other than its own page:
     * a note's block.
     */
    public function content(Song $song): JsonResponse
    {
        Gate::authorize('view', $song);

        return response()->json([
            ...$song->only(['ref_id', 'title', 'content', 'revision']),
            'summary' => $song->summary(),
        ]);
    }

    /**
     * Autosave the song's title and what it holds, or move it to another
     * folder. A save made from an older revision than the one kept is
     * refused (409) with what is there now, rather than undoing someone
     * else's change.
     */
    public function update(Request $request, Song $song): JsonResponse|RedirectResponse
    {
        Gate::authorize('update', $song);

        $validated = $request->validate([
            'title' => ['sometimes', 'nullable', 'string', 'max:255'],
            'content' => ['sometimes', 'array'],
            'folder' => ['sometimes', 'nullable', 'string', self::ownFolder($song->owner())],
            'revision' => ['sometimes', 'integer', 'min:0'],
        ]);

        if ($stale = $this->staleSave($song, $validated['revision'] ?? null, 'song', ['title', 'content'], __('Someone else changed this song since you opened it.'))) {
            return $stale;
        }

        if (array_key_exists('title', $validated)) {
            $song->title = (string) $validated['title'];
        }

        if (array_key_exists('content', $validated)) {
            $song->content = SongContent::clean($validated['content']);
        }

        if (array_key_exists('folder', $validated)) {
            $song->folder_id = self::folderId($validated['folder']);
        }

        $song->save();

        // The studio autosaves with fetch; the list moves songs through Inertia
        if (! $request->expectsJson()) {
            return back();
        }

        return response()->json($song->only(['revision', 'updated_at', 'content']));
    }

    /**
     * Delete the song.
     */
    public function destroy(Song $song): RedirectResponse
    {
        Gate::authorize('delete', $song);

        return self::deleted($song, 'songs.index', __('Song deleted.'));
    }

    protected static function folderModel(): string
    {
        return SongFolder::class;
    }
}
