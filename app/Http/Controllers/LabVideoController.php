<?php

namespace App\Http\Controllers;

use App\Jobs\DownloadVideo;
use App\Models\Lab\VideoDownload;
use App\Support\Outside\RemoteDownload;
use App\Support\Outside\RemoteDownloadFailed;
use App\Support\Video\VideoDownloader;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Http\Response;
use Illuminate\Validation\ValidationException;
use RuntimeException;

/**
 * The Lab's Videos tab (#185): a link to a video's page looked at, then
 * downloaded at the quality chosen into its person's Drive (DownloadVideo,
 * through docker/video). Each person sees their own downloads only.
 */
class LabVideoController extends Controller
{
    /** How many of one's downloads the tab shows, the newest first. */
    private const SHOWN = 20;

    /** One's downloads, newest first, as the tab shows them. */
    public function index(Request $request): JsonResponse
    {
        $downloads = VideoDownload::query()
            ->where('user_id', $request->user()->id)
            ->with('driveFile.folder')
            ->latest('id')
            ->limit(self::SHOWN)
            ->get();

        return response()->json(['downloads' => $downloads->map($this->shown(...))]);
    }

    /** What the video at the link is, and the qualities it comes in. */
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
            'quality' => ['required', 'string', 'regex:'.VideoDownload::QUALITY],
            // What looking at it said, shown while it downloads
            'title' => ['nullable', 'string', 'max:255'],
            'uploader' => ['nullable', 'string', 'max:255'],
            'duration' => ['nullable', 'integer', 'min:0'],
            'picture' => ['nullable', 'url:http,https', 'max:2000'],
        ]);

        $download = new VideoDownload([...$given, 'url' => $url, 'status' => VideoDownload::WAITING]);
        $download->user()->associate($request->user());
        $download->save();

        DownloadVideo::dispatch($download->id);

        return response()->json(['download' => $this->shown($download)], 201);
    }

    /** Stops it where it is; nothing goes into the Drive. */
    public function stop(Request $request, VideoDownload $download): JsonResponse
    {
        $this->own($request, $download);

        if ($download->going()) {
            if ($download->job !== null) {
                VideoDownloader::stop($download->job);
                VideoDownloader::forget($download->job);
            }

            $download->forceFill(['status' => VideoDownload::STOPPED, 'job' => null, 'progress' => null])->save();
        }

        return response()->json(['download' => $this->shown($download)]);
    }

    /** Takes it off the list, stopped first; a file it made stays in the Drive. */
    public function destroy(Request $request, VideoDownload $download): Response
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

    private function own(Request $request, VideoDownload $download): void
    {
        abort_unless($download->user_id === $request->user()->id, 404);
    }

    /**
     * @return array<string, mixed>
     */
    private function shown(VideoDownload $download): array
    {
        $file = $download->driveFile;

        return [
            'ref_id' => $download->ref_id,
            'url' => $download->url,
            'quality' => $download->quality,
            'title' => $download->title,
            'uploader' => $download->uploader,
            'duration' => $download->duration,
            'picture' => $download->picture,
            'status' => $download->status,
            'percent' => $download->percent,
            'stage' => $download->progress['stage'] ?? null,
            'speed' => $download->progress['speed'] ?? null,
            'eta' => $download->progress['eta'] ?? null,
            'error' => $download->error,
            'file' => $file === null ? null : [
                'ref_id' => $file->ref_id,
                'name' => $file->name,
                'size' => $file->size,
                'url' => $file->url(),
                'folder' => $file->folder?->ref_id,
            ],
            'created_at' => $download->created_at?->toIso8601String(),
        ];
    }
}
