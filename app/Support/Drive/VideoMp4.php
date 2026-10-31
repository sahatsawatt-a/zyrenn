<?php

namespace App\Support\Drive;

use App\Models\Drive\DriveFile;
use App\Support\Media\Media;
use Illuminate\Http\File;
use Illuminate\Support\Facades\Storage;
use RuntimeException;

/**
 * A WebM video in the Drive made MP4 (H.264), which plays everywhere it is
 * taken -- a phone, a Mac, a deck, a chat app -- where WebM does not. Made
 * in place: the same file, so every note, board and link to it still finds
 * it, now holding the MP4. The WebM itself goes ten minutes later.
 */
final class VideoMp4
{
    /** Whether `$file` is a video still to make MP4. */
    public static function wanted(DriveFile $file): bool
    {
        return $file->kind === 'video' && $file->mime === 'video/webm';
    }

    /**
     * Makes `$file` MP4 and answers with its new size. A file no longer WebM
     * is left as it is (0). Made by the media service at the size it is,
     * with its sound, on disk however long it is (Media::playable).
     *
     * @throws RuntimeException with what ffmpeg said when it could not
     */
    public static function make(DriveFile $file): int
    {
        if (! self::wanted($file)) {
            return 0;
        }

        $out = tempnam(sys_get_temp_dir(), 'mp4-');

        try {
            Media::playable($file, $out, keepSize: true);

            // Deleted while it was made: nothing to put it in place of
            if (! $file->newQuery()->whereKey($file->id)->exists()) {
                return 0;
            }

            $disk = Storage::disk(DriveFile::DISK);
            $old = $file->path;
            $path = preg_replace('/\.webm$/i', '', $old).'.mp4';
            $disk->putFileAs(dirname($path), new File($out), basename($path));
            $size = (int) filesize($out);

            $file->forceFill([
                'path' => $path,
                'name' => preg_replace('/\.webm$/i', '', $file->name).'.mp4',
                'mime' => 'video/mp4',
                'ext' => 'mp4',
                'size' => $size,
            ])->save();
        } finally {
            @unlink($out);
        }

        // The WebM let go of a while later, not at once: someone may be part
        // way through fetching it, by the path they were given before
        if ($old !== $path) {
            dispatch(fn () => Storage::disk(DriveFile::DISK)->delete($old))->delay(now()->addMinutes(10));
        }

        return $size;
    }
}
