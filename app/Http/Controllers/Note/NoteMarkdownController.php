<?php

namespace App\Http\Controllers\Note;

use App\Http\Controllers\Controller;
use App\Models\Note\Note;
use App\Support\Chrome\Chrome;
use App\Support\Note\NoteExport;
use App\Support\TextFile;
use Illuminate\Http\Request;
use Illuminate\Http\Response;
use Illuminate\Support\Facades\Gate;
use Symfony\Component\HttpFoundation\BinaryFileResponse;

class NoteMarkdownController extends Controller
{
    /**
     * The note as a Markdown file, made as a folder's are (NoteExport): the
     * file alone, or a zip of it and its pictures when it has any to pack.
     */
    public function show(Request $request, Note $note): Response|BinaryFileResponse
    {
        Gate::authorize('view', $note);

        // Its diagrams are pictured by a browser that opens the note
        set_time_limit(300);

        $made = NoteExport::one($note, $request->user(), Chrome::sessionCookie($request));
        $name = NoteExport::fileName($note->title);
        $warning = array_filter(['X-Export-Warning' => NoteExport::warning($made['unpictured'])]);

        if (isset($made['markdown'])) {
            return TextFile::download($made['markdown'], $name, 'md', 'text/markdown')->withHeaders($warning);
        }

        return response()->download($made['path'], $name.'.zip', [
            'Content-Type' => 'application/zip',
            'Cache-Control' => 'private, no-store',
            ...$warning,
        ])->deleteFileAfterSend();
    }
}
