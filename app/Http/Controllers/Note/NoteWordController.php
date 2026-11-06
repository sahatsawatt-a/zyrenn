<?php

namespace App\Http\Controllers\Note;

use App\Http\Controllers\Controller;
use App\Models\Note\Note;
use App\Support\Chrome\Chrome;
use App\Support\Note\NoteDocx;
use App\Support\Note\NoteExport;
use Illuminate\Http\Request;
use Illuminate\Http\Response;
use Illuminate\Support\Facades\Gate;
use Illuminate\Support\Str;
use Symfony\Component\HttpFoundation\HeaderUtils;

class NoteWordController extends Controller
{
    /**
     * The note as a Word document (NoteDocx), made from the same portable
     * note as its Markdown file, its pictures inside it.
     */
    public function show(Request $request, Note $note): Response
    {
        Gate::authorize('view', $note);

        // Its diagrams are pictured by a browser that opens the note
        set_time_limit(300);

        $made = NoteExport::portable($note, $request->user(), Chrome::sessionCookie($request));
        $name = NoteExport::fileName($note->title);

        return response(NoteDocx::make($note->title, $made['doc'], $made['files']), 200, [
            'Content-Type' => 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
            'Content-Disposition' => HeaderUtils::makeDisposition(
                HeaderUtils::DISPOSITION_ATTACHMENT,
                $name.'.docx',
                // Headers are ASCII; a Thai name still arrives through filename*
                (Str::slug($name) ?: 'note').'.docx',
            ),
            'Cache-Control' => 'private, no-store',
            ...array_filter(['X-Export-Warning' => NoteExport::warning($made['unpictured'])]),
        ]);
    }
}
