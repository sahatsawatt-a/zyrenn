<?php

namespace App\Http\Controllers\Note;

use App\Http\Controllers\Concerns\BrowsesFolders;
use App\Http\Controllers\Controller;
use App\Models\Folder;
use App\Models\Note\Note;
use App\Models\Note\NoteFolder;
use App\Models\Note\NoteVersion;
use App\Models\Owner;
use App\Support\Drive\PictureSizes;
use App\Support\Folders;
use App\Support\Live\Collab;
use App\Support\Live\Listed;
use App\Support\Note\NoteOrder;
use App\Support\Note\NotePdf;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\RedirectResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Context;
use Illuminate\Support\Facades\Gate;
use Inertia\Inertia;
use Inertia\Response;

class NoteController extends Controller
{
    use BrowsesFolders;

    protected static function orderable(): bool
    {
        return true;
    }

    protected static function orderedHere(Owner $owner, ?Folder $folder): bool
    {
        return NoteOrder::isOrdered($owner, $folder?->getKey());
    }

    /**
     * Browse a folder of the user's or the project's notes (the top level when
     * none is given), or search every folder when there is a query.
     */
    public function index(Request $request): Response
    {
        return $this->browse(
            $request,
            'notes/Index',
            'notes',
            $this->owner($request)->notes()->select(['id', 'ref_id', 'folder_id', 'title', 'plain_text', 'updated_by', 'updated_at', 'created_at']),
            ['title', 'plain_text'],
            fn (Note $note, string $query) => $query !== ''
                ? ['snippet' => $note->snippet($query)]
                : [],
        );
    }

    /**
     * Create a blank note, in a folder when one is given, and open it.
     */
    public function store(Request $request): RedirectResponse
    {
        $owner = $this->owner($request, 'contribute');

        $request->validate([
            'folder' => ['nullable', 'string', self::ownFolder($owner)],
        ]);

        $note = (new Note)->ownedBy($owner, $request->user());
        $note->folder_id = self::folderId($request->input('folder'));
        $note->save();

        return to_route('notes.show', $note);
    }

    /**
     * Put a folder's notes in an order to read them in, the first first
     * (#117); those not named come after. No notes takes the order away.
     */
    public function order(Request $request): JsonResponse|RedirectResponse
    {
        $owner = $this->owner($request, 'contribute');

        $validated = $request->validate([
            'folder' => ['nullable', 'string', self::ownFolder($owner)],
            'notes' => ['present', 'array', 'max:2000'],
            'notes.*' => ['string', 'max:16'],
        ]);

        $folder = self::folderId($validated['folder'] ?? null);
        $ids = NoteOrder::in($owner, $folder)->whereIn('ref_id', $validated['notes'])->pluck('id', 'ref_id');
        NoteOrder::set($owner, $folder, array_values(array_filter(array_map(fn (string $ref) => $ids[$ref] ?? null, $validated['notes']))));

        // Whoever has the folder open sees the new order
        if ($first = NoteOrder::in($owner, $folder)->first()) {
            Listed::changed($first);
        }

        return $request->expectsJson() ? response()->json(['ordered' => $ids->isNotEmpty()]) : back();
    }

    /**
     * Show the note editor.
     */
    public function show(Request $request, Note $note): Response
    {
        Gate::authorize('view', $note);

        // To be printed or pictured, its synced blocks' words are in their
        // place; its editor fetches each, to be changed there
        $printed = in_array($request->query('print'), NotePdf::STYLES, true);

        return Inertia::render('notes/Show', [
            'note' => [
                ...$note->only(['ref_id', 'title', 'is_wide', 'updated_at', 'created_at', 'synced']),
                // Edited live, its words come with its shared document
                // (useShared): here they would only be sent a second time
                'content' => match (true) {
                    $printed => $note->openedContent($request->user()),
                    Collab::enabled() => null,
                    default => $note->content,
                },
                'folder' => $note->folder?->ref_id,
                'edited_by' => $note->editor?->name,
                // Its public link, while it is shared
                'share_url' => $note->shareUrl(),
                // Its PDF's own header and footer, when it has them
                'pdf_margins' => $note->pdf_margins,
            ],
            // How large its pictures are, to leave them their room
            'pictures' => PictureSizes::in($note, $request->user(), $printed ? $note->openedContent($request->user()) : null),
            'breadcrumbs' => self::crumbs($note->folder),
            // Its place among its folder's notes, when they are kept in order
            'sequence' => NoteOrder::around($note),
            // Where it can be moved, for its menu: only asked for when moving
            'allFolders' => Inertia::optional(fn () => NoteFolder::paths(Folders::all(NoteFolder::class, $note->owner()))),
        ]);
    }

    /**
     * Autosave the note's title, content and page width, or move it to
     * another folder.
     */
    public function update(Request $request, Note $note): JsonResponse|RedirectResponse
    {
        Gate::authorize('update', $note);

        $validated = $request->validate([
            'title' => ['sometimes', 'nullable', 'string', 'max:255'],
            'content' => ['sometimes', 'nullable', 'array'],
            'is_wide' => ['sometimes', 'boolean'],
            'folder' => ['sometimes', 'nullable', 'string', self::ownFolder($note->owner())],
        ]);

        if (array_key_exists('title', $validated)) {
            $validated['title'] = (string) $validated['title'];
        }

        if (array_key_exists('folder', $validated)) {
            $note->folder_id = self::folderId($validated['folder']);
            unset($validated['folder']);
        }

        // A change to the words is kept in the note's history (Note::booted)
        Context::addHidden(NoteVersion::VIA_CONTEXT, 'editor');
        $note->fill($validated)->save();

        // The editor autosaves with fetch; the notes list moves notes through Inertia
        if (! $request->expectsJson()) {
            return back();
        }

        return response()->json([
            'updated_at' => $note->updated_at,
        ]);
    }

    /**
     * Delete the note.
     */
    public function destroy(Note $note): RedirectResponse
    {
        Gate::authorize('delete', $note);

        return self::deleted($note, 'notes.index', __('Note deleted.'));
    }

    protected static function folderModel(): string
    {
        return NoteFolder::class;
    }
}
