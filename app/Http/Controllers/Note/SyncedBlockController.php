<?php

namespace App\Http\Controllers\Note;

use App\Http\Controllers\Controller;
use App\Models\Note\Note;
use App\Models\Project;
use App\Models\User;
use App\Support\Drive\PictureSizes;
use App\Support\Note\SyncedBlocks;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Gate;
use Illuminate\Support\Str;

/**
 * Words shown in several notes at once (SyncedBlocks), as the note showing
 * one asks about it: the ones there are to show, a new one made of some of
 * its blocks, what one says and the notes it is in, and unsyncing it in all
 * of them. What it says is changed as any note's is.
 */
class SyncedBlockController extends Controller
{
    /** The most offered to choose from. */
    private const OFFERED = 30;

    /**
     * The note's owner's synced blocks, the last changed first: those with
     * these words, when there are any.
     */
    public function index(Request $request, Note $note): JsonResponse
    {
        Gate::authorize('view', $note);

        $words = trim((string) ($request->validate(['q' => ['nullable', 'string', 'max:255']])['q'] ?? ''));
        $like = '%'.addcslashes($words, '%_\\').'%';

        $found = SyncedBlocks::of($note->owner())
            ->whereKeyNot($note->getKey())
            ->when($words !== '', fn ($query) => $query->where(fn ($any) => $any->whereLike('title', $like)->orWhereLike('plain_text', $like)))
            ->latest('updated_at')
            ->latest('id')
            ->limit(self::OFFERED)
            ->get();

        return response()->json([
            'blocks' => $found->map(fn (Note $synced) => [
                'ref' => $synced->ref_id,
                'name' => SyncedBlocks::name($synced),
                // What it says where its name doesn't: around the words looked for
                'snippet' => $words !== '' ? $synced->snippet($words) : Str::limit(trim((string) preg_replace('/\s+/u', ' ', (string) $synced->plain_text)), 120),
                'notes' => SyncedBlocks::uses($synced)->count(),
            ])->values(),
        ]);
    }

    /**
     * Some of a note's blocks made a synced block, of the note's owner's. The
     * note then shows it in their place, which its page does.
     */
    public function store(Request $request, Note $note): JsonResponse
    {
        Gate::authorize('update', $note);

        $validated = $request->validate([
            'content' => ['present', 'array', 'max:2000'],
            'content.*' => ['array'],
        ]);

        $synced = SyncedBlocks::make($note->owner(), $request->user()->id, array_values($validated['content']));

        return response()->json($this->shown($synced, $request->user(), $note), 201);
    }

    /**
     * What one says, whether the reader may change it, and the notes it is
     * in. "in" is the note asking: one of another space is told whose it is.
     */
    public function show(Request $request, Note $synced): JsonResponse
    {
        abort_unless($synced->synced, 404);
        Gate::authorize('view', $synced);

        $asked = $request->validate(['in' => ['nullable', 'string', 'max:16']])['in'] ?? null;

        return response()->json($this->shown($synced, $request->user(), $asked === null ? null : Note::query()->where('ref_id', $asked)->first()));
    }

    /**
     * Unsynced in every note it is in, each keeping its words: for someone
     * who may change all of them.
     */
    public function unsync(Request $request, Note $synced): JsonResponse
    {
        abort_unless($synced->synced, 404);
        Gate::authorize('delete', $synced);

        $kept = SyncedBlocks::uses($synced)->get()->filter(fn (Note $note) => $request->user()->cannot('update', $note))->count();

        abort_if($kept > 0, 403, __('It is in :notes you can’t change, so it can’t be unsynced there.', ['notes' => $kept === 1 ? __('a note') : $kept.' '.__('notes')]));

        SyncedBlocks::unsyncAll($synced, $request->user());

        return response()->json(['unsynced' => true]);
    }

    /**
     * Delete one that no note shows any more.
     */
    public function destroy(Note $synced): JsonResponse
    {
        abort_unless($synced->synced, 404);
        Gate::authorize('delete', $synced);
        abort_if(SyncedBlocks::uses($synced)->exists(), 409, __('It is still in a note.'));

        $synced->delete();

        return response()->json(['deleted' => true]);
    }

    /**
     * @return array<string, mixed>
     */
    private function shown(Note $synced, User $reader, ?Note $in): array
    {
        $owner = $synced->owner();
        $foreign = $in !== null && ($in->user_id !== $synced->user_id || $in->project_id !== $synced->project_id);

        return [
            'ref' => $synced->ref_id,
            'name' => SyncedBlocks::name($synced),
            'content' => $synced->content,
            'pictures' => PictureSizes::in($synced, $reader),
            'updated_at' => $synced->updated_at,
            'can_edit' => $reader->can('update', $synced),
            'can_unsync_all' => $reader->can('delete', $synced),
            // Whose it is, when not the note's: its other readers may not see it
            'from' => ! $foreign ? null : ($owner instanceof Project ? $owner->name : __('your own notes')),
            'used_in' => SyncedBlocks::usedIn($synced, $reader),
        ];
    }
}
