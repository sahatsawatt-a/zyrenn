<?php

namespace App\Mcp\Tools\Planner;

use App\Mcp\Tools\PostTool;
use App\Models\Planner\Post;
use Illuminate\Contracts\JsonSchema\JsonSchema;
use Laravel\Mcp\Request;
use Laravel\Mcp\Response;
use Laravel\Mcp\ResponseFactory;
use Laravel\Mcp\Server\Attributes\Description;
use Laravel\Mcp\Server\Tools\Annotations\IsReadOnly;

#[IsReadOnly]
#[Description('List a project\'s planned posts for social media, as its Planner has them, by when each goes: its words, pictures, a version for each platform (facebook, instagram, threads, linkedin: on or off, and its own words -- empty for the post\'s), status ("draft", "approved", "scheduled", "publishing", "posted", "failed"), how it went on each platform once published, and what stands in the way on each platform it goes to. "from" and "to" narrow it to a stretch of days, "status" to one.')]
class ListPosts extends PostTool
{
    /** The most posts one call gives. */
    private const MOST = 100;

    protected function arguments(JsonSchema $schema): array
    {
        return [
            'from' => $schema->string()->max(40)->description('Only those going on or after this day or time, e.g. "2026-12-01".'),
            'to' => $schema->string()->max(40)->description('Only those going on or before this day, e.g. "2026-12-31".'),
            'status' => $schema->string()->enum(Post::STATUSES)->description('Only those this far along.'),
        ];
    }

    public function handle(Request $request): ResponseFactory
    {
        $project = $this->targetProject($request);
        $validated = $request->validate([
            'from' => ['sometimes', 'date'],
            'to' => ['sometimes', 'date'],
            'status' => ['sometimes', 'in:'.implode(',', Post::STATUSES)],
        ]);

        $posts = $project->posts()
            ->when(isset($validated['from']), fn ($query) => $query->where('at', '>=', $validated['from']))
            ->when(isset($validated['to']), fn ($query) => $query->where('at', '<=', now()->parse($validated['to'])->endOfDay()))
            ->when(isset($validated['status']), fn ($query) => $query->where('status', $validated['status']))
            ->orderBy('at')
            ->limit(self::MOST + 1)
            ->get();

        return Response::structured([
            'posts' => $posts->take(self::MOST)->map(fn (Post $post) => $this->described($post->setRelation('project', $project)))->values()->all(),
            ...$posts->count() > self::MOST ? ['more' => 'More than '.self::MOST.': narrow it with "from" and "to".'] : [],
        ]);
    }
}
