<?php

namespace App\Support\Media;

use App\Models\Drive\DriveFile;
use Illuminate\Http\Client\Response;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Facades\URL;
use RuntimeException;

/**
 * The media service (docker/media): ffmpeg reading a Drive video or sound,
 * drawing its frames and its wave, and making a media editor's edit (App\Support\Drive\MediaEdit).
 * Everything that asks it for something goes through here. A video goes to
 * it as its place in the Drive, which the service reads from disk (the Drive
 * mounted there), and as where to fetch it -- a signed link into the Drive --
 * when it can't; and a key that changes with its bytes, so a fetched one is
 * kept there a while.
 */
final class Media
{
    /**
     * What a video is: how long (seconds), its size as shown, its frame
     * rate, and whether it has a picture and sound. Kept as long as its bytes
     * are the same.
     *
     * @return array{duration: float, width: int, height: int, fps: float, video: bool, audio: bool, codec: string|null, size: int}
     *
     * @throws RuntimeException when the service cannot read it
     */
    public static function probe(DriveFile $file): array
    {
        /** @var array{duration: float, width: int, height: int, fps: float, video: bool, audio: bool, codec: string|null, size: int} */
        return Cache::remember('media-probe:'.self::key($file), now()->addDays(7), fn () => self::ask('/probe', ['video' => self::video($file)], 300)->json());
    }

    /**
     * A picture of the video at each time (seconds), no wider than `$width`,
     * as JPEG data URLs; null where none could be drawn.
     *
     * @param  list<float>  $times
     * @return list<string|null>
     */
    public static function frames(DriveFile $file, array $times, int $width = 320): array
    {
        return self::ask('/frames', ['video' => self::video($file), 'times' => $times, 'width' => $width], 300)->json('frames') ?? [];
    }

    /**
     * A small picture of a video, to know it by in a list: a frame from near
     * its start, as JPEG bytes, if it has been made (makePoster). Never asks
     * the service: a page's request waiting on it, while the service fetches
     * the video back through the app, can hold every PHP worker at once.
     */
    /** Whether `$file`'s poster has been made: without reading it. */
    public static function hasPoster(DriveFile $file): bool
    {
        return Storage::disk('local')->exists(self::posterPath($file));
    }

    public static function poster(DriveFile $file): ?string
    {
        $disk = Storage::disk('local');
        $path = self::posterPath($file);

        return $disk->exists($path) ? $disk->get($path) : null;
    }

    /**
     * Makes `$file`'s poster and keeps it, from a queued job (MakeVideoPoster),
     * never a page's request. The service reads only the start of the video.
     *
     * @throws RuntimeException when none could be drawn
     */
    public static function makePoster(DriveFile $file): void
    {
        $response = Http::timeout(300)->connectTimeout(10)
            ->post(self::url('/poster'), ['video' => self::video($file), 'width' => 480]);

        if (! $response->successful() || $response->body() === '') {
            throw new RuntimeException('The media service drew no poster: '.$response->status());
        }

        Storage::disk('local')->put(self::posterPath($file), $response->body());
    }

    /** Where `$file`'s poster is kept: by its bytes, so new ones get a new one. */
    private static function posterPath(DriveFile $file): string
    {
        return 'media-posters/'.self::key($file).'.jpg';
    }

    /**
     * A picture of its sound between two times (seconds; none: to its end),
     * as a PNG data URL: its wave, for a sound's piece on the timeline.
     */
    public static function wave(DriveFile $file, float $from = 0, ?float $to = null, int $width = 600, int $height = 80): ?string
    {
        $wave = self::ask('/wave', ['video' => self::video($file), 'from' => $from, 'to' => $to, 'width' => $width, 'height' => $height], 300)->json('wave');

        return is_string($wave) ? $wave : null;
    }

    /**
     * Makes `$edit` of the videos in `$files` (by ref_id) and writes the MP4
     * to `$out`; answers its length and size, and -- with a loudness target --
     * how that came out. `$music` is the edit's music.
     *
     * @param  array<string, mixed>  $edit
     * @param  array<string, DriveFile>  $files
     * @return array{kind: 'video'|'audio', duration: float, width: int, height: int, loudness: array<string, mixed>|null}
     *
     * @throws RuntimeException with what ffmpeg said when it cannot be made
     */
    public static function render(string $id, array $edit, array $files, ?DriveFile $music, string $out): array
    {
        $response = Http::timeout(1800)->connectTimeout(10)
            ->withOptions(['sink' => $out])
            ->post(self::url('/render'), [
                'id' => $id,
                'edit' => $edit,
                'videos' => array_map(self::video(...), $files),
                'music' => $music ? self::video($music) : null,
            ]);

        self::madeInto($response, $out);

        return [
            'kind' => $response->header('X-Kind') === 'audio' ? 'audio' : 'video',
            'duration' => (float) $response->header('X-Duration'),
            'width' => (int) $response->header('X-Width'),
            'height' => (int) $response->header('X-Height'),
            'loudness' => is_array($loudness = json_decode($response->header('X-Loudness'), true)) ? $loudness : null,
        ];
    }

    /**
     * A copy of `$file` every browser plays (H.264, upright, HDR brought to
     * ordinary light), written to `$out`; followed by "play-" and its ref_id.
     * `$keepSize`: as large as it is, for a copy that takes its place.
     *
     * @throws RuntimeException with what ffmpeg said when it cannot be made
     */
    public static function playable(DriveFile $file, string $out, bool $keepSize = false): void
    {
        $response = Http::timeout(1800)->connectTimeout(10)
            ->withOptions(['sink' => $out])
            ->post(self::url('/playable'), [
                'id' => "play-{$file->ref_id}",
                'video' => self::video($file),
                ...($keepSize ? ['keep_size' => true] : []),
            ]);

        self::madeInto($response, $out);
    }

    /**
     * How far a render is: waiting, fetching, making (with `done`, 0 to 1),
     * done or failed.
     *
     * @return array{state: string, done: float, error?: string}
     */
    public static function progress(string $id): array
    {
        return rescue(fn () => self::ask("/render/{$id}", null, 10)->json(), ['state' => 'unknown', 'done' => 0], report: false);
    }

    /**
     * What the service made, kept in `$out` (where it was sent): written
     * there from the answer when faked in a test.
     *
     * @throws RuntimeException with what the service said, when it could not
     */
    private static function madeInto(Response $response, string $out): void
    {
        if (filesize($out) === 0 && $response->body() !== '') {
            file_put_contents($out, $response->body());
        }

        if (! $response->successful()) {
            $said = json_decode((string) @file_get_contents($out), true);

            throw new RuntimeException(is_array($said) && is_string($said['error'] ?? null) ? $said['error'] : 'The media service answered '.$response->status());
        }
    }

    /**
     * @param  array<string, mixed>|null  $body
     *
     * @throws RuntimeException when it answers anything but 2xx
     */
    private static function ask(string $path, ?array $body, int $timeout): Response
    {
        $request = Http::timeout($timeout)->connectTimeout(10);
        $response = $body === null ? $request->get(self::url($path)) : $request->post(self::url($path), $body);

        if (! $response->successful()) {
            $said = $response->json('error');

            throw new RuntimeException(is_string($said) && $said !== '' ? $said : 'The media service answered '.$response->status());
        }

        return $response;
    }

    private static function url(string $path): string
    {
        return rtrim((string) config('services.media.url'), '/').$path;
    }

    /**
     * A file as the service reads it: from the Drive on its disk by `path`,
     * else fetched by `url`.
     *
     * @return array{key: string, path: string, url: string}
     */
    private static function video(DriveFile $file): array
    {
        return [
            'key' => self::key($file),
            'path' => $file->path,
            'url' => URL::temporarySignedRoute('drive.files.signed', now()->addHour(), ['file' => $file->ref_id], absolute: false),
        ];
    }

    /** What the service keeps it by: changed whenever its bytes are. */
    private static function key(DriveFile $file): string
    {
        return $file->ref_id.'-'.substr(md5($file->path), 0, 10);
    }
}
