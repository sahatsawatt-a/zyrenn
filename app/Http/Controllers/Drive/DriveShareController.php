<?php

namespace App\Http\Controllers\Drive;

use App\Http\Controllers\Controller;
use App\Models\Drive\DriveFile;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Gate;
use Illuminate\Support\Str;
use Symfony\Component\HttpFoundation\BinaryFileResponse;

/**
 * A Drive file shared with anyone who has its link: for a day, a week, a
 * month, or with no end. Its link stays the same while it is shared (only
 * how long it lasts changes); stopped, it stops working, and shared again it
 * is a new one. Past its end, the link answers that it has ended.
 */
class DriveShareController extends Controller
{
    /** How long a link may last, by name: days, or none for no end. */
    public const LASTS = ['1d' => 1, '7d' => 7, '30d' => 30, 'always' => null];

    /** Shared, or how long for changed. */
    public function store(Request $request, DriveFile $file): JsonResponse
    {
        Gate::authorize('update', $file);

        $for = $request->validate(['for' => ['required', 'in:'.implode(',', array_keys(self::LASTS))]])['for'];
        $days = self::LASTS[$for];

        $file->forceFill([
            'share_token' => $file->share_token ?? Str::random(48),
            'share_until' => $days === null ? null : now()->addDays($days),
        ])->saveQuietly();

        return response()->json(['shared' => $file->shared()]);
    }

    /** No longer shared: its link stops working. */
    public function destroy(DriveFile $file): JsonResponse
    {
        Gate::authorize('update', $file);

        $file->forceFill(['share_token' => null, 'share_until' => null])->saveQuietly();

        return response()->json(['shared' => null]);
    }

    /** The file, for anyone with its link, while it lasts. */
    public function show(Request $request, DriveFileController $files, string $token): BinaryFileResponse
    {
        abort_if(strlen($token) < 32, 404);

        $file = DriveFile::query()->where('share_token', $token)->firstOrFail();

        // Ended: said so, rather than not found
        abort_if($file->share_until?->isPast(), 410, 'This link has ended.');

        $sent = $files->sendShared($request, $file);
        // A link posted somewhere public isn't for search engines to keep
        $sent->headers->set('X-Robots-Tag', 'noindex, nofollow');

        return $sent;
    }
}
