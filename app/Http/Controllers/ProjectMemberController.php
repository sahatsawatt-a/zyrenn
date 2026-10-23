<?php

namespace App\Http\Controllers;

use App\Models\Membership;
use App\Models\Project;
use App\Support\Projects\Invitations;
use Illuminate\Http\RedirectResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Gate;
use Illuminate\Support\Str;
use Illuminate\Validation\Rule;
use Illuminate\Validation\ValidationException;
use Inertia\Inertia;

/**
 * Who is in a project and in what role. Owners add, change and remove
 * members; anyone can leave. A project always keeps at least one owner.
 */
class ProjectMemberController extends Controller
{
    /**
     * Ask someone in by their email address: added at once when they have an
     * account, invited when they haven't (#72) -- told either way by the
     * project's invitation workflow, when one is chosen.
     */
    public function store(Request $request, Project $project): RedirectResponse
    {
        Gate::authorize('manageMembers', $project);

        $validated = $request->validate([
            'email' => ['required', 'email', 'max:255'],
            'role' => ['required', Rule::in(Project::ROLES)],
        ]);

        $done = Invitations::invite($project, $validated['email'], $validated['role'], $request->user());

        // What became of it, and the link to send by hand when nothing sent it
        Inertia::flash('invited', [
            'email' => isset($done['added']) ? $done['added']->email : Str::lower(trim($validated['email'])),
            'added' => isset($done['added']),
            'link' => $done['link'],
            'sent' => $done['sent']?->ref_id,
            'unsent' => $done['unsent'],
        ]);
        Inertia::flash('toast', ['type' => 'success', 'message' => isset($done['added'])
            ? __('Added :name.', ['name' => $done['added']->name])
            : __('Invited :email.', ['email' => $validated['email']])]);

        return back();
    }

    /**
     * Change a member's role -- making someone an owner is how a project is
     * handed over.
     */
    public function update(Request $request, Project $project, Membership $membership): RedirectResponse
    {
        Gate::authorize('manageMembers', $project);

        $validated = $request->validate([
            'role' => ['required', Rule::in(Project::ROLES)],
        ]);

        if ($validated['role'] !== Project::OWNER && $project->isLastOwner($membership)) {
            throw ValidationException::withMessages(['role' => __('A project needs an owner. Make someone else an owner first.')]);
        }

        $membership->update($validated);

        return back();
    }

    /**
     * Remove a member, or leave the project yourself.
     */
    public function destroy(Request $request, Project $project, Membership $membership): RedirectResponse
    {
        $leaving = $membership->user_id === $request->user()->id;

        if (! $leaving) {
            Gate::authorize('manageMembers', $project);
        }

        if ($project->isLastOwner($membership)) {
            throw ValidationException::withMessages(['member' => $leaving
                ? __('You are its only owner. Make someone else an owner first, or delete the project.')
                : __('A project needs an owner.')]);
        }

        $membership->delete();

        if ($leaving) {
            Inertia::flash('toast', ['type' => 'success', 'message' => __('You left :name.', ['name' => $project->name])]);

            return to_route('notes.index');
        }

        return back();
    }
}
