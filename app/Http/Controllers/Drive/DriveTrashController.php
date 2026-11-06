<?php

namespace App\Http\Controllers\Drive;

use App\Http\Controllers\Concerns\ActsForOwner;
use App\Http\Controllers\Controller;
use App\Models\Drive\DriveFile;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Gate;

/**
 * What was deleted from a Drive, waiting DriveFile::TRASH_DAYS days before its
 * bytes go: looked through, put back, or gone at once when asked.
 */
class DriveTrashController extends Controller
{
    use ActsForOwner;

    public function index(Request $request): JsonResponse
    {
        $files = $this->owner($request)->driveFiles()
            ->onlyTrashed()
            ->latest('deleted_at')
            ->limit(500)
            ->get();

        return response()->json([
            'days' => DriveFile::TRASH_DAYS,
            'bytes' => (int) $files->sum('size'),
            'files' => $files->map(fn (DriveFile $file) => [
                'ref_id' => $file->ref_id,
                'name' => $file->name,
                'kind' => $file->kind,
                'size' => $file->size,
                'deleted_at' => $file->deleted_at?->toIso8601String(),
                'days_left' => $file->trashDaysLeft(),
            ])->values(),
        ]);
    }

    public function restore(DriveFile $file): JsonResponse
    {
        Gate::authorize('delete', $file);

        $file->restore();

        return response()->json(['file' => $file->card()]);
    }

    public function forever(DriveFile $file): JsonResponse
    {
        Gate::authorize('delete', $file);

        $file->forceDelete();

        return response()->json(['deleted' => true]);
    }

    public function empty(Request $request): JsonResponse
    {
        $owner = $this->owner($request, 'contribute');
        $count = 0;

        // One by one, so each one's bytes go with it
        $owner->driveFiles()->onlyTrashed()->each(function (DriveFile $file) use (&$count) {
            $file->forceDelete();
            $count++;
        });

        return response()->json(['deleted' => $count]);
    }
}
