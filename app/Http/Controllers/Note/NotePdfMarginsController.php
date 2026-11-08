<?php

namespace App\Http\Controllers\Note;

use App\Http\Controllers\Controller;
use App\Models\Note\Note;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Gate;

/**
 * A note's own header and footer on its PDF, and whether its pages are
 * numbered, kept on the note by whoever may change it, for everyone who
 * prints it. Kept without counting as an edit of its words: the page saving
 * them as it goes would otherwise look like someone else's change.
 */
class NotePdfMarginsController extends Controller
{
    public function __invoke(Request $request, Note $note): JsonResponse
    {
        Gate::authorize('update', $note);

        $validated = $request->validate([
            'header' => ['present', 'nullable', 'string', 'max:200'],
            'footer' => ['present', 'nullable', 'string', 'max:200'],
            'numbers' => ['required', 'boolean'],
        ]);

        $margins = [
            'header' => trim((string) $validated['header']),
            'footer' => trim((string) $validated['footer']),
            'numbers' => (bool) $validated['numbers'],
        ];

        // As usual, nothing is kept
        $note->pdf_margins = $margins === ['header' => '', 'footer' => '', 'numbers' => true] ? null : $margins;
        $note->timestamps = false;
        $note->saveQuietly();

        return response()->json(['pdf_margins' => $note->pdf_margins]);
    }
}
