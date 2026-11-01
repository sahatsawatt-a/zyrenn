<?php

namespace App\Http\Controllers\Concerns;

use App\Models\Board\BoardVersion;
use App\Models\Note\NoteVersion;
use Illuminate\Http\Request;

/**
 * A version in a note's or a board's history, pinned to keep or let go, and
 * labelled while it is pinned.
 */
trait PinsVersions
{
    /** Pin or unpin a version, or rename its label, as the request asks. */
    protected static function pin(Request $request, NoteVersion|BoardVersion $version): void
    {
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
    }
}
