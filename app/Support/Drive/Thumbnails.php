<?php

namespace App\Support\Drive;

use App\Models\Drive\DriveFile;
use GdImage;
use Illuminate\Support\Facades\Storage;

/**
 * A small copy of a Drive picture for the grid to show, rather than the
 * original a phone took -- a few MB fetched for a square a few hundred
 * pixels wide, and over the public address at that. Made once (WebP, which
 * keeps a PNG's see-through parts), kept as long as its bytes are the same,
 * and stood upright as the camera said it was held.
 *
 * Left out, and shown as they are: SVG (drawn at any size anyway), GIF (it
 * may move), AVIF (GD can't read it), and pictures already small.
 */
final class Thumbnails
{
    /** Its longest side, in pixels: a card is about 240 wide, on a screen of 2. */
    public const SIDE = 480;

    /** Kinds GD reads. */
    private const MADE_OF = ['image/jpeg', 'image/png', 'image/webp'];

    /** Small enough to show as it is. */
    private const SMALL_BYTES = 150 * 1024;

    /** Whether `$file` is a picture that is shown from a small copy. */
    public static function wanted(DriveFile $file): bool
    {
        return in_array($file->mime, self::MADE_OF, true) && (int) $file->size > self::SMALL_BYTES;
    }

    /** Where `$file`'s thumbnail is on the local disk, if it has been made. */
    public static function kept(DriveFile $file): ?string
    {
        $local = Storage::disk('local');

        return self::wanted($file) && $local->exists(self::path($file)) ? $local->path(self::path($file)) : null;
    }

    /**
     * Makes `$file`'s thumbnail, from a queued job (MakeThumbnail) -- never a
     * page's request, which a few dozen large photos at once would hold up.
     * Where it is, or null when the original is to be shown instead.
     */
    public static function make(DriveFile $file): ?string
    {
        if (! self::wanted($file)) {
            return null;
        }

        $kept = self::path($file);
        $local = Storage::disk('local');

        $drive = Storage::disk(DriveFile::DISK);

        if (! $drive->exists($file->path)) {
            return null;
        }

        $source = $drive->path($file->path);
        $size = @getimagesize($source);

        // Already small on both sides: as it is
        if ($size === false || max($size[0], $size[1]) <= self::SIDE) {
            return null;
        }

        $picture = @imagecreatefromstring((string) file_get_contents($source));

        if (! $picture instanceof GdImage) {
            return null;
        }

        $picture = self::upright($picture, $file->mime === 'image/jpeg' ? self::orientation($source) : 1);
        $small = imagescale($picture, ...self::fitted(imagesx($picture), imagesy($picture)));

        if (! $small instanceof GdImage) {
            return null;
        }

        imagealphablending($small, false);
        imagesavealpha($small, true);
        $local->makeDirectory('drive-thumbs');

        return imagewebp($small, $local->path($kept), 80) ? $local->path($kept) : null;
    }

    /**
     * A picture's size in pixels, the right way up as a browser shows it;
     * null when it can't be read.
     *
     * @return array{int, int}|null
     */
    public static function sizeOf(DriveFile $file): ?array
    {
        $drive = Storage::disk(DriveFile::DISK);
        $size = $drive->exists($file->path) ? @getimagesize($drive->path($file->path)) : false;

        if ($size === false || $size[0] < 1 || $size[1] < 1) {
            return null;
        }

        $turned = $file->mime === 'image/jpeg' && self::orientation($drive->path($file->path)) >= 5;

        return $turned ? [$size[1], $size[0]] : [$size[0], $size[1]];
    }

    private static function path(DriveFile $file): string
    {
        return 'drive-thumbs/'.$file->ref_id.'-'.substr(md5($file->path), 0, 10).'.webp';
    }

    /** Lets go of `$file`'s thumbnails, whatever bytes they were made of. */
    public static function forget(DriveFile $file): void
    {
        $local = Storage::disk('local');
        $local->delete(array_filter(
            $local->files('drive-thumbs'),
            fn (string $path) => str_starts_with(basename($path), $file->ref_id.'-'),
        ));
    }

    /**
     * Width and height within SIDE, as it is shaped.
     *
     * @return array{int, int}
     */
    private static function fitted(int $width, int $height): array
    {
        $scale = self::SIDE / max($width, $height);

        return [max(1, (int) round($width * $scale)), max(1, (int) round($height * $scale))];
    }

    /** Turned and flipped as EXIF orientation `$says` (1 to 8) asks. */
    private static function upright(GdImage $picture, int $says): GdImage
    {
        if (in_array($says, [2, 4, 5, 7], true)) {
            imageflip($picture, IMG_FLIP_HORIZONTAL);
        }

        // imagerotate turns anticlockwise
        $turn = match ($says) {
            3, 4 => 180,
            5, 6 => 270,
            7, 8 => 90,
            default => 0,
        };

        return $turn === 0 ? $picture : (imagerotate($picture, $turn, 0) ?: $picture);
    }

    /**
     * Which way up a JPEG was held, from its EXIF (tag 0x0112), read by hand:
     * this PHP has no exif extension. 1 (as it is) when it does not say.
     */
    public static function orientation(string $path): int
    {
        $handle = @fopen($path, 'rb');

        if ($handle === false) {
            return 1;
        }

        try {
            if (fread($handle, 2) !== "\xFF\xD8") {
                return 1;
            }

            // Segments up to the picture itself, where EXIF would be by now
            while (! feof($handle)) {
                $marker = (string) fread($handle, 2);

                if (strlen($marker) < 2 || $marker[0] !== "\xFF" || in_array($marker[1], ["\xDA", "\xD9"], true)) {
                    return 1;
                }

                $length = (int) (unpack('n', (string) fread($handle, 2))[1] ?? 0);

                if ($length <= 2) {
                    return 1;
                }

                $body = (string) fread($handle, max(1, $length - 2));

                if ($marker[1] === "\xE1" && str_starts_with($body, "Exif\x00\x00")) {
                    return self::orientationIn(substr($body, 6));
                }
            }

            return 1;
        } finally {
            fclose($handle);
        }
    }

    /** The orientation in a TIFF block (EXIF's body): its first directory's 0x0112. */
    private static function orientationIn(string $tiff): int
    {
        $little = str_starts_with($tiff, 'II');
        $short = fn (int $at) => unpack($little ? 'v' : 'n', substr($tiff, $at, 2))[1] ?? 0;
        $long = fn (int $at) => unpack($little ? 'V' : 'N', substr($tiff, $at, 4))[1] ?? 0;

        if (strlen($tiff) < 8 || ! in_array(substr($tiff, 0, 2), ['II', 'MM'], true)) {
            return 1;
        }

        $directory = $long(4);
        $entries = $short($directory);

        for ($i = 0; $i < $entries; $i++) {
            $entry = $directory + 2 + $i * 12;

            if ($entry + 12 > strlen($tiff)) {
                return 1;
            }

            if ($short($entry) === 0x0112) {
                $says = $short($entry + 8);

                return $says >= 1 && $says <= 8 ? $says : 1;
            }
        }

        return 1;
    }
}
