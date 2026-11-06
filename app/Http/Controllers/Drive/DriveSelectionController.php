<?php

namespace App\Http\Controllers\Drive;

use App\Http\Controllers\Concerns\ActsForOwner;
use App\Http\Controllers\Controller;
use App\Models\Drive\DriveFolder;
use App\Models\Owner;
use App\Models\Project;
use App\Support\Drive\Selection;
use App\Support\Folders;
use Illuminate\Http\Exceptions\HttpResponseException;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Gate;
use Illuminate\Support\Str;

/**
 * Several files and folders of a Drive at once (#138): moved, to the trash,
 * back from it, gone for good, undone, or zipped. Each one is checked on its
 * own (Selection); what can't be done is left out and said. Someone who may
 * only look gets 403 for anything that changes.
 */
class DriveSelectionController extends Controller
{
    use ActsForOwner;

    /** How long the link to a chosen zip works, in minutes. */
    private const ZIP_MINUTES = 10;

    private const LOOK_ONLY = 'You can only look in this Drive: nothing was changed.';

    public function move(Request $request): JsonResponse
    {
        $owner = $this->changing($request);
        $validated = $request->validate([
            ...Selection::rules(),
            'to' => ['present', 'nullable', 'string', Folders::rule(DriveFolder::class, $owner)],
        ]);
        $to = $validated['to'] === null ? null : $owner->driveFolders()->where('ref_id', $validated['to'])->firstOrFail();

        return $this->done(Selection::of($owner, $request->user(), $validated, 'update'), fn (Selection $chosen) => $chosen->moveTo($to));
    }

    public function trash(Request $request): JsonResponse
    {
        $owner = $this->changing($request);

        return $this->done(Selection::of($owner, $request->user(), $request->validate(Selection::rules()), 'delete'), fn (Selection $chosen) => $chosen->trash());
    }

    public function restore(Request $request): JsonResponse
    {
        $owner = $this->changing($request);

        return $this->done(Selection::of($owner, $request->user(), $request->validate(Selection::rules()), 'delete', trashed: true), fn (Selection $chosen) => $chosen->restore());
    }

    public function forever(Request $request): JsonResponse
    {
        $owner = $this->changing($request);

        return $this->done(Selection::of($owner, $request->user(), $request->validate(Selection::rules()), 'delete', trashed: true), fn (Selection $chosen) => $chosen->forever());
    }

    public function undo(Request $request): JsonResponse
    {
        $owner = $this->changing($request);
        $validated = $request->validate(['undo' => ['required', 'string', 'max:2000000']]);

        return response()->json(Selection::undo($owner, $request->user(), $validated['undo']));
    }

    /**
     * The link that downloads what is chosen as one zip, kept a few minutes:
     * a download is a page's address, too short to name hundreds of files.
     */
    public function zip(Request $request): JsonResponse
    {
        $owner = $this->owner($request);
        $chosen = Selection::of($owner, $request->user(), $request->validate(Selection::rules()), 'view');

        abort_if($chosen->count() === 0, 422, __('None of those are in this Drive any more.'));

        $pick = Str::random(32);
        Cache::put("drive-pick:{$pick}", [
            'by' => $request->user()->id,
            'owner' => Selection::ownerOf($owner),
            ...$chosen->kept(),
        ], now()->addMinutes(self::ZIP_MINUTES));

        return response()->json([
            // On this page's own address, whichever it came in by
            'url' => $owner instanceof Project
                ? route('projects.drive.zip', ['project' => $owner, 'pick' => $pick], false)
                : route('drive.zip', ['pick' => $pick], false),
            'count' => $chosen->count(),
        ]);
    }

    /**
     * The Drive the request changes, when this person may change it: someone
     * who may only look is told so before anything is looked up.
     */
    private function changing(Request $request): Owner
    {
        $owner = $this->owner($request);

        if ($owner instanceof Project && ! Gate::allows('contribute', $owner)) {
            throw new HttpResponseException(response()->json(['message' => self::LOOK_ONLY], 403));
        }

        return $owner;
    }

    /**
     * @param  callable(Selection): array<string, mixed>  $act
     */
    private function done(Selection $chosen, callable $act): JsonResponse
    {
        if ($chosen->refused()) {
            return response()->json(['message' => self::LOOK_ONLY], 403);
        }

        return response()->json($act($chosen));
    }
}
