<?php

namespace App\Support\Drive;

use App\Models\Drive\DriveFile;
use App\Support\Media\Media;
use Illuminate\Http\File;
use Illuminate\Support\Facades\Storage;
use Throwable;

/**
 * A Drive video kept as it came, with a copy beside it that every browser
 * plays: an iPhone records HEVC, whose picture Chrome and Firefox on a
 * computer show as nothing. Made by the media service (Media::playable).
 * Whoever watches it in the app is sent the copy (DriveFileController);
 * downloading it, editing it and every service asking for it get the
 * original.
 *
 * A WebM is not copied: VideoMp4 makes it an MP4 in place.
 */
final class PlayableCopy
{
    public const MAKING = 'making';

    public const READY = 'ready';

    public const FAILED = 'failed';

    /** What every browser plays: H.264, VP8, VP9, AV1. */
    private const PLAYED = ['avc1', 'avc3', 'vp08', 'vp09', 'av01'];

    /** Whether `$file` is a video whose picture some browsers can't show. */
    public static function wanted(DriveFile $file): bool
    {
        if (! $file->isVideo() || VideoMp4::wanted($file)) {
            return false;
        }

        // An MKV or AVI is no MP4 to read the codec of: every one wants a copy
        if (in_array($file->mime, DriveFile::REPACKED_MIMES, true)) {
            return true;
        }

        $disk = Storage::disk(DriveFile::DISK);

        if (! $disk->exists($file->path)) {
            return false;
        }

        $codec = VideoCodec::of($disk->path($file->path));

        return $codec !== null && ! in_array($codec, self::PLAYED, true);
    }

    /**
     * Makes `$file`'s copy and puts it beside it; a file that wants none is
     * left as it is. Said failed when the service could not.
     *
     * @throws Throwable what went wrong, once it is said
     */
    public static function make(DriveFile $file): void
    {
        if (! self::wanted($file)) {
            self::forget($file);

            return;
        }

        $file->forceFill(['play_state' => self::MAKING])->saveQuietly();
        $out = tempnam(sys_get_temp_dir(), 'playable-');

        try {
            Media::playable($file, $out);

            // Deleted while it was made: nothing to keep it beside
            if (! $file->newQuery()->whereKey($file->id)->exists()) {
                return;
            }

            $path = preg_replace('/\.[^.\/]*$/', '', $file->path).'.play.mp4';
            Storage::disk(DriveFile::DISK)->putFileAs(dirname($path), new File($out), basename($path));

            $file->forceFill(['play_path' => $path, 'play_state' => self::READY])->save();
        } catch (Throwable $problem) {
            $file->forceFill(['play_state' => self::FAILED])->save();

            throw $problem;
        } finally {
            @unlink($out);
        }
    }

    /** Lets go of `$file`'s copy, if it has one: its own bytes are other ones now, or gone. */
    public static function forget(DriveFile $file, ?string $path = null): void
    {
        $path ??= $file->play_path;

        if ($path !== null && $path !== $file->path) {
            Storage::disk(DriveFile::DISK)->delete($path);
        }

        if ($file->exists && ($file->play_path !== null || $file->play_state !== null)) {
            $file->forceFill(['play_path' => null, 'play_state' => null])->saveQuietly();
        }
    }
}
