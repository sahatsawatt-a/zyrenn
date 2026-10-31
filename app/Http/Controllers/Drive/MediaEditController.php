<?php

namespace App\Http\Controllers\Drive;

use App\Http\Controllers\Concerns\ActsForOwner;
use App\Http\Controllers\Controller;
use App\Jobs\MakeVideoPoster;
use App\Models\Drive\DriveFile;
use App\Support\Drive\MediaEdit;
use App\Support\Drive\MediaRenders;
use App\Support\Media\Media;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Http\Response as HttpResponse;
use Illuminate\Support\Facades\Gate;
use Illuminate\Validation\Rule;
use RuntimeException;

/**
 * The media editor's side of the app: where an edit of a video or a sound
 * starts (the original and the edit it was made by), what each is, pictures
 * of a video's frames and a sound's wave for the timeline, and the edit made
 * -- as a copy, or in the place of the one opened -- followed until it is
 * (App\Support\Drive\MediaRenders). Photos are the photo editor's.
 */
class MediaEditController extends Controller
{
    use ActsForOwner;

    private const KINDS = ['video', 'audio'];

    /**
     * Where to start editing a video or a sound: it, and -- when it is an
     * edit of others this person may see -- the edit and every one in it.
     */
    public function original(DriveFile $file): JsonResponse
    {
        Gate::authorize('view', $file);
        abort_unless(in_array($file->kind, self::KINDS, true), 422, 'That is not a video or a sound.');

        $edit = $file->source_id !== null && is_array($file->edit) && isset($file->edit['pieces']) ? $file->edit : null;
        $refs = $edit === null ? [$file->ref_id] : array_values(array_unique(array_filter([...array_column($edit['pieces'], 'source'), $edit['sound']['music'] ?? null])));
        $media = DriveFile::query()->whereIn('ref_id', $refs)->get()
            ->filter(fn (DriveFile $one) => Gate::allows('view', $one));

        // An edit of something now gone, or not this person's to see, starts afresh
        if ($edit !== null && $media->count() < count($refs)) {
            $edit = null;
            $media = collect([$file]);
        }

        try {
            return response()->json([
                'file' => $file->card(),
                'edit' => $edit,
                'media' => $media->mapWithKeys(fn (DriveFile $one) => [$one->ref_id => self::described($one)])->all(),
            ]);
        } catch (RuntimeException $problem) {
            return response()->json(['message' => $problem->getMessage()], 502);
        }
    }

    /** What a video or a sound is, to add it to an edit. */
    public function info(DriveFile $file): JsonResponse
    {
        Gate::authorize('view', $file);
        abort_unless(in_array($file->kind, self::KINDS, true), 422, 'That is not a video or a sound.');

        try {
            return response()->json(self::described($file));
        } catch (RuntimeException $problem) {
            return response()->json(['message' => $problem->getMessage()], 502);
        }
    }

    /** Pictures of a video at given times: the timeline's strip. */
    public function frames(Request $request, DriveFile $file): JsonResponse
    {
        Gate::authorize('view', $file);
        $validated = $request->validate([
            'times' => ['required', 'array', 'min:1', 'max:24'],
            'times.*' => ['numeric', 'min:0'],
            'width' => ['nullable', 'integer', 'between:64,640'],
        ]);

        try {
            return response()->json(['frames' => Media::frames($file, array_values(array_map('floatval', $validated['times'])), (int) ($validated['width'] ?? 160))]);
        } catch (RuntimeException $problem) {
            return response()->json(['message' => $problem->getMessage()], 502);
        }
    }

    /**
     * A video's small picture, for a list of them: made once, by a queued job
     * (MakeVideoPoster), so a list of many videos never loads each one to
     * show it. Until it is made, a plain frame stands in -- this request never
     * waits on the media service, which fetches the video back through the app.
     */
    public function poster(DriveFile $file): HttpResponse
    {
        Gate::authorize('view', $file);
        abort_unless($file->kind === 'video', 404);
        $jpeg = Media::poster($file);

        if ($jpeg === null) {
            MakeVideoPoster::dispatch($file->id);

            return response(
                '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 9"><rect width="16" height="9" fill="#18181b"/></svg>',
                200,
                ['Content-Type' => 'image/svg+xml', 'Cache-Control' => 'no-store'],
            );
        }

        return response($jpeg, 200, ['Content-Type' => 'image/jpeg', 'Cache-Control' => 'private, max-age=86400']);
    }

    /** A picture of a sound between two times: a sound's piece on the timeline. */
    public function wave(Request $request, DriveFile $file): JsonResponse
    {
        Gate::authorize('view', $file);
        $validated = $request->validate([
            'from' => ['nullable', 'numeric', 'min:0'],
            'to' => ['nullable', 'numeric', 'gt:from'],
            'width' => ['nullable', 'integer', 'between:64,1600'],
            'height' => ['nullable', 'integer', 'between:16,400'],
        ]);

        try {
            return response()->json(['wave' => Media::wave($file, (float) ($validated['from'] ?? 0), isset($validated['to']) ? (float) $validated['to'] : null, (int) ($validated['width'] ?? 400), (int) ($validated['height'] ?? 56))]);
        } catch (RuntimeException $problem) {
            return response()->json(['message' => $problem->getMessage()], 502);
        }
    }

    /** Starts making an edit: answers the render to follow. */
    public function store(Request $request): JsonResponse
    {
        $owner = $this->owner($request, 'contribute');
        $validated = $request->validate([
            'file' => ['required', 'string', 'max:16'],
            'as' => ['required', Rule::in(MediaRenders::AS)],
            'name' => ['nullable', 'string', 'max:200'],
            ...MediaEdit::rules(),
        ]);
        $opened = DriveFile::query()->where('ref_id', $validated['file'])->firstOrFail();
        Gate::authorize('view', $opened);

        $id = MediaRenders::start($opened, $validated['edit'], $validated['as'], $request->user(), $owner, $validated['name'] ?? null);

        return response()->json(['render' => $id, 'url' => route('drive.media-edits.show', $id)], 202);
    }

    /** How a render is going, for whoever started it. */
    public function show(Request $request, string $render): JsonResponse
    {
        $found = preg_match('/^[0-9a-f-]{36}$/', $render) ? MediaRenders::of($render, $request->user()) : null;
        abort_if($found === null, 404, 'That edit is not being made.');

        return response()->json($found);
    }

    /**
     * A video or a sound as the editor takes it: its file, where it plays, and what it is.
     *
     * @return array<string, mixed>
     */
    private static function described(DriveFile $one): array
    {
        return [...$one->card(), 'info' => Media::probe($one)];
    }
}
