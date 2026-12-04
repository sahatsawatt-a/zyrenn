<?php

namespace App\Support\Drive;

use App\Models\Drive\DriveFile;
use GdImage;
use Illuminate\Support\Facades\Storage;

/**
 * Small copies of a Drive picture, shown rather than the original a phone
 * took -- a few MB fetched for a square a few hundred pixels wide, and over
 * the public address at that: GRID for the Drive's cards, PAGE for a note to
 * show it across, PIN for a place on the map. Made once each (WebP, which keeps a PNG's see-through
 * parts), kept as long as its bytes are the same, and stood upright as the
 * camera said it was held.
 *
 * Left out, and shown as they are: SVG (drawn at any size anyway), GIF (it
 * may move), AVIF (GD can't read it), and pictures already small.
 */
final class Thumbnails
{
    /** For a card in the Drive's grid. */
    public const GRID = 'grid';

    /** For a note, across its page. */
    public const PAGE = 'page';

    /** For a place on the map, and in its list: a circle or a square 44 wide. */
    public const PIN = 'pin';

    /** A pin's shortest side, in pixels: it fills its circle, on a screen of 3. */
    private const PIN_SIDE = 132;

    /** A card's longest side, in pixels: it is about 240 wide, on a screen of 2. */
    private const GRID_SIDE = 480;

    /** The widest in a note, in pixels: its page is about 720 wide, on a screen of 2. As tall as it comes. */
    private const PAGE_WIDTH = 1600;

    /** The tallest a WebP can be. */
    private const WEBP_MOST = 16383;

    /** Kinds GD reads. */
    private const MADE_OF = ['image/jpeg', 'image/png', 'image/webp'];

    /** Small enough to show as it is. */
    private const SMALL_BYTES = 150 * 1024;

    /** The same for a pin, as a map shows hundreds. */
    private const SMALL_PIN_BYTES = 12 * 1024;

    /**
     * Whether `$file` is a picture that is shown from a small copy.
     *
     * @param  self::GRID|self::PAGE|self::PIN  $for
     */
    public static function wanted(DriveFile $file, string $for = self::GRID): bool
    {
        return in_array($file->mime, self::MADE_OF, true)
            && (int) $file->size > ($for === self::PIN ? self::SMALL_PIN_BYTES : self::SMALL_BYTES);
    }

    /**
     * Where `$file`'s small copy is on the local disk, if it has been made
     * and is the better one to show.
     *
     * @param  self::GRID|self::PAGE|self::PIN  $for
     */
    public static function kept(DriveFile $file, string $for = self::GRID): ?string
    {
        $local = Storage::disk('local');
        $path = self::path($file, $for);

        return self::wanted($file, $for) && $local->exists($path) && $local->size($path) > 0 ? $local->path($path) : null;
    }

    /**
     * Whether a small copy is still to be made. Not when one was tried, and
     * the original is the better one to show: an empty file says so.
     *
     * @param  self::GRID|self::PAGE|self::PIN  $for
     */
    public static function toMake(DriveFile $file, string $for = self::GRID): bool
    {
        return self::wanted($file, $for) && ! Storage::disk('local')->exists(self::path($file, $for));
    }

    /**
     * Makes `$file`'s small copy, from a queued job (MakeThumbnail) -- never a
     * page's request, which a few dozen large photos at once would hold up.
     * Where it is, or null when the original is to be shown instead.
     *
     * @param  self::GRID|self::PAGE|self::PIN  $for
     */
    public static function make(DriveFile $file, string $for = self::GRID): ?string
    {
        if (! self::toMake($file, $for)) {
            return self::kept($file, $for);
        }

        $path = self::path($file, $for);
        $local = Storage::disk('local');
        $local->makeDirectory('drive-thumbs');
        $webp = self::drawn($file, $for);

        // No better than the original: not tried again each time it is shown
        $local->put($path, $webp !== null && strlen($webp) < (int) $file->size ? $webp : '');

        return self::kept($file, $for);
    }

    /**
     * `$file`'s small copy, as WebP; null when it can't be made or isn't wanted.
     *
     * @param  self::GRID|self::PAGE|self::PIN  $for
     */
    private static function drawn(DriveFile $file, string $for): ?string
    {
        $drive = Storage::disk(DriveFile::DISK);

        if (! $drive->exists($file->path)) {
            return null;
        }

        $source = $drive->path($file->path);
        $size = @getimagesize($source);

        // Already small on both sides: as it is. One for a note is made all
        // the same, as a camera's JPEG or a PNG weighs twice what it needs to
        if ($size === false || ($for === self::GRID && max($size[0], $size[1]) <= self::GRID_SIDE)) {
            return null;
        }

        $picture = @imagecreatefromstring((string) file_get_contents($source));

        if (! $picture instanceof GdImage) {
            return null;
        }

        $picture = self::upright($picture, $file->mime === 'image/jpeg' ? self::orientation($source) : 1);
        // One of few colours can't be written as WebP, nor scaled smoothly
        imagepalettetotruecolor($picture);
        [$width, $height] = self::fitted(imagesx($picture), imagesy($picture), $for);
        $small = $width === imagesx($picture) ? $picture : imagescale($picture, $width, $height);

        if (! $small instanceof GdImage || $height > self::WEBP_MOST) {
            return null;
        }

        imagealphablending($small, false);
        imagesavealpha($small, true);

        // A PNG in a note is most often a screenshot or a drawing: its small
        // words stay as sharp as they were
        $sharp = $for === self::PAGE && $file->mime === 'image/png';
        ob_start();
        $written = imagewebp($small, null, $sharp ? IMG_WEBP_LOSSLESS : 80);
        $webp = (string) ob_get_clean();

        return $written && $webp !== '' ? $webp : null;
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

    private static function path(DriveFile $file, string $for): string
    {
        return 'drive-thumbs/'.$file->ref_id.'-'.substr(md5($file->path), 0, 10).($for === self::GRID ? '' : '-'.$for).'.webp';
    }

    /** Lets go of `$file`'s small copies, whatever bytes they were made of. */
    public static function forget(DriveFile $file): void
    {
        $local = Storage::disk('local');
        $local->delete(array_filter(
            $local->files('drive-thumbs'),
            fn (string $path) => str_starts_with(basename($path), $file->ref_id.'-'),
        ));
    }

    /**
     * Width and height it is shown at, as it is shaped, and never larger than it is.
     *
     * @param  self::GRID|self::PAGE|self::PIN  $for
     * @return array{int, int}
     */
    private static function fitted(int $width, int $height, string $for): array
    {
        $scale = min(1, match ($for) {
            self::GRID => self::GRID_SIDE / max($width, $height),
            self::PIN => self::PIN_SIDE / min($width, $height),
            self::PAGE => self::PAGE_WIDTH / $width,
        });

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
