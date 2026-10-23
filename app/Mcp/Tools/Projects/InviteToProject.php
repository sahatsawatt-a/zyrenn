<?php

namespace App\Mcp\Tools\Projects;

use App\Mcp\Tools\UserTool;
use App\Models\Project;
use App\Support\Projects\Invitations;
use Illuminate\Contracts\JsonSchema\JsonSchema;
use Illuminate\Validation\Rule;
use Illuminate\Validation\ValidationException;
use Laravel\Mcp\Request;
use Laravel\Mcp\Response;
use Laravel\Mcp\ResponseFactory;
use Laravel\Mcp\Server\Attributes\Description;

#[Description(<<<'TEXT'
Ask someone into a project by their email, as its Members page does: someone with an account is added at
once; anyone else gets an invitation, a link that joins them once they sign up (or sign in) with that
address, good for a week. The project's invitation workflow, when one is chosen in its settings, is run to
tell them; otherwise the answer's "link" is to send by hand. Only the project's owners may.
TEXT)]
class InviteToProject extends UserTool
{
    protected function arguments(JsonSchema $schema): array
    {
        return [
            'project' => $schema->string()->max(255)->description('The project, by ref_id or name (see list-projects).')->required(),
            'email' => $schema->string()->max(255)->description('Their email address.')->required(),
            'role' => $schema->string()->enum(Project::ROLES)->description('"owner", "editor" (the default) or "viewer".'),
        ];
    }

    public function handle(Request $request): Response|ResponseFactory
    {
        $validated = $request->validate([
            'email' => ['required', 'email', 'max:255'],
            'role' => ['nullable', Rule::in(Project::ROLES)],
        ]);
        $project = $this->projectCalled($request, 'Members');
        $user = $this->targetUser($request);

        if (! $user->can('manageMembers', $project)) {
            return Response::error("Only the owners of \"{$project->name}\" may ask people in.");
        }

        try {
            $done = Invitations::invite($project, $validated['email'], $validated['role'] ?? Project::EDITOR, $user);
        } catch (ValidationException $refused) {
            return Response::error($refused->getMessage());
        }

        return Response::structured(array_filter([
            'project' => $project->ref_id,
            'email' => isset($done['added']) ? $done['added']->email : strtolower(trim($validated['email'])),
            'added' => isset($done['added']),
            'invited' => ! isset($done['added']),
            'link' => $done['link'],
            'sent_by_run' => $done['sent']?->ref_id,
            'not_sent' => $done['unsent'],
        ], fn ($value) => $value !== null));
    }
}
