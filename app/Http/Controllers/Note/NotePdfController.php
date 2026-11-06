<?php

namespace App\Http\Controllers\Note;

use App\Http\Controllers\Controller;
use App\Models\Note\Note;
use App\Support\Chrome\Chrome;
use App\Support\Note\NotePdf;
use Illuminate\Http\Client\ConnectionException;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Http\Response;
use Illuminate\Support\Facades\Gate;
use Illuminate\Support\Str;
use Illuminate\Validation\Rule;
use RuntimeException;
use Symfony\Component\HttpFoundation\HeaderUtils;

class NotePdfController extends Controller
{
    /**
     * Print the note to PDF, in the style asked for, and send it back as a
     * download. Saving it to the Drive is the same PDF, uploaded by the page
     * like any other file.
     */
    public function show(Request $request, Note $note): Response|JsonResponse
    {
        Gate::authorize('view', $note);

        $asked = $request->validate([
            'style' => ['nullable', Rule::in(NotePdf::STYLES)],
            'paper' => ['nullable', Rule::in(array_keys(NotePdf::PAPERS))],
            'landscape' => ['nullable', 'boolean'],
            'margin' => ['nullable', Rule::in(array_keys(NotePdf::MARGINS))],
            // The note's own header and footer, and its page numbers off
            'header' => ['nullable', 'string', 'max:200'],
            'footer' => ['nullable', 'string', 'max:200'],
            'numbers' => ['nullable', 'boolean'],
        ]);
        $style = $asked['style'] ?? 'simple';
        $page = NotePdf::page($asked['paper'] ?? 'a4', (bool) ($asked['landscape'] ?? false), $asked['margin'] ?? 'normal');

        try {
            $bytes = NotePdf::bytes($note, $style, Chrome::sessionCookie($request), $warning, $page, array_filter([
                'header' => trim((string) ($asked['header'] ?? '')),
                'footer' => trim((string) ($asked['footer'] ?? '')),
                'numbers' => array_key_exists('numbers', $asked) && $asked['numbers'] !== null && ! $asked['numbers'] ? 0 : null,
            ], fn ($value) => $value !== '' && $value !== null));
        } catch (ConnectionException|RuntimeException $e) {
            report($e);

            return response()->json([
                'message' => __('Couldn’t print this note to PDF. Try again in a moment.'),
            ], 502);
        }

        // A title like "Q3/Q4 plan" is fine as a title and not as a filename
        $name = str_replace(['/', '\\'], '-', trim($note->title) ?: 'Untitled').'.pdf';

        return response($bytes, 200, array_filter([
            'Content-Type' => 'application/pdf',
            'Content-Disposition' => HeaderUtils::makeDisposition(
                HeaderUtils::DISPOSITION_ATTACHMENT,
                $name,
                // Headers are ASCII; a Thai title still arrives through filename*
                (Str::slug($note->title) ?: 'note').'.pdf',
            ),
            'Cache-Control' => 'private, no-store',
            'X-Pdf-Warning' => $warning,
        ]));
    }
}
