<?php

namespace App\Http\Controllers\Note;

use App\Http\Controllers\Controller;
use App\Models\Note\Note;
use Illuminate\Http\RedirectResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Gate;
use Illuminate\Support\Str;

class NoteCopyController extends Controller
{
    /**
     * A copy of the note, beside it in its folder, as it was last saved --
     * the page saves what is being typed first -- and opened. It is a note
     * of its own: not shared, its live copy made afresh from what it says,
     * by whoever made it. Only someone who may change the note copies it.
     */
    public function store(Request $request, Note $note): RedirectResponse
    {
        Gate::authorize('update', $note);

        $copy = (new Note)->ownedBy($note->owner(), $request->user());
        $copy->title = Str::limit(trim($note->title) === '' ? 'Untitled (copy)' : $note->title.' (copy)', 255, '');
        $copy->content = $note->content;
        $copy->is_wide = $note->is_wide;
        $copy->folder_id = $note->folder_id;
        $copy->save();

        return to_route('notes.show', $copy);
    }
}
