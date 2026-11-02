<?php

namespace App\Http\Controllers\Note;

use App\Http\Controllers\Controller;
use App\Models\Note\Note;
use App\Support\Note\NoteText;
use App\Support\TextFile;
use Illuminate\Http\Request;
use Illuminate\Http\Response;
use Illuminate\Support\Facades\Gate;

class NoteTextController extends Controller
{
    /** The note as a plain text file (NoteText). */
    public function show(Request $request, Note $note): Response
    {
        Gate::authorize('view', $note);

        return TextFile::download(NoteText::of($note, $request->user()), $note->title);
    }
}
