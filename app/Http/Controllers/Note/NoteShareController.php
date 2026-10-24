<?php

namespace App\Http\Controllers\Note;

use App\Http\Controllers\Controller;
use App\Http\Controllers\Drive\DriveFileController;
use App\Models\Drive\DriveFile;
use App\Models\Note\Note;
use Illuminate\Http\JsonResponse;
use Illuminate\Support\Facades\Gate;
use Illuminate\Support\Str;
use Inertia\Inertia;
use Symfony\Component\HttpFoundation\BinaryFileResponse;
use Symfony\Component\HttpFoundation\Response;

/**
 * A note shared with anyone who has its link: read without signing in, its
 * quizzes, reveals and graphs worked by each reader, nothing of theirs
 * kept on the server. Switched on and off by whoever may change it; off,
 * the link stops working, and on again it is a new one.
 */
class NoteShareController extends Controller
{
    /** Its link: made the first time, the same while it stays shared. */
    public function store(Note $note): JsonResponse
    {
        Gate::authorize('update', $note);

        if ($note->share_token === null) {
            $note->forceFill(['share_token' => Str::random(40), 'shared_at' => now()])->saveQuietly();
        }

        return response()->json(['url' => $note->shareUrl()]);
    }

    /** No longer shared: its link stops working. */
    public function destroy(Note $note): JsonResponse
    {
        Gate::authorize('update', $note);

        $note->forceFill(['share_token' => null, 'shared_at' => null])->saveQuietly();

        return response()->json(['url' => null]);
    }

    /** The note, to read, for anyone with its link. */
    public function show(string $token): Response
    {
        $note = self::shared($token);

        $page = Inertia::render('notes/Public', [
            'note' => [
                'title' => $note->title,
                'content' => $note->sharedContent(),
                'is_wide' => $note->is_wide,
                'updated_at' => $note->updated_at,
            ],
            'token' => $token,
        ])->toResponse(request());

        // Not for search engines: a link someone was given, not a page to find
        $page->headers->set('X-Robots-Tag', 'noindex, nofollow');

        return $page;
    }

    /** A Drive file the shared note shows -- and only one it shows. */
    public function file(DriveFileController $files, string $token, DriveFile $file): BinaryFileResponse
    {
        $note = self::shared($token);

        // The note's own space's file, and in the note: nothing else of theirs
        abort_unless($note->shows($file->ref_id) && $file->user_id === $note->user_id && $file->project_id === $note->project_id, 404);

        $sent = $files->sendShared(request(), $file);
        $sent->headers->set('X-Robots-Tag', 'noindex, nofollow');

        return $sent;
    }

    private static function shared(string $token): Note
    {
        abort_if(strlen($token) < 32, 404);

        return Note::query()->where('share_token', $token)->firstOrFail();
    }
}
