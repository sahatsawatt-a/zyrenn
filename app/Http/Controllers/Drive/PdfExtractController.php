<?php

namespace App\Http\Controllers\Drive;

use App\Http\Controllers\Controller;
use App\Models\Drive\DriveFile;
use App\Models\Drive\PdfExtract;
use App\Support\Drive\PdfExtracting;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Gate;
use Symfony\Component\HttpFoundation\BinaryFileResponse;

/**
 * A digital PDF's text and pictures, in the Drive (#77): what was taken from
 * it, asking for it again, one of its pictures, and its pictures put into the
 * Drive as files of their own.
 */
class PdfExtractController extends Controller
{
    public function show(DriveFile $file): JsonResponse
    {
        Gate::authorize('view', $file);

        return response()->json([
            'pdf' => $file->pdfExtract?->card(),
            // This machine can take a PDF apart
            'on' => PdfExtracting::wanted($file),
        ]);
    }

    public function store(Request $request, DriveFile $file): JsonResponse
    {
        Gate::authorize('update', $file);

        abort_unless(PdfExtracting::wanted($file), 422, strtolower((string) $file->ext) === 'pdf'
            ? 'Reading PDFs isn’t set up on this machine.'
            : 'Only a PDF has text and pictures to take out.');

        if ($file->pdfExtract?->going()) {
            return response()->json(['pdf' => $file->pdfExtract->card()], 409);
        }

        return response()->json(['pdf' => PdfExtracting::start($file, $request->user())->card()], 202);
    }

    public function picture(DriveFile $file, int $n): BinaryFileResponse
    {
        Gate::authorize('view', $file);

        $extract = $file->pdfExtract;
        $path = $extract === null ? null : PdfExtracting::picture($file, $extract, $n);

        abort_if($path === null, 404);

        return response()->file($path, [
            'Content-Type' => $extract->pictures[$n]['ext'] === 'png' ? 'image/png' : 'image/jpeg',
            'Cache-Control' => 'private, max-age=3600',
        ]);
    }

    /** Its pictures put into the Drive, in a folder beside it. */
    public function keepPictures(Request $request, DriveFile $file): JsonResponse
    {
        Gate::authorize('update', $file);

        $extract = $file->pdfExtract;

        abort_unless($extract?->state === PdfExtract::DONE && ! empty($extract->pictures), 422, 'This PDF has no pictures to keep.');

        $folder = PdfExtracting::keepPictures($file, $extract, $request->user());

        return response()->json([
            'folder' => ['ref_id' => $folder->ref_id, 'name' => $folder->name],
            'count' => count($extract->pictures ?? []),
        ], 201);
    }
}
