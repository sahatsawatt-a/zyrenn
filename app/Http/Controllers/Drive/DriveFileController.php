<?php

namespace App\Http\Controllers\Drive;

use App\Http\Controllers\Concerns\ActsForOwner;
use App\Http\Controllers\Controller;
use App\Models\Drive\DriveFile;
use App\Models\Drive\DriveFolder;
use App\Support\Drive\PublicFiles;
use App\Support\Folders;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\RedirectResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Gate;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Facades\URL;
use Illuminate\Support\Str;
use Inertia\Inertia;
use Symfony\Component\HttpFoundation\BinaryFileResponse;

class DriveFileController extends Controller
{
    use ActsForOwner;

    /**
     * Types the browser may render in place; anything else is downloaded, so
     * an uploaded HTML page can never run on this origin.
     */
    private const INLINE_MIMES = [
        ...DriveFile::IMAGE_MIMES,
        ...DriveFile::VIDEO_MIMES,
        'application/pdf',
        'text/plain',
    ];

    /**
     * Upload files into the Drive.
     */
    public function store(Request $request): JsonResponse|RedirectResponse
    {
        $owner = $this->owner($request, 'contribute');

        $request->validate([
            'files' => ['required', 'array', 'max:50'],
            // As large as wanted on the machine's own network; capped by the public address
            'files.*' => ['required', 'file', ...DriveFile::sizeRule($request)],
            'folder' => ['nullable', 'string', Folders::rule(DriveFolder::class, $owner)],
        ]);

        $folder = $request->filled('folder')
            ? $owner->driveFolders()->where('ref_id', $request->string('folder'))->first()
            : null;

        $files = collect($request->file('files'))
            ->map(fn ($upload) => DriveFile::store($upload, $owner, $folder, $request->user()));

        if ($request->expectsJson()) {
            return response()->json([
                'files' => $files->map(fn (DriveFile $file) => $file->card()),
            ], 201);
        }

        Inertia::flash('toast', ['type' => 'success', 'message' => trans_choice('Uploaded :count file.|Uploaded :count files.', $files->count())]);

        return back();
    }

    /**
     * Send a file to whoever may see it. Served from disk rather than streamed,
     * so a browser can ask for a range of it: a video seeks by fetching the
     * part it jumps to, and Safari won't play one at all without that.
     */
    public function show(Request $request, DriveFile $file): BinaryFileResponse
    {
        Gate::authorize('view', $file);

        return $this->send($request, $file, watched: true);
    }

    /**
     * Send a file to whoever holds a signed link to it: the renderer drawing
     * a board (App\Support\Board\BoardRender), which is signed in as nobody,
     * or a service a workflow sends a picture through (DriveSteps::publicUrl).
     */
    public function signed(Request $request, DriveFile $file): BinaryFileResponse
    {
        return $this->send($request, $file, signed: true);
    }

    /** How long a link to a file works, in minutes. */
    private const LINK_MINUTES = 30;

    /**
     * A link to the file that works without signing in, for half an hour,
     * ending in its name -- for an app on the user's own computer to fetch
     * it: a slicer opening a design to print.
     */
    public function link(DriveFile $file): JsonResponse
    {
        Gate::authorize('view', $file);

        $link = URL::temporarySignedRoute('drive.files.signed', now()->addMinutes(self::LINK_MINUTES), [
            'file' => $file,
            'name' => DriveFile::nameOnly($file->name) ?: 'file',
        ], absolute: false);

        return response()->json(['url' => url($link), 'minutes' => self::LINK_MINUTES]);
    }

    /**
     * Send a file a publicly shared note shows, to whoever reads it
     * (Note\NoteShareController checks that it is one).
     */
    public function sendShared(Request $request, DriveFile $file): BinaryFileResponse
    {
        return $this->send($request, $file, watched: true);
    }

    /**
     * `$watched`: asked for by someone's browser to show, where a video some
     * browsers can't play is sent as its copy that they can (PlayableCopy).
     * Downloaded, asked for ?original=1, or fetched by a signed link -- by a
     * service, an editor, a slicer -- it is the file as it came.
     */
    private function send(Request $request, DriveFile $file, bool $signed = false, bool $watched = false): BinaryFileResponse
    {
        $disk = Storage::disk(DriveFile::DISK);

        $copy = $watched && $file->play_path !== null
            && ! $request->boolean('download') && ! $request->boolean('original')
            && $disk->exists($file->play_path);
        $path = $copy ? $file->play_path : $file->path;

        abort_unless($disk->exists($path), 404);
        // A large one is kept off the public address, when an admin says so
        PublicFiles::guard($request, (int) ($copy ? $disk->size($path) : ($file->size ?: $disk->size($path))), $signed);

        $inline = ! $request->boolean('download') && in_array($file->mime, self::INLINE_MIMES, true);

        // Asked again each time, and answered "as you have it" while it is: a
        // picture put in another's place (the photo editor) is seen at once
        // wherever it is shown
        $response = response()->file($disk->path($path), [
            'Content-Type' => $copy ? 'video/mp4' : ($file->mime ?? 'application/octet-stream'),
            'Cache-Control' => 'private, no-cache',
            'X-Content-Type-Options' => 'nosniff',
            // Opened directly, an SVG is a document: keep any script in it from running.
            // A video opened directly is a document too, which plays only with media-src.
            'Content-Security-Policy' => "default-src 'none'; img-src 'self' data:; media-src 'self'; style-src 'unsafe-inline'; sandbox",
        ]);

        $response->setEtag(md5($path));

        // A header can't carry a slash in a file name, and needs a plain-ASCII fallback
        $name = str_replace(['/', '\\'], '-', $file->name);

        $response->setContentDisposition(
            $inline ? 'inline' : 'attachment',
            $name,
            str_replace('%', '', Str::ascii($name)),
        );

        // The same bytes as the browser has: it keeps its own
        $response->isNotModified($request);

        return $response;
    }

    /**
     * Rename a file or move it to another folder.
     */
    public function update(Request $request, DriveFile $file): RedirectResponse
    {
        Gate::authorize('update', $file);

        $validated = $request->validate([
            'name' => ['sometimes', 'required', 'string', 'max:255'],
            'folder' => ['sometimes', 'nullable', 'string', Folders::rule(DriveFolder::class, $file->owner())],
        ]);

        if (array_key_exists('name', $validated)) {
            $file->name = $validated['name'];
        }

        if (array_key_exists('folder', $validated)) {
            $file->folder_id = Folders::idOf(DriveFolder::class, $validated['folder']);
        }

        $file->save();

        return back();
    }

    /**
     * Delete a file and its bytes.
     */
    public function destroy(DriveFile $file): RedirectResponse
    {
        Gate::authorize('delete', $file);

        $file->delete();

        Inertia::flash('toast', ['type' => 'success', 'message' => __('File deleted.')]);

        return back();
    }
}
