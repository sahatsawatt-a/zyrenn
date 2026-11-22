<?php

namespace App\Support\Drive;

use App\Jobs\ExtractPdf;
use App\Models\Drive\DriveFile;
use App\Models\Drive\DriveFolder;
use App\Models\Drive\PdfExtract;
use App\Models\User;
use App\Support\Folders;
use App\Support\Ocr\Ocr;
use Illuminate\Support\Facades\Storage;
use RuntimeException;
use Throwable;

/**
 * A digital Drive PDF taken apart (#77): the text reader (docker/ocr's
 * /extract) gives each page's own text -- with Thai a font kept as private
 * glyphs put back -- and says which pages are scans, which it leaves (OCR is
 * for later, in the Lab); and the pictures the PDF holds, kept here on the
 * local disk as they were put in. Done by itself when a PDF comes into the
 * Drive, again when asked (ExtractPdf). What was measured to choose this is in
 * docker/ocr/server.py and the ZyrenN note "PDF extraction: what was measured".
 */
final class PdfExtracting
{
    /** Where its pictures are kept, on the local disk: drive-pdf/<file ref>/<n>.<ext> */
    public const DIR = 'drive-pdf';

    /** Whether `$file` is a PDF, on a machine that can read one. */
    public static function wanted(DriveFile $file): bool
    {
        return Ocr::on() && ($file->mime === 'application/pdf' || strtolower((string) $file->ext) === 'pdf');
    }

    /** Puts `$file` in line to be taken apart, again if it was, as asked by `$by`. */
    public static function start(DriveFile $file, ?User $by = null): PdfExtract
    {
        $extract = $file->pdfExtract()->updateOrCreate([], [
            'state' => PdfExtract::WAITING,
            'error' => null,
            'requested_by' => $by?->id,
            'started_at' => null,
            'finished_at' => null,
            // What it found before stays shown until the new one is done
        ]);

        ExtractPdf::dispatch($extract->id)->afterCommit();

        return $extract;
    }

    public static function run(PdfExtract $extract): void
    {
        $file = $extract->file;
        $disk = Storage::disk(DriveFile::DISK);

        if (! $disk->exists($file->path)) {
            self::fail($extract, 'The PDF isn’t in the Drive any more.');

            return;
        }

        $extract->forceFill(['state' => PdfExtract::WORKING, 'started_at' => now()])->save();

        try {
            $got = Ocr::extract($disk->path($file->path), $file->name);
        } catch (RuntimeException $e) {
            self::fail($extract, $e->getMessage());

            return;
        }

        /** @var list<array{page: int, width: int, height: int, ext: string}> $pictures */
        $pictures = array_values(array_filter((array) ($got['pictures'] ?? []), fn ($p) => is_array($p) && in_array($p['ext'] ?? '', ['jpg', 'png'], true)));

        try {
            // Its pictures afresh: those of an earlier extract go
            self::forget($file);
            $local = Storage::disk('local');
            $local->makeDirectory(self::DIR.'/'.$file->ref_id);

            foreach ($pictures as $n => $picture) {
                Ocr::picture((string) $got['id'], $n, $local->path(self::pictureAt($file, $n, $picture['ext'])));
            }
        } catch (Throwable $e) {
            self::forget($file);
            Ocr::forgetExtract((string) $got['id']);
            self::fail($extract, $e instanceof RuntimeException ? $e->getMessage() : 'Its pictures couldn’t be kept.');

            return;
        }

        Ocr::forgetExtract((string) $got['id']);

        /** @var list<array{kind: string, text: string}> $pages */
        $pages = array_values(array_map(fn ($page) => [
            'kind' => (string) ($page['kind'] ?? 'scan'),
            'text' => (string) ($page['text'] ?? ''),
        ], (array) ($got['pages'] ?? [])));

        $extract->forceFill([
            'state' => PdfExtract::DONE,
            'kind' => $got['kind'] ?? null,
            'page_count' => $got['page_count'] ?? count($pages),
            'pages' => $pages,
            'text' => trim(implode("\n\n", array_filter(array_column($pages, 'text'), fn (string $text) => $text !== ''))) ?: null,
            'pictures' => $pictures,
            'error' => null,
            'finished_at' => now(),
        ])->save();
    }

    public static function fail(PdfExtract $extract, string $why): void
    {
        $extract->forceFill(['state' => PdfExtract::FAILED, 'error' => $why, 'finished_at' => now()])->save();
    }

    /** Where its n-th picture is kept, on the local disk. */
    public static function pictureAt(DriveFile $file, int $n, string $ext): string
    {
        return self::DIR.'/'.$file->ref_id.'/'.$n.'.'.$ext;
    }

    /** The path of its n-th picture on the local disk, when there is one, and its type. */
    public static function picture(DriveFile $file, PdfExtract $extract, int $n): ?string
    {
        $picture = $extract->pictures[$n] ?? null;

        if ($picture === null) {
            return null;
        }

        $path = self::pictureAt($file, $n, $picture['ext']);

        return Storage::disk('local')->exists($path) ? Storage::disk('local')->path($path) : null;
    }

    /** Its pictures let go of: the file is gone, or its bytes are other ones. */
    public static function forget(DriveFile $file): void
    {
        Storage::disk('local')->deleteDirectory(self::DIR.'/'.$file->ref_id);
    }

    /**
     * The pictures the PDF holds, put into the Drive beside it: a folder
     * named after the PDF, "<name> pictures", in the same folder. Answers with
     * that folder.
     */
    public static function keepPictures(DriveFile $file, PdfExtract $extract, User $by): DriveFolder
    {
        $owner = $file->owner();
        $base = pathinfo($file->name, PATHINFO_FILENAME);
        $path = trim(($file->folder ? self::pathOf($file->folder) : '').'/'.$base.' pictures', '/');
        /** @var DriveFolder $folder */
        $folder = Folders::ensure($owner->driveFolders(), $path, $by);

        foreach ($extract->pictures ?? [] as $n => $picture) {
            $from = self::picture($file, $extract, $n);

            if ($from === null) {
                continue;
            }

            // keep() takes the file it is given: a copy, so the extract keeps its own
            $copy = tempnam(sys_get_temp_dir(), 'pdfpic');
            copy($from, $copy);

            try {
                DriveFile::keep($copy, sprintf('%s %02d (page %d).%s', $base, $n + 1, $picture['page'], $picture['ext']), $owner, $folder, $by);
            } finally {
                @unlink($copy);
            }
        }

        return $folder;
    }

    private static function pathOf(DriveFolder $folder): string
    {
        $names = [];

        for ($at = $folder; $at !== null; $at = $at->parent) {
            array_unshift($names, $at->name);
        }

        return implode('/', $names);
    }
}
