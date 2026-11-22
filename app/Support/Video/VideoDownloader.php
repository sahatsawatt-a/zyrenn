<?php

namespace App\Support\Video;

use Illuminate\Http\Client\ConnectionException;
use Illuminate\Http\Client\PendingRequest;
use Illuminate\Http\Client\Response;
use Illuminate\Support\Facades\Http;
use RuntimeException;

/**
 * The video downloader: the `video` service (docker/video, #185, yt-dlp and
 * ffmpeg brought over from AcadeSK), on a machine that loads
 * docker/video/compose.yml. It reads a video's page on YouTube or another
 * site, and downloads it into its own work folder; App\Jobs\DownloadVideo
 * takes it from there into the Drive.
 */
final class VideoDownloader
{
    /** Reading a page: YouTube's takes a few seconds, a slow site longer. */
    private const LOOK_TIMEOUT = 60;

    /** Copying a finished download across, up to the Drive's 500 MB. */
    private const TAKE_TIMEOUT = 600;

    /** Whether this machine has it: services.video.url is set. */
    public static function on(): bool
    {
        return filled(config('services.video.url'));
    }

    /**
     * What the video at `$url` is: {title, uploader, duration, picture, site,
     * url, heights: [1080, 720, ...], sizes: {"1080": bytes|null, "audio": ...}}.
     *
     * @return array{title: string, uploader: string|null, duration: int|null, picture: string|null, site: string|null, url: string|null, heights: list<int>, sizes: array<string, int|null>}
     *
     * @throws RuntimeException with words for the person: it is off, down, or the site said no
     */
    public static function look(string $url): array
    {
        /** @var array{title: string, uploader: string|null, duration: int|null, picture: string|null, site: string|null, url: string|null, heights: list<int>, sizes: array<string, int|null>} $seen */
        $seen = self::answer(fn () => self::client(self::LOOK_TIMEOUT)->post('/look', ['url' => $url]));

        return $seen;
    }

    /**
     * Starts downloading; its id there. `$mostBytes`: bigger than this is
     * refused, as the Drive would.
     *
     * @throws RuntimeException
     */
    public static function start(string $url, string $quality, int $mostBytes): string
    {
        return (string) self::answer(fn () => self::client(15)->post('/jobs', [
            'url' => $url,
            'quality' => $quality,
            'most_bytes' => $mostBytes,
        ]))['id'];
    }

    /**
     * How it is going there: {status, percent, stage, speed, eta, name, size,
     * title, error}; null when it has no such download (it restarted).
     *
     * @return array{status: string, percent: int, stage: string|null, speed: int|null, eta: int|null, name: string|null, size: int|null, title: string|null, error: string|null}|null
     *
     * @throws RuntimeException
     */
    public static function status(string $job): ?array
    {
        try {
            $response = self::client(10)->get('/jobs/'.$job);
        } catch (ConnectionException) {
            throw new RuntimeException('The video downloader isn’t running.');
        }

        if ($response->status() === 404) {
            return null;
        }

        /** @var array{status: string, percent: int, stage: string|null, speed: int|null, eta: int|null, name: string|null, size: int|null, title: string|null, error: string|null} $there */
        $there = self::read($response);

        return $there;
    }

    /**
     * The finished file, copied to `$path` without passing through memory.
     *
     * @throws RuntimeException
     */
    public static function take(string $job, string $path): void
    {
        try {
            $response = self::client(self::TAKE_TIMEOUT)->withOptions(['sink' => $path])->get('/jobs/'.$job.'/file');
        } catch (ConnectionException) {
            throw new RuntimeException('The video downloader isn’t running.');
        }

        // Its body is the file, on disk: never read as words
        if ($response->failed()) {
            throw new RuntimeException('The download couldn’t be taken from the downloader.');
        }
    }

    /** Stops it there; what it had is let go of with forget(). */
    public static function stop(string $job): void
    {
        rescue(fn () => self::client(10)->post('/jobs/'.$job.'/stop'), report: false);
    }

    /** Lets go of it there, and of its files. */
    public static function forget(string $job): void
    {
        rescue(fn () => self::client(10)->delete('/jobs/'.$job), report: false);
    }

    private static function client(int $timeout): PendingRequest
    {
        if (! self::on()) {
            throw new RuntimeException('The video downloader isn’t set up on this machine.');
        }

        return Http::baseUrl(rtrim((string) config('services.video.url'), '/'))
            ->acceptJson()->timeout($timeout)->connectTimeout(5);
    }

    /**
     * @param  callable(): Response  $ask
     * @return array<string, mixed>
     */
    private static function answer(callable $ask): array
    {
        try {
            return self::read($ask());
        } catch (ConnectionException) {
            throw new RuntimeException('The video downloader isn’t running.');
        }
    }

    /**
     * @return array<string, mixed>
     */
    private static function read(Response $response): array
    {
        if ($response->failed()) {
            throw new RuntimeException((string) ($response->json('error') ?: 'The video downloader couldn’t do that.'));
        }

        return $response->json() ?? [];
    }
}
