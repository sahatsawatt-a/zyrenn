<?php

namespace App\Http\Controllers\Drive;

use App\Http\Controllers\Controller;
use App\Jobs\MeasureTranscriptRuns;
use App\Models\Drive\DriveFile;
use App\Models\Drive\Transcript;
use App\Models\Drive\TranscriptRun;
use App\Support\Drive\Transcribing;
use App\Support\TextFile;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Http\Response;
use Illuminate\Support\Facades\Gate;

/**
 * A Drive recording's transcript (#76): asked for, looked at while it works
 * and once done, put right by hand into its ground truth, each run of
 * speech-to-text measured against that, and kept as a note.
 */
class TranscriptController extends Controller
{
    /**
     * The transcript, as far as it has got -- null when none was asked for --
     * and each run that made it out, with how far each is from the truth.
     */
    public function show(DriveFile $file): JsonResponse
    {
        Gate::authorize('view', $file);

        // Kept from someone who can only look until it is checked to the end
        $held = Transcribing::heldFrom($file, request()->user());

        return response()->json([
            'transcript' => $file->transcript?->card($held),
            'runs' => $held ? [] : $file->transcriptRuns()->get()->map->card(),
        ]);
    }

    /** One run: what it heard, and how that differs from the truth. */
    public function run(DriveFile $file, TranscriptRun $run): JsonResponse
    {
        Gate::authorize('view', $file);
        abort_unless($run->drive_file_id === $file->id, 404);
        abort_if(Transcribing::heldFrom($file, request()->user()), 403, 'Its words are being checked.');

        return response()->json([
            'run' => $run->card(),
            'text' => $run->text,
            'diff' => $run->diff === null ? null : json_decode($run->diff, true),
        ]);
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

    /** How long the words put right by hand may be, all of them. */
    public const MOST_TEXT = 1_000_000;

    /**
     * The words put right by hand, kept as the recording's ground truth: the
     * whole of it as the editor has it, a line a piece, each after where it
     * starts (pieces left empty go), and whether they went over all of it.
     * Every run is measured against it again.
     */
    public function update(Request $request, DriveFile $file): JsonResponse
    {
        Gate::authorize('update', $file);

        $request->validate([
            'text' => ['present', 'nullable', 'string', 'max:'.self::MOST_TEXT],
            'checked' => ['sometimes', 'boolean'],
        ]);

        $transcript = $file->transcript;

        abort_unless($transcript?->state === Transcript::DONE, 422, 'Only a finished transcript can be put right.');

        $checked = $request->has('checked') ? $request->boolean('checked') : $transcript->truth_checked_at !== null;

        $transcript->forceFill([
            'truth' => Transcribing::tidy((string) $request->input('text')),
            'truth_at' => now(),
            'truth_by' => $request->user()->id,
            'truth_checked_at' => $checked ? ($transcript->truth_checked_at ?? now()) : null,
        ])->save();

        MeasureTranscriptRuns::dispatch($file->id);

        return response()->json(['transcript' => $transcript->card()]);
    }

    /**
     * The finished transcript as a .txt file, for anyone who may read it:
     * a line a piece after where it starts, or (times false) the words
     * alone in paragraphs.
     */
    public function text(Request $request, DriveFile $file): Response
    {
        Gate::authorize('view', $file);

        $request->validate(['times' => ['sometimes', 'boolean']]);

        $transcript = $file->transcript;

        abort_unless($transcript !== null && $transcript->state === Transcript::DONE && filled($transcript->text), 422, 'There are no words to keep yet.');
        abort_if(Transcribing::heldFrom($file, $request->user()), 403, 'Its words are being checked.');

        $times = $request->boolean('times', true);
        $said = Transcribing::paragraphs($transcript, $times ? fn (string $at, string $words) => "[{$at}] {$words}" : null);

        return TextFile::download(implode($times ? "\n" : "\n\n", $said)."\n", pathinfo($file->name, PATHINFO_FILENAME));
    }

    /**
     * The finished transcript as a note, in the same space as the recording:
     * each piece after where it starts, or (times false) the words alone.
     */
    public function note(Request $request, DriveFile $file): JsonResponse
    {
        Gate::authorize('update', $file);

        $request->validate(['times' => ['sometimes', 'boolean']]);

        $transcript = $file->transcript;

        abort_unless($transcript !== null && $transcript->state === Transcript::DONE && filled($transcript->text), 422, 'There are no words to keep yet.');

        $note = Transcribing::note($file, $transcript, $request->user(), $request->boolean('times', true));

        return response()->json(['url' => route('notes.show', $note, absolute: false), 'title' => $note->title], 201);
    }
}
