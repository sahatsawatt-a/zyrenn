<?php

namespace App\Mcp\Tools\Drive;

use App\Mcp\Tools\DownloadTool;
use App\Support\Video\Downloads;
use App\Support\Video\VideoDownloader;
use Illuminate\Contracts\JsonSchema\JsonSchema;
use Laravel\Mcp\Request;
use Laravel\Mcp\Response;
use Laravel\Mcp\ResponseFactory;
use Laravel\Mcp\Server\Attributes\Description;
use Laravel\Mcp\Server\Tools\Annotations\IsReadOnly;
use RuntimeException;

#[IsReadOnly]
#[Description(<<<'TEXT'
What a link to a video's or a post's page holds (YouTube, TikTok, Instagram, Facebook, X, Lemon8 and
many other sites), before download-link downloads it: a "video" with its length and the qualities it
comes in, each with about how many bytes (null when the site doesn't say), or a "post" with how many
photos and videos. Nothing is downloaded. What needs signing in to see can't be read.
TEXT)]
class LookAtLink extends DownloadTool
{
    protected function arguments(JsonSchema $schema): array
    {
        return [
            'url' => $schema->string()->max(2000)->description('The link to its page.')->required(),
        ];
    }

    public function handle(Request $request): Response|ResponseFactory
    {
        $this->targetUser($request);
        $url = Downloads::publicUrl($request->validate(['url' => ['required', 'string', 'max:2000']])['url']);

        try {
            $seen = VideoDownloader::look($url);
        } catch (RuntimeException $e) {
            return Response::error($e->getMessage());
        }

        $about = array_filter(array_intersect_key($seen, array_flip(['kind', 'title', 'uploader', 'site', 'picture'])), fn ($value) => $value !== null);

        if ($seen['kind'] === 'post') {
            $kinds = array_count_values(array_column($seen['items'] ?? [], 'kind'));

            return Response::structured([...$about, 'photos' => $kinds['photo'] ?? 0, 'videos' => $kinds['video'] ?? 0]);
        }

        return Response::structured([
            ...$about,
            'seconds' => $seen['duration'],
            'qualities' => array_map(fn (int|string $quality) => [
                'quality' => (string) $quality,
                'bytes' => $seen['sizes'][$quality] ?? null,
            ], [...$seen['heights'], 'audio']),
        ]);
    }
}
