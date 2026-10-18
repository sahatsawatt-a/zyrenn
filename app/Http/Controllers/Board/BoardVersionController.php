<?php

namespace App\Http\Controllers\Board;

use App\Http\Controllers\Controller;
use App\Models\Board\Board;
use App\Models\Board\BoardVersion;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Gate;

/**
 * A board's history, as a note's (#66): the versions taken as it is edited,
 * those pinned to keep, and those kept before a save took a lot away -- each
 * restored in a click, what it is now kept first.
 */
class BoardVersionController extends Controller
{
    /** Its versions, newest first. */
    public function index(Board $board): JsonResponse
    {
        Gate::authorize('view', $board);

        return response()->json([
            'versions' => $board->versions->map(fn (BoardVersion $version) => $version->shown())->values(),
        ]);
    }

    /** The board as it is now, pinned to keep. */
    public function store(Request $request, Board $board): JsonResponse
    {
        Gate::authorize('update', $board);

        $validated = $request->validate(['label' => ['nullable', 'string', 'max:100']]);

        return response()->json($board->snapshot(true, $validated['label'] ?? null)->shown(), 201);
    }

    /** Pin or unpin a version, or rename its label. */
    public function update(Request $request, Board $board, BoardVersion $version): JsonResponse
    {
        Gate::authorize('update', $board);

        $validated = $request->validate([
            'pinned' => ['sometimes', 'boolean'],
            'label' => ['sometimes', 'nullable', 'string', 'max:100'],
        ]);

        if (array_key_exists('pinned', $validated)) {
            $version->pinned_at = $validated['pinned'] ? ($version->pinned_at ?? now()) : null;
        }

        if (array_key_exists('label', $validated)) {
            $version->label = $validated['label'];
        }

        // A label belongs to a pin
        if (! $version->pinned_at) {
            $version->label = null;
        }

        $version->save();

        return response()->json($version->shown());
    }

    public function destroy(Board $board, BoardVersion $version): JsonResponse
    {
        Gate::authorize('update', $board);

        $version->delete();

        return response()->json(null, 204);
    }

    /** The board put back as it was in a version; what it is now is kept first. */
    public function restore(Board $board, BoardVersion $version): JsonResponse
    {
        Gate::authorize('update', $board);

        $board->restoreTo($version);

        return response()->json(['updated_at' => $board->updated_at]);
    }
}
