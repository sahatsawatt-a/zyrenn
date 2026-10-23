<?php

namespace App\Http\Controllers\Note;

use App\Http\Controllers\Controller;
use App\Models\Note\Note;
use App\Support\Note\NoteTables;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Gate;

/**
 * A table shown in a note (#82): what a ```table fence names, read for
 * whoever opens the note -- the table found among the note's owner's, as a
 * page link's is, and shown only to someone who may see it.
 */
class TableViewController extends Controller
{
    public function show(Request $request, Note $note): JsonResponse
    {
        Gate::authorize('view', $note);

        $request->validate(['source' => ['present', 'nullable', 'string', 'max:2000']]);

        $view = NoteTables::view($note->owner(), $request->user(), NoteTables::parse((string) $request->input('source')));

        // Why nothing can be shown is an answer like any other: a name half
        // typed is no fault of the page's
        return response()->json(is_string($view)
            ? ['problem' => $view]
            : [...$view, 'url' => route('tables.show', $view['ref_id'], absolute: false)]);
    }
}
