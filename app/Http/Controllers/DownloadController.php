<?php

namespace App\Http\Controllers;

use App\Jobs\DownloadFromLink;
use App\Models\Downloads\Download;
use App\Support\Outside\RemoteDownload;
use App\Support\Outside\RemoteDownloadFailed;
use App\Support\Video\VideoDownloader;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Http\Response;
use Illuminate\Validation\ValidationException;
use Inertia\Inertia;
use Inertia\Response as Page;
use RuntimeException;

/**
 * The Downloader app (#185, #199; the Lab's Videos tab before): a link to a
 * video's or a post's page looked at, then downloaded into its person's Drive
 * (DownloadFromLink, through docker/video) -- a video at the quality chosen,
 * with its cover picture when asked, or every photo and video of a post.
 * Each person sees their own downloads only.
 */
class DownloadController extends Controller
{
    /** How many of one's downloads the page shows, the newest first. */
    private const SHOWN = 20;

    public function page(): Page
    {
        return Inertia::render('downloads/Index', ['on' => VideoDownloader::on()]);
    }

    /** One's downloads, newest first, as the page shows them. */
    public function index(Request $request): JsonResponse
    {
        $downloads = Download::query()
            ->where('user_id', $request->user()->id)
            ->with(['driveFile.folder', 'driveFolder'])
            ->latest('id')
            ->limit(self::SHOWN)
            ->get();

        return response()->json(['downloads' => $downloads->map($this->shown(...))]);
    }

    /** What the video at the link is and the qualities it comes in, or the post's pieces. */
    public function look(Request $request): JsonResponse
    {
        $url = $this->publicUrl($request);

        try {
            return response()->json(VideoDownloader::look($url));
        } catch (RuntimeException $e) {
            throw ValidationException::withMessages(['url' => $e->getMessage()]);
        }
    }

    /** Starts downloading it: it goes on without the page. */
    public function store(Request $request): JsonResponse
    {
        abort_unless(VideoDownloader::on(), 422, 'The video downloader isn’t set up on this machine.');

        $url = $this->publicUrl($request);
        $given = $request->validate([
            'quality' => ['required', 'string', 'regex:'.Download::QUALITY],
            'cover' => ['sometimes', 'boolean'],
            // What looking at it said, shown while it downloads
            'title' => ['nullable', 'string', 'max:255'],
            'uploader' => ['nullable', 'string', 'max:255'],
            'duration' => ['nullable', 'integer', 'min:0'],
            'picture' => ['nullable', 'url:http,https', 'max:2000'],
        ]);

        // A cover is a video's: not of sound alone, nor of a post (its photos are its own)
        $cover = (bool) ($given['cover'] ?? false) && ! in_array($given['quality'], ['audio', Download::POST], true);
        $download = new Download([...$given, 'cover' => $cover, 'url' => $url, 'status' => Download::WAITING]);
        $download->user()->associate($request->user());
        $download->save();

        DownloadFromLink::dispatch($download->id);

        return response()->json(['download' => $this->shown($download)], 201);
    }

    /** Stops it where it is; nothing goes into the Drive. */
    public function stop(Request $request, Download $download): JsonResponse
    {
        $this->own($request, $download);

        if ($download->going()) {
            if ($download->job !== null) {
                VideoDownloader::stop($download->job);
                VideoDownloader::forget($download->job);
            }

            $download->forceFill(['status' => Download::STOPPED, 'job' => null, 'progress' => null])->save();
        }

        return response()->json(['download' => $this->shown($download)]);
    }

    /** Takes it off the list, stopped first; a file it made stays in the Drive. */
    public function destroy(Request $request, Download $download): Response
    {
        $this->own($request, $download);

        if ($download->going() && $download->job !== null) {
            VideoDownloader::stop($download->job);
            VideoDownloader::forget($download->job);
        }

        $download->delete();

        return response()->noContent();
    }

    private function publicUrl(Request $request): string
    {
        $url = trim((string) $request->validate([
            'url' => ['required', 'string', 'max:2000'],
        ])['url']);

        try {
            RemoteDownload::publicTarget($url);
        } catch (RemoteDownloadFailed $e) {
            throw ValidationException::withMessages(['url' => $e->getMessage()]);
        }

        return $url;
    }

    private function own(Request $request, Download $download): void
    {
        abort_unless($download->user_id === $request->user()->id, 404);
    }

    /**
     * @return array<string, mixed>
     */
    private function shown(Download $download): array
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
}
