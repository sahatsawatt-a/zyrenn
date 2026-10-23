<?php

namespace App\Http\Controllers;

use App\Models\Apps\ProjectType;
use App\Models\Project;
use App\Models\ProjectInvitation;
use App\Models\User;
use App\Models\Workflow\Workflow;
use App\Support\Apps;
use App\Support\Projects\Invitations;
use Illuminate\Http\RedirectResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Gate;
use Illuminate\Validation\Rule;
use Inertia\Inertia;
use Inertia\Response;

/**
 * Making, renaming and deleting projects. What is in one is browsed through
 * the notes, boards, tables and Drive routes, under /p/{project}.
 */
class ProjectController extends Controller
{
    /**
     * Create a project, run by the user who made it, and open it.
     */
    public function store(Request $request): RedirectResponse
    {
        $validated = $request->validate([
            'name' => ['required', 'string', 'max:255'],
            // What kind of project: the apps it starts with, grouped its way
            'type' => ['nullable', 'string', Rule::in(ProjectType::keys())],
        ]);

        $project = Project::start($request->user(), $validated['name'], $validated['type'] ?? ProjectType::GENERAL);

        return to_route('projects.notes.index', $project);
    }

    /**
     * A project opens on its dashboard.
     */
    public function show(Project $project): RedirectResponse
    {
        Gate::authorize('view', $project);

        return to_route('projects.dashboard', $project);
    }

    /**
     * The project's settings: its name, who is in it and in what role, and
     * leaving or deleting it.
     */
    public function edit(Request $request, Project $project): Response
    {
        Gate::authorize('view', $project);

        return Inertia::render('projects/Settings', [
            'settings' => [
                ...$project->only(['ref_id', 'name', 'created_at']),
                'members' => $project->members()->orderBy('name')->get()->map(fn (User $member) => [
                    // The membership's, for changing or ending it
                    'ref_id' => $member->getRelationValue('pivot')?->getAttribute('ref_id'),
                    'name' => $member->name,
                    'email' => $member->email,
                    'role' => $member->getRelationValue('pivot')?->getAttribute('role'),
                    'is_me' => $member->is($request->user()),
                ]),
                // Asked in before they have an account (#72), and what sends it
                'invitations' => $request->user()->can('manageMembers', $project)
                    ? $project->invitations()->open()->get()->map(fn (ProjectInvitation $invitation) => [
                        'ref_id' => $invitation->ref_id,
                        'email' => $invitation->email,
                        'role' => $invitation->role,
                        'expires_at' => $invitation->expires_at,
                        'sent_at' => $invitation->sent_at,
                        'sent_run' => $invitation->sent_run,
                    ])->values()
                    : [],
                'invite_workflow' => $project->inviteWorkflow?->only(['ref_id', 'title']),
                'workflows' => $request->user()->can('manageMembers', $project)
                    // Those that begin "When someone is invited": any other would send nothing
                    ? $project->workflows()->with('publishedVersion')->orderBy('title')->get()
                        ->filter(fn (Workflow $workflow) => $workflow->id === $project->invite_workflow_id || Invitations::canSend($workflow))
                        ->map(fn (Workflow $workflow) => $workflow->only(['ref_id', 'title']))->values()
                    : [],
                'can' => [
                    'apps' => $request->user()->can('contribute', $project),
                    'update' => $request->user()->can('update', $project),
                    'manage_members' => $request->user()->can('manageMembers', $project),
                    'delete' => $request->user()->can('delete', $project),
                ],
            ],
            // Its type and the apps on, beside the types to change it to
            'types' => ProjectType::query()->types()->get()->map(fn (ProjectType $type) => $type->shown())->values(),
            'apps' => ['type' => $project->type, 'on' => Apps::of($project)['on']],
        ]);
    }

    /**
     * Rename the project.
     */
    public function update(Request $request, Project $project): RedirectResponse
    {
        Gate::authorize('update', $project);

        $project->update($request->validate([
            'name' => ['required', 'string', 'max:255'],
        ]));

        return back();
    }

    /**
     * Delete the project with everything in it, for every member.
     */
    public function destroy(Project $project): RedirectResponse
    {
        Gate::authorize('delete', $project);

        $project->delete();

        Inertia::flash('toast', ['type' => 'success', 'message' => __('Project deleted.')]);

        return to_route('notes.index');
    }
}
