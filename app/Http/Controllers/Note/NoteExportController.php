<?php

namespace App\Http\Controllers\Note;

use App\Http\Controllers\Concerns\ActsForOwner;
use App\Http\Controllers\Controller;
use App\Models\Note\NoteFolder;
use App\Support\Chrome\Chrome;
use App\Support\Folders;
use App\Support\Note\NoteExport;
use App\Support\Note\NoteOrder;
use Illuminate\Http\Request;
use Symfony\Component\HttpFoundation\BinaryFileResponse;

class NoteExportController extends Controller
{
    use ActsForOwner;

    /**
     * A folder of notes -- everything in it, its folders too -- or all of
     * them, as a zip of Markdown files with their pictures (NoteExport).
     */
    public function show(Request $request): BinaryFileResponse
    {
        $owner = $this->owner($request);

        $validated = $request->validate([
            'folder' => ['nullable', 'string', Folders::rule(NoteFolder::class, $owner)],
        ]);

        // Diagrams are pictured by a browser that opens each note; a big
        // folder is a while, not a page that gives up
        set_time_limit(600);

        ['name' => $name, 'pathOf' => $pathOf]
            = Folders::exported(NoteFolder::class, $owner, $validated['folder'] ?? null, 'Notes', NoteExport::fileName(...));

        $notes = [];
        // A folder kept in order (#117) is numbered in it: 01-Start.md, 02-...
        $count = [];
        $ordered = [];

        // Those with a place first, in it; the rest by title, as ever
        foreach ($owner->notes()->orderByRaw('position is null')->orderBy('position')->orderBy('title')->orderBy('id')->get() as $note) {
            $folder = $pathOf($note->folder_id);

            if ($folder === null) {
                continue;
            }

            $in = (int) $note->folder_id;
            $ordered[$in] ??= NoteOrder::isOrdered($owner, $note->folder_id);
            $count[$in] = ($count[$in] ?? 0) + 1;
            $notes[] = ['note' => $note, 'folder' => $folder, 'number' => $ordered[$in] ? $count[$in] : null];
        }

        // As wide as the biggest number in its folder, at least two: 01 ... 12
        foreach ($notes as $at => $one) {
            if ($one['number'] !== null) {
                $notes[$at]['number'] = str_pad((string) $one['number'], max(2, strlen((string) $count[(int) $one['note']->folder_id])), '0', STR_PAD_LEFT);
            }
        }

        $zip = NoteExport::zip($notes, $request->user(), Chrome::sessionCookie($request));

        return response()->download($zip['path'], $name.'.zip', array_filter([
            'Content-Type' => 'application/zip',
            'Cache-Control' => 'private, no-store',
            'X-Export-Warning' => match ($zip['unpictured']) {
                0 => null,
                1 => 'One diagram could not be pictured and is left as its code.',
                default => "{$zip['unpictured']} diagrams could not be pictured and are left as their code.",
            },
        ]))->deleteFileAfterSend();
    }
}
