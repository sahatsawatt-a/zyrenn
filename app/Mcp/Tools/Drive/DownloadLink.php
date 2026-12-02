<?php

namespace App\Mcp\Tools\Drive;

use App\Mcp\Tools\DownloadTool;
use App\Models\Downloads\Download;
use App\Models\Drive\DriveFile;
use App\Support\Video\Downloads;
use App\Support\Video\VideoDownloader;
use Illuminate\Contracts\JsonSchema\JsonSchema;
use Laravel\Mcp\Request;
use Laravel\Mcp\Response;
use Laravel\Mcp\ResponseFactory;
use Laravel\Mcp\Server\Attributes\Description;
use RuntimeException;

#[Description(<<<'TEXT'
Download what a link's page holds into the user's own Drive, as the Downloader app does: a video into
"Downloads", or every photo and video of a post, at full size, into a folder of its name there. Left
alone, a video comes at the best quality the Drive takes (500 MB a file); look-at-link lists them. It
waits up to "wait" seconds and answers with the file -- its "markdown" is the line for a note -- or, for
a post, the "folder" to list with list-drive. One still going when the time is up goes on by itself:
follow it with get-download. For a link straight to a picture or a file, use upload-file's
"source_url". Only download what the user has the right to keep.
TEXT)]
class DownloadLink extends DownloadTool
{
    protected function arguments(JsonSchema $schema): array
    {
        return [
            'url' => $schema->string()->max(2000)->description('The link to its page.')->required(),
            'quality' => $schema->string()->max(5)->description('For a video: "best", its height at most, such as "720", or "audio" for the sound alone. A post always comes whole.'),
            'cover' => $schema->boolean()->description('true: the picture a video is shown by as well, beside it.'),
            'wait' => $this->waitArgument($schema, 60),
        ];
    }

    public function handle(Request $request): Response|ResponseFactory
    {
        $user = $this->targetUser($request);
        $validated = $request->validate([
            'url' => ['required', 'string', 'max:2000'],
            'quality' => ['nullable', 'string', 'regex:/^(best|audio|[1-9][0-9]{1,3})$/'],
            'cover' => ['nullable', 'boolean'],
            'wait' => ['nullable', 'integer', 'min:0', 'max:'.self::LONGEST_WAIT],
        ], ['quality.regex' => 'The quality is "best", a height such as "720", or "audio".']);
        $url = Downloads::publicUrl($validated['url']);

        try {
            $seen = VideoDownloader::look($url);
        } catch (RuntimeException $e) {
            return Response::error($e->getMessage());
        }

        $quality = $seen['kind'] === 'post' ? Download::POST : ($validated['quality'] ?? self::bestThatFits($seen));

        if ($quality === null) {
            return Response::error('Every quality of it is bigger than the 500 MB the Drive takes. Its sound alone may fit: "quality": "audio".');
        }

        $download = Downloads::start($user, $url, [
            'quality' => $quality,
            'cover' => (bool) ($validated['cover'] ?? false),
            'title' => mb_substr($seen['title'], 0, 255),
            'uploader' => $seen['uploader'] === null ? null : mb_substr($seen['uploader'], 0, 255),
            'duration' => $seen['duration'],
            // Longer than is kept: left out rather than cut short
            'picture' => mb_strlen((string) $seen['picture']) > 2000 ? null : $seen['picture'],
        ]);

        return Response::structured($this->told($this->waited($download, $validated['wait'] ?? 60)));
    }

    /**
     * The best there is, or the highest the Drive takes when that is known to
     * be too big; null when none fits.
     *
     * @param  array{heights: list<int>, sizes: array<int|string, int|null>}  $seen
     */
    private static function bestThatFits(array $seen): ?string
    {
        $heights = $seen['heights'];
        rsort($heights);

        foreach ($heights as $at => $height) {
            if (($seen['sizes'][$height] ?? 0) <= DriveFile::MAX_KB * 1024) {
                return $at === 0 ? 'best' : (string) $height;
            }
        }

        return $heights === [] ? 'best' : null;
    }
}
