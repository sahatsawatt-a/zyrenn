<?php

namespace App\Http\Controllers\Drive;

use App\Http\Controllers\Concerns\ActsForOwner;
use App\Http\Controllers\Controller;
use App\Models\Drive\DriveFile;
use App\Models\Drive\DriveFolder;
use App\Models\Owner;
use App\Support\Drive\PublicFiles;
use App\Support\Drive\Selection;
use App\Support\Folders;
use Illuminate\Http\Exceptions\HttpResponseException;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Gate;
use Illuminate\Support\Facades\Storage;
use RuntimeException;
use Symfony\Component\HttpFoundation\BinaryFileResponse;
use ZipArchive;

class DriveZipController extends Controller
{
    use ActsForOwner;

    /**
     * Kinds already compressed -- pictures, films, sound, PDFs, archives --
     * stored in the zip as they are: squeezing them again only costs time.
     */
    private const STORED = ['image', 'video', 'audio', 'pdf', 'archive'];

    /**
     * A folder of the Drive -- its files and its folders, as they sit in it --
     * or the whole Drive, as one zip download. Given `pick`, the files and
     * folders chosen together (DriveSelectionController::zip) instead.
     */
    public function show(Request $request): BinaryFileResponse
    {
        $owner = $this->owner($request);

        $validated = $request->validate([
            'folder' => ['nullable', 'string', Folders::rule(DriveFolder::class, $owner)],
            'pick' => ['nullable', 'string', 'max:64'],
        ]);

        // A big folder is a while to zip, not a page that gives up
        set_time_limit(600);

        if (isset($validated['pick'])) {
            return $this->picked($request, $owner, $validated['pick']);
        }

        ['name' => $zipName, 'top' => $top, 'pathOf' => $pathOf]
            = Folders::exported(DriveFolder::class, $owner, $validated['folder'] ?? null, 'Drive', self::fileName(...));

        $entries = [];

        foreach ($owner->driveFiles()->orderBy('name')->get() as $file) {
            $folder = $pathOf($file->folder_id);

            if ($folder !== null && Gate::allows('view', $file)) {
                $entries[] = [$file, $folder];
            }
        }

        return $this->send($request, $entries, $zipName, $top);
    }

    /** What was chosen together, kept for a few minutes under `$pick`. */
    private function picked(Request $request, Owner $owner, string $pick): BinaryFileResponse
    {
        $kept = Cache::get("drive-pick:{$pick}");

        abort_unless(is_array($kept) && $kept['by'] === $request->user()->id && $kept['owner'] === Selection::ownerOf($owner), 404);

        $chosen = Selection::found($owner, $request->user(), $kept);
        ['name' => $drive] = Folders::exported(DriveFolder::class, $owner, null, 'Drive', self::fileName(...));
        $zipName = $drive.' - '.trans_choice(':count item|:count items', $chosen->count(), ['count' => $chosen->count()]);

        return $this->send($request, $chosen->zipped(self::fileName($zipName), self::fileName(...)), $zipName, self::fileName($zipName));
    }

    /**
     * The zip of these files, each at its path, sent to be saved.
     *
     * @param  list<array{0: DriveFile, 1: string}>  $entries
     */
    private function send(Request $request, array $entries, string $zipName, string $top): BinaryFileResponse
    {
        $path = tempnam(sys_get_temp_dir(), 'drive-');
        $zip = new ZipArchive;

        if ($path === false || $zip->open($path, ZipArchive::OVERWRITE) !== true) {
            throw new RuntimeException('The zip could not be opened');
        }

        $disk = Storage::disk(DriveFile::DISK);
        $taken = [];

        foreach ($entries as [$file, $folder]) {
            if (! $disk->exists($file->path)) {
                continue;
            }

            // Two files of one name in a folder stay two files
            $name = self::fileName($file->name);
            $entry = "{$folder}/{$name}";

            for ($n = 2; isset($taken[$entry]); $n++) {
                $entry = $folder.'/'.preg_replace('/(\.[^.]*)?$/', " ({$n})$1", $name, 1);
            }

            $taken[$entry] = true;
            $zip->addFile($disk->path($file->path), $entry);
            $zip->setCompressionName($entry, in_array($file->kind, self::STORED, true) ? ZipArchive::CM_STORE : ZipArchive::CM_DEFLATE);
        }

        // An empty folder is still a zip, with the folder in it
        if ($taken === []) {
            $zip->addEmptyDir($top);
        }

        $zip->close();

        // A large one is kept off the public address, when an admin says so
        try {
            PublicFiles::guard($request, (int) filesize($path));
        } catch (HttpResponseException $e) {
            @unlink($path);

            throw $e;
        }

        return response()->download($path, $zipName.'.zip', [
            'Content-Type' => 'application/zip',
            'Cache-Control' => 'private, no-store',
        ])->deleteFileAfterSend();
    }

    /** A name a disk takes: no slashes or marks one refuses. */
    private static function fileName(string $name): string
    {
        $name = trim((string) preg_replace('/[\/\\\\:*?"<>|\x00-\x1F]+/u', '-', $name), ' .');

        return $name === '' ? 'Untitled' : mb_substr($name, 0, 200);
    }
}
