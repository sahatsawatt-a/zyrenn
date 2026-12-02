<?php

namespace App\Jobs;

use App\Models\Downloads\Download;
use App\Models\Drive\DriveFile;
use App\Support\Folders;
use App\Support\Video\VideoDownloader;
use Illuminate\Contracts\Queue\ShouldQueue;
use Illuminate\Foundation\Queue\Queueable;
use RuntimeException;
use Throwable;

/**
 * A video or a post from a link, followed while the downloader (docker/video)
 * fetches it, then kept in its person's Drive, in Downloads (#185, #199): a
 * video there (its cover picture beside it, when asked), a post's photos and
 * videos in a folder of the post's own name there. Each run asks the
 * downloader once, keeps what it says on the download for the Downloader's
 * page, and comes back a moment later -- so the media worker, which also makes
 * edits and playable copies, is never held for a whole download. Only taking
 * the finished files across waits, and that is a copy on this machine.
 */
class DownloadFromLink implements ShouldQueue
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
        $download = Download::find($this->downloadId);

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
        $download = Download::find($this->downloadId);

        if ($download?->going()) {
            $this->fail($download, 'It stopped before it finished. Try again.');
        }
    }

    private function start(Download $download): void
    {
        $job = VideoDownloader::start($download->url, $download->quality, DriveFile::MAX_KB * 1024, $download->cover);
        $download->forceFill(['job' => $job, 'status' => Download::DOWNLOADING])->save();
        $this->again();
    }

    private function follow(Download $download): void
    {
        $there = VideoDownloader::status((string) $download->job);

        if ($there === null) {
            $this->fail($download, 'The downloader restarted before it finished. Try again.');

            return;
        }

        match ($there['status']) {
            'done' => $this->keep($download, $there),
            'failed' => $this->fail($download, $there['error'] ?: 'It couldn’t be downloaded.'),
            'stopped' => $this->end($download, ['status' => Download::STOPPED]),
            default => $this->progress($download, $there),
        };
    }

    /**
     * @param  array<string, mixed>  $there
     */
    private function progress(Download $download, array $there): void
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
    private function keep(Download $download, array $there): void
    {
        $download->forceFill(['status' => Download::SAVING, 'percent' => 100, 'progress' => ['stage' => 'saving']])->save();
        // What it made, in order; a downloader from before #199 says only the one
        $made = array_values($there['files'] ?? []) ?: [['name' => (string) ($there['name'] ?: 'Video.mp4')]];
        $user = $download->user;
        $folder = Folders::ensure($user->driveFolders(), $this->folderFor($download, $there), $user);
        $first = null;
        $bytes = 0;

        foreach ($made as $n => $one) {
            $temp = tempnam(sys_get_temp_dir(), 'download');

            try {
                VideoDownloader::take((string) $download->job, $temp, $n);

                // Stopped from the page while it was being taken across: what was kept stays
                if (! $download->fresh()?->going()) {
                    return;
                }

                $file = DriveFile::keep($temp, (string) $one['name'], $user, $folder, $user);
                $first ??= $file;
                $bytes += (int) $file->size;
                $download->forceFill(['progress' => ['stage' => 'saving', 'kept' => $n + 1, 'of' => count($made)]])->save();
            } finally {
                @unlink($temp);
            }
        }

        $this->end($download, [
            'status' => Download::DONE,
            'drive_file_id' => $first->id,
            'drive_folder_id' => $folder?->id,
            'file_count' => count($made),
            'bytes' => $bytes,
        ]);
    }

    /**
     * Downloads, or for a post a folder in it by the post's name ("/" can't
     * be in a name: it would be a folder in a folder).
     *
     * @param  array<string, mixed>  $there
     */
    private function folderFor(Download $download, array $there): string
    {
        if (! $download->isPost()) {
            return Download::FOLDER;
        }

        $name = trim(str_replace(['/', '\\'], '-', (string) ($download->title ?: $there['title'] ?: 'Post')));

        return Download::FOLDER.'/'.(mb_substr($name, 0, 120) ?: 'Post');
    }

    private function fail(Download $download, string $why): void
    {
        $this->end($download, ['status' => Download::FAILED, 'error' => $why]);
    }

    /**
     * @param  array<string, mixed>  $how
     */
    private function end(Download $download, array $how): void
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
