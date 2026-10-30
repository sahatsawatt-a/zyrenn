<?php

namespace App\Http\Controllers;

use App\Models\Board\Board;
use App\Models\Note\Note;
use App\Support\Json;
use App\Support\Live\Collab;
use App\Support\Note\NoteBlocks;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Http\Response;
use Illuminate\Support\Facades\Gate;
use Illuminate\Support\Facades\Log;
use Illuminate\Validation\Rule;

/**
 * What the collaboration server asks of the app: whether someone may open a
 * shared note or board (with their own session), and -- with the shared
 * secret -- what one holds, and keeping what it has become.
 */
class CollabController extends Controller
{
    /**
     * May the signed-in user open this document, and change it? Asked with the
     * cookie their browser sent the collaboration server, and the build their
     * page runs: a page from an older build is told to reload (409), since its
     * editor would delete the blocks it doesn't know.
     */
    public function auth(Request $request): JsonResponse
    {
        $validated = $request->validate([
            'document' => ['required', 'string', 'max:64'],
            'build' => ['nullable', 'string', 'max:64'],
        ]);
        $thing = Collab::find($validated['document']);

        abort_if($thing === null, 404);
        Gate::authorize('view', $thing);

        $build = Collab::build();

        if ($build !== null && ($validated['build'] ?? null) !== $build) {
            return response()->json(['message' => 'This page is older than the app: reload it.', 'build' => $build], 409);
        }

        return response()->json([
            'user' => $request->user()->only(['id', 'name']),
            'read_only' => $request->user()->cannot('update', $thing),
            'build' => $build,
        ]);
    }

    /**
     * What a document is opened from: its shared state, or when it has none,
     * what the app keeps of it.
     */
    public function show(string $document): JsonResponse
    {
        $thing = Collab::find($document);
        abort_if($thing === null, 404);

        return response()->json(['state' => $thing->ydoc, ...Collab::values($thing)]);
    }

    /**
     * Keeps what a document has become. Search, the lists, Markdown and MCP
     * read the content; the shared state reopens it with everyone's edits.
     */
    public function update(Request $request, string $document): Response
    {
        $thing = Collab::find($document);
        abort_if($thing === null, 404);

        $validated = $request->validate([
            'state' => ['required', 'string'],
            'title' => ['present', 'nullable', 'string', 'max:255'],
            'updated_by' => ['nullable', 'integer', Rule::exists('users', 'id')],
            ...($thing instanceof Note ? [
                'content' => ['present', 'nullable', 'array'],
                'is_wide' => ['required', 'boolean'],
            ] : [
                'items' => ['present', 'array'],
                'deck' => ['sometimes', 'nullable', 'array'],
            ]),
        ]);

        $thing->ydoc = $validated['state'];
        $thing->title = (string) $validated['title'];

        if ($thing instanceof Note) {
            $this->keepBeforeLosing($thing, $validated['content']);
            $thing->content = $validated['content'];
            $thing->is_wide = $validated['is_wide'];
        }

        if ($thing instanceof Board) {
            $content = array_filter([
                'items' => $validated['items'],
                'deck' => array_key_exists('deck', $validated) ? $validated['deck'] : ($thing->content['deck'] ?? null),
            ], fn ($value) => $value !== null);

            // The same again, in jsonb's order or the editor's, is no change
            if (! Json::same($thing->content, $content)) {
                $thing->content = $content;
            }
        }

        if ($thing->isDirty(['title', 'content', 'is_wide']) && $validated['updated_by'] !== null) {
            $thing->updated_by = $validated['updated_by'];
        }

        $thing->save();

        return response()->noContent();
    }

    /**
     * A note about to lose every one of some kind of thing -- all its videos,
     * all its tables -- is kept as a version first. Someone may mean it; an
     * editor that didn't know that kind of block deletes it the same way, and
     * this is where it can be had back from (#61).
     *
     * @param  array<string, mixed>|null  $content
     */
    private function keepBeforeLosing(Note $note, ?array $content): void
    {
        $gone = array_keys(array_diff_key(NoteBlocks::kinds($note->content), NoteBlocks::kinds($content)));

        if ($gone === []) {
            return;
        }

        $note->snapshot();
        Log::warning('A shared note lost every block of a kind; the note as it was is kept as a version.', [
            'note' => $note->ref_id,
            'kinds' => $gone,
        ]);
    }
}
