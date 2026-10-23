<?php

namespace App\Http\Controllers\Drive;

use App\Http\Controllers\Controller;
use App\Models\Drive\DriveFile;
use App\Models\Drive\Transcript;
use App\Support\Drive\Transcribing;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Gate;

/**
 * A Drive recording's transcript (#76): asked for, looked at while it works
 * and once done, and kept as a note.
 */
class TranscriptController extends Controller
{
    /**
     * The transcript, as far as it has got -- null when none was asked for.
     */
    public function show(DriveFile $file): JsonResponse
    {
        Gate::authorize('view', $file);

        return response()->json(['transcript' => $file->transcript?->card()]);
    }

    /**
     * Transcribe the recording, or again. One already under way is left to finish.
     */
    public function store(Request $request, DriveFile $file): JsonResponse
    {
        Gate::authorize('update', $file);

        abort_unless(Transcribing::wanted($file), 422, $file->kind === 'audio' || $file->kind === 'video'
            ? 'Transcribing is not set up on this machine.'
            : 'Only a recording -- sound or a video -- can be transcribed.');

        $transcript = $file->transcript;

        if ($transcript?->going()) {
            return response()->json(['transcript' => $transcript->card()], 409);
        }

        return response()->json(['transcript' => Transcribing::start($file, $request->user())->card()], 202);
    }

    /**
     * The finished transcript as a note, in the same space as the recording.
     */
    public function note(Request $request, DriveFile $file): JsonResponse
    {
        Gate::authorize('update', $file);

        $transcript = $file->transcript;

        abort_unless($transcript !== null && $transcript->state === Transcript::DONE && filled($transcript->text), 422, 'There are no words to keep yet.');

        $note = Transcribing::note($file, $transcript, $request->user());

        return response()->json(['url' => route('notes.show', $note, absolute: false), 'title' => $note->title], 201);
    }
}
