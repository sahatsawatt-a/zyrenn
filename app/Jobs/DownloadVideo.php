<?php

namespace App\Jobs;

use App\Models\Drive\DriveFile;
use App\Models\Lab\VideoDownload;
use App\Support\Folders;
use App\Support\Video\VideoDownloader;
use Illuminate\Contracts\Queue\ShouldQueue;
use Illuminate\Foundation\Queue\Queueable;
use RuntimeException;
use Throwable;

/**
 * A video from a link, followed while the downloader (docker/video) fetches
 * it, then kept in its person's Drive, in Downloads (#185). Each run asks the
 * downloader once, keeps what it says on the download for the Lab's page, and
 * comes back a moment later -- so the media worker, which also makes edits and
 * playable copies, is never held for a whole download. Only taking the
 * finished file across waits, and that is a copy on this machine.
 */
class DownloadVideo implements ShouldQueue
{
    use Queueable;

    /** How long between asking the downloader how it is going. */
    public const EVERY_SECONDS = 1;

    public int $timeout = 900;

    public int $tries = 1;

    public function __construct(public int $downloadId)
    {
        $this->onQueue('media');
    }

    public function handle(): void
    {
        $download = VideoDownload::find($this->downloadId);

        // Gone, or stopped from the page meanwhile: nothing to follow
        if ($download === null || ! $download->going()) {
            return;
        }

        try {
            $download->job === null ? $this->start($download) : $this->follow($download);
        } catch (RuntimeException $e) {
            $this->fail($download, $e->getMessage());
        }
    }

    /**
     * Stopped without reaching its own end -- out of time, the worker killed:
     * said on the download, so the page doesn't show it working for ever.
     */
    public function failed(?Throwable $e = null): void
    {
        $download = VideoDownload::find($this->downloadId);

        if ($download?->going()) {
            $this->fail($download, 'It stopped before it finished. Try again.');
        }
    }

    private function start(VideoDownload $download): void
    {
        $job = VideoDownloader::start($download->url, $download->quality, DriveFile::MAX_KB * 1024);
        $download->forceFill(['job' => $job, 'status' => VideoDownload::DOWNLOADING])->save();
        $this->again();
    }

    private function follow(VideoDownload $download): void
    {
        $there = VideoDownloader::status((string) $download->job);

        if ($there === null) {
            $this->fail($download, 'The downloader restarted before it finished. Try again.');

            return;
        }

        match ($there['status']) {
            'done' => $this->keep($download, $there),
            'failed' => $this->fail($download, $there['error'] ?: 'It couldn’t be downloaded.'),
            'stopped' => $this->end($download, ['status' => VideoDownload::STOPPED]),
            default => $this->progress($download, $there),
        };
    }

    /**
     * @param  array<string, mixed>  $there
     */
    private function progress(VideoDownload $download, array $there): void
    {
        $download->forceFill([
            'percent' => (int) $there['percent'],
            'title' => $download->title ?? $there['title'],
            'progress' => ['stage' => $there['stage'], 'speed' => $there['speed'], 'eta' => $there['eta']],
        ])->save();

        $this->again();
    }

    /**
     * @param  array<string, mixed>  $there
     */
    private function keep(VideoDownload $download, array $there): void
    {
        $download->forceFill(['status' => VideoDownload::SAVING, 'percent' => 100, 'progress' => ['stage' => 'saving']])->save();
        $temp = tempnam(sys_get_temp_dir(), 'video');

        try {
            VideoDownloader::take((string) $download->job, $temp);

            // Stopped from the page while it was being taken across
            if (! $download->fresh()?->going()) {
                return;
            }

            $user = $download->user;
            $folder = Folders::ensure($user->driveFolders(), VideoDownload::FOLDER, $user);
            $file = DriveFile::keep($temp, (string) ($there['name'] ?: 'Video.mp4'), $user, $folder, $user);
            $this->end($download, ['status' => VideoDownload::DONE, 'drive_file_id' => $file->id]);
        } finally {
            @unlink($temp);
        }
    }

    private function fail(VideoDownload $download, string $why): void
    {
        $this->end($download, ['status' => VideoDownload::FAILED, 'error' => $why]);
    }

    /**
     * @param  array<string, mixed>  $how
     */
    private function end(VideoDownload $download, array $how): void
    {
        if ($download->job !== null) {
            VideoDownloader::forget($download->job);
        }

        $download->forceFill([...$how, 'job' => null, 'progress' => null])->save();
    }

    private function again(): void
    {
        self::dispatch($this->downloadId)->delay(now()->addSeconds(self::EVERY_SECONDS));
    }
}
