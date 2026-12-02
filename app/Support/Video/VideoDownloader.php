<?php

namespace App\Support\Video;

use Illuminate\Http\Client\ConnectionException;
use Illuminate\Http\Client\PendingRequest;
use Illuminate\Http\Client\Response;
use Illuminate\Support\Facades\Http;
use RuntimeException;

/**
 * The downloader: the `video` service (docker/video, #185, #199, yt-dlp and
 * ffmpeg brought over from AcadeSK), on a machine that loads
 * docker/video/compose.yml. It reads a video's or a post's page on YouTube,
 * Instagram or another site, and downloads it into its own work folder --
 * a video (and its cover picture), or each photo and video of a post;
 * App\Jobs\DownloadFromLink takes the files from there into the Drive.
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
     * What is at `$url`: a video -- {kind: video, title, uploader, duration,
     * picture, site, url, heights: [1080, 720, ...], sizes: {"1080":
     * bytes|null, "audio": ...}} -- or a post of photos, {kind: post, ...,
     * items: [{kind: photo|video, picture}]}.
     *
     * @return array{kind: string, title: string, uploader: string|null, duration: int|null, picture: string|null, site: string|null, url: string|null, heights: list<int>, sizes: array<int|string, int|null>, items?: list<array{kind: string, picture: string|null}>}
     *
     * @throws RuntimeException with words for the person: it is off, down, or the site said no
     */
    public static function look(string $url): array
    {
        /** @var array{kind: string, title: string, uploader: string|null, duration: int|null, picture: string|null, site: string|null, url: string|null, heights: list<int>, sizes: array<int|string, int|null>, items?: list<array{kind: string, picture: string|null}>} $seen */
        $seen = self::answer(fn () => self::client(self::LOOK_TIMEOUT)->post('/look', ['url' => $url]));

        return $seen;
    }

    /**
     * Starts downloading; its id there. `$mostBytes`: a file bigger than
     * this is refused, as the Drive would. `$cover`: the video's cover
     * picture as well.
     *
     * @throws RuntimeException
     */
    public static function start(string $url, string $quality, int $mostBytes, bool $cover = false): string
    {
        return (string) self::answer(fn () => self::client(15)->post('/jobs', [
            'url' => $url,
            'quality' => $quality,
            'cover' => $cover,
            'most_bytes' => $mostBytes,
        ]))['id'];
    }

    /**
     * How it is going there: {status, percent, stage, speed, eta, name, size,
     * title, error, files: [{name, size, role}]}; null when it has no such
     * download (it restarted).
     *
     * @return array{status: string, percent: int, stage: string|null, speed: int|null, eta: int|null, name: string|null, size: int|null, title: string|null, error: string|null, files?: list<array{name: string, size: int, role: string}>}|null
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

        /** @var array{status: string, percent: int, stage: string|null, speed: int|null, eta: int|null, name: string|null, size: int|null, title: string|null, error: string|null, files?: list<array{name: string, size: int, role: string}>} $there */
        $there = self::read($response);

        return $there;
    }

    /**
     * A finished file -- the `$n`th it made, from 0 -- copied to `$path`
     * without passing through memory.
     *
     * @throws RuntimeException
     */
    public static function take(string $job, string $path, int $n = 0): void
    {
        try {
            $response = self::client(self::TAKE_TIMEOUT)->withOptions(['sink' => $path])->get('/jobs/'.$job.'/files/'.$n);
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
