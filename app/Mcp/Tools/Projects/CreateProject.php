<?php

namespace App\Mcp\Tools\Projects;

use App\Mcp\Tools\UserTool;
use App\Models\Apps\ProjectType;
use App\Models\Project;
use Illuminate\Contracts\JsonSchema\JsonSchema;
use Illuminate\Validation\Rule;
use Laravel\Mcp\Request;
use Laravel\Mcp\Response;
use Laravel\Mcp\ResponseFactory;
use Laravel\Mcp\Server\Attributes\Description;

#[Description('Start a project: a shared space with notes, boards, tables and a Drive of its own, with the user as its owner. Its "type" says which apps it shows in the app, grouped its own way (others are switched on in its settings; every tool here works whatever is shown). Pass its ref_id or name as "project" to any other tool to work in it. Others are added to it from its settings page in the app.')]
class CreateProject extends UserTool
{
    protected function arguments(JsonSchema $schema): array
    {
        return [
            'name' => $schema->string()->max(255)->description('The project\'s name.')->required(),
            'type' => $schema->string()->enum(ProjectType::query()->types()->pluck('key')->all())->description('What kind of project, by key: '.ProjectType::query()->types()->get()->map(fn (ProjectType $type) => "{$type->key} ({$type->name})")->join(', ').'. Left out, general: every app.'),
        ];
    }

    public function handle(Request $request): ResponseFactory
    {
        $user = $this->targetUser($request);

        $validated = $request->validate([
            'name' => ['required', 'string', 'max:255'],
            'type' => ['nullable', 'string', Rule::in(ProjectType::keys())],
        ]);

        $project = Project::start($user, $validated['name'], $validated['type'] ?? ProjectType::GENERAL);

        return Response::structured([
            'ref_id' => $project->ref_id,
            'name' => $project->name,
            'type' => $project->type,
            'role' => Project::OWNER,
            'url' => route('projects.show', $project),
        ]);
    }
}
