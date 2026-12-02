<?php

namespace App\Support\Video;

use App\Jobs\DownloadFromLink;
use App\Models\Downloads\Download;
use App\Models\User;
use App\Support\Outside\RemoteDownload;
use App\Support\Outside\RemoteDownloadFailed;
use Illuminate\Validation\ValidationException;

/**
 * A person's downloads from links, started, stopped and told of: what the
 * Downloader's page (DownloadController) and the MCP tools (Mcp/Tools/Drive)
 * both do with them.
 */
final class Downloads
{
    /**
     * The link as given, once it is one to a public address.
     *
     * @throws ValidationException on "url"
     */
    public static function publicUrl(string $url): string
    {
        $url = trim($url);

        try {
            RemoteDownload::publicTarget($url);
        } catch (RemoteDownloadFailed $e) {
            throw ValidationException::withMessages(['url' => $e->getMessage()]);
        }

        return $url;
    }

    /**
     * Starts downloading it into the person's Drive: it goes on by itself.
     *
     * @param  array{quality: string, cover?: bool, title?: string|null, uploader?: string|null, duration?: int|null, picture?: string|null}  $given
     *                                                                                                                                                the last four as looking at it said, shown while it downloads
     */
    public static function start(User $user, string $url, array $given): Download
    {
        // A cover is a video's: not of sound alone, nor of a post (its photos are its own)
        $cover = (bool) ($given['cover'] ?? false) && ! in_array($given['quality'], ['audio', Download::POST], true);
        $download = new Download([...$given, 'cover' => $cover, 'url' => $url, 'status' => Download::WAITING]);
        $download->user()->associate($user);
        $download->save();

        DownloadFromLink::dispatch($download->id);

        return $download;
    }

    /** Stops it where it is, if it is still going. */
    public static function stop(Download $download): void
    {
        if (! $download->going()) {
            return;
        }

        self::letGo($download);
        $download->forceFill(['status' => Download::STOPPED, 'job' => null, 'progress' => null])->save();
    }

    /** Takes it off the list, stopped first; a file it made stays in the Drive. */
    public static function remove(Download $download): void
    {
        if ($download->going()) {
            self::letGo($download);
        }

        $download->delete();
    }

    /**
     * A download as the page and the tools tell of it.
     *
     * @return array<string, mixed>
     */
    public static function shown(Download $download): array
    {
        $file = $download->driveFile;
        $folder = $download->driveFolder;

        return [
            'ref_id' => $download->ref_id,
            'url' => $download->url,
            'quality' => $download->quality,
            'cover' => $download->cover,
            'title' => $download->title,
            'uploader' => $download->uploader,
            'duration' => $download->duration,
            'picture' => $download->picture,
            'status' => $download->status,
            'percent' => $download->percent,
            'stage' => $download->progress['stage'] ?? null,
            'speed' => $download->progress['speed'] ?? null,
            'eta' => $download->progress['eta'] ?? null,
            // Putting its files in the Drive: how many so far, of how many
            'kept' => $download->progress['kept'] ?? null,
            'of' => $download->progress['of'] ?? null,
            'error' => $download->error,
            'file' => $file === null ? null : [
                'ref_id' => $file->ref_id,
                'name' => $file->name,
                'size' => $file->size,
                'url' => $file->url(),
                'folder' => $file->folder?->ref_id,
            ],
            'files' => $download->file_count,
            'bytes' => $download->bytes,
            // Where its files went: Downloads, or a post's folder in it
            'folder' => $folder === null ? null : ['ref_id' => $folder->ref_id, 'name' => $folder->name],
            'created_at' => $download->created_at?->toIso8601String(),
        ];
    }

    private static function letGo(Download $download): void
    {
        if ($download->job !== null) {
            VideoDownloader::stop($download->job);
            VideoDownloader::forget($download->job);
        }
    }
}
