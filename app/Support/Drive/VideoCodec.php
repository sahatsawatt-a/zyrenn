<?php

namespace App\Support\Drive;

use Generator;

/**
 * What a video's picture is coded in, read from the MP4 or QuickTime file
 * itself: the four letters its picture track's sample description starts
 * with -- avc1 for H.264, hvc1 or hev1 for HEVC, apch for ProRes. Only the
 * boxes on the way there are read, wherever in the file they are; the
 * picture's own bytes are stepped over.
 */
final class VideoCodec
{
    /** The codec of `$path`'s first picture track; null when it has none, or is no MP4. */
    public static function of(string $path): ?string
    {
        $handle = @fopen($path, 'rb');

        if ($handle === false) {
            return null;
        }

        try {
            $moov = self::first($handle, 0, (int) filesize($path), 'moov');

            foreach ($moov ? self::boxes($handle, $moov[0], $moov[1], 'trak') : [] as [$from, $to]) {
                $media = self::first($handle, $from, $to, 'mdia');
                $handler = $media ? self::first($handle, $media[0], $media[1], 'hdlr') : null;

                // version and flags, then nothing, then what the track holds
                if ($handler === null || self::read($handle, $handler[0] + 8, 4) !== 'vide') {
                    continue;
                }

                $box = $media;

                foreach (['minf', 'stbl', 'stsd'] as $inside) {
                    $box = $box ? self::first($handle, $box[0], $box[1], $inside) : null;
                }

                // version and flags, how many there are, then the first one's size and kind
                $codec = $box ? self::read($handle, $box[0] + 12, 4) : null;

                return $codec !== null && preg_match('/^[\w .-]{4}$/', $codec) ? $codec : null;
            }

            return null;
        } finally {
            fclose($handle);
        }
    }

    /**
     * @param  resource  $handle
     * @return array{0: int, 1: int}|null
     */
    private static function first($handle, int $from, int $to, string $kind): ?array
    {
        foreach (self::boxes($handle, $from, $to, $kind) as $box) {
            return $box;
        }

        return null;
    }

    /**
     * The boxes of `$kind` directly between `$from` and `$to`, each as where
     * what it holds starts and ends.
     *
     * @param  resource  $handle
     * @return Generator<int, array{0: int, 1: int}>
     */
    private static function boxes($handle, int $from, int $to, string $kind): Generator
    {
        $at = $from;

        while ($at + 8 <= $to) {
            $head = self::read($handle, $at, 8);

            if ($head === null) {
                return;
            }

            $size = self::number('N', $head);
            $header = 8;

            if ($size === 1) {
                $large = self::read($handle, $at + 8, 8);
                $size = $large === null ? 0 : self::number('J', $large);
                $header = 16;
            } elseif ($size === 0) {
                // To the end of what holds it
                $size = $to - $at;
            }

            if ($size < $header) {
                return;
            }

            if (substr($head, 4, 4) === $kind) {
                yield [$at + $header, min($at + $size, $to)];
            }

            $at += $size;
        }
    }

    /** A big-endian number: four bytes (N) or eight (J). */
    private static function number(string $format, string $bytes): int
    {
        $read = unpack($format, $bytes);

        return is_array($read) ? (int) $read[1] : 0;
    }

    /**
     * @param  resource  $handle
     * @param  positive-int  $length
     */
    private static function read($handle, int $at, int $length): ?string
    {
        if (fseek($handle, $at) !== 0) {
            return null;
        }

        $bytes = fread($handle, $length);

        return is_string($bytes) && strlen($bytes) === $length ? $bytes : null;
    }
}
