<?php

namespace App\Mcp\Tools;

use App\Models\Planner\Post;
use App\Models\Project;
use Illuminate\Contracts\JsonSchema\JsonSchema;
use Illuminate\JsonSchema\Types\Type;
use Illuminate\Validation\ValidationException;
use Laravel\Mcp\Request;

/**
 * Base for the Planner's tools (#198). Planned posts are a project's alone,
 * so every call names its project: any member reads them, its owners and
 * editors plan and change them.
 */
abstract class PostTool extends UserTool
{
    /**
     * @return array<string, Type>
     */
    public function schema(JsonSchema $schema): array
    {
        return [
            ...parent::schema($schema),
            'project' => $schema->string()->max(255)->description('The project whose Planner it is, by ref_id or name (see list-projects).')->required(),
        ];
    }

    /** The project the call names. $changes when it plans or changes a post. */
    protected function targetProject(Request $request, bool $changes = false): Project
    {
        return $this->projectCalled($request, 'Planned posts', $changes ? 'can plan posts' : null);
    }

    protected function postOf(Project $project, string $ref): Post
    {
        return $project->posts()->where('ref_id', $ref)->first()
            ?? throw ValidationException::withMessages(['post' => "\"{$project->name}\" has no post \"{$ref}\". See list-posts."]);
    }

    /**
     * A post as the tools give it: as the Planner shows it, what stands in
     * the way on each platform it goes to, and where to see it.
     *
     * @return array<string, mixed>
     */
    protected function described(Post $post): array
    {
        return [
            ...$post->card(),
            'problems' => (object) $post->problems(),
            'url' => route('projects.planner.index', $post->project).'?post='.$post->ref_id,
        ];
    }
}
