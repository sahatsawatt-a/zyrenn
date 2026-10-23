<?php

namespace App\Http\Controllers;

use App\Models\Project;
use App\Models\ProjectInvitation;
use App\Models\User;
use App\Support\Projects\Invitations;
use App\Support\Projects\InvitationWorkflow;
use Illuminate\Http\RedirectResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Gate;
use Illuminate\Support\Str;
use Illuminate\Validation\Rule;
use Illuminate\Validation\ValidationException;
use Inertia\Inertia;
use Inertia\Response;

/**
 * Invitations to a project for people without an account yet (#72): sent
 * again, taken back, the workflow that sends them chosen -- and the link
 * itself, which takes whoever opens it to sign up or sign in with the
 * address it was for, and into the project.
 */
class ProjectInvitationController extends Controller
{
    /** A new link, good for another week, sent again; the old one stops working. */
    public function resend(Request $request, Project $project, ProjectInvitation $invitation): RedirectResponse
    {
        Gate::authorize('manageMembers', $project);

        $done = Invitations::send($invitation, $request->user());

        Inertia::flash('invited', [
            'email' => $invitation->email,
            'added' => false,
            'link' => $done['link'],
            'sent' => $done['sent']?->ref_id,
            'unsent' => $done['unsent'],
        ]);
        Inertia::flash('toast', ['type' => 'success', 'message' => __('Sent again to :email.', ['email' => $invitation->email])]);

        return back();
    }

    /** Taken back: its link stops working. */
    public function destroy(Project $project, ProjectInvitation $invitation): RedirectResponse
    {
        Gate::authorize('manageMembers', $project);

        $invitation->delete();

        return back();
    }

    /** Which of the project's workflows sends its invitations; none, to send them by hand. */
    public function workflow(Request $request, Project $project): RedirectResponse
    {
        Gate::authorize('manageMembers', $project);

        $validated = $request->validate([
            'workflow' => ['nullable', 'string', Rule::exists('workflows', 'ref_id')->where('project_id', $project->id)],
        ]);

        $workflow = $validated['workflow'] === null ? null : $project->workflows()->where('ref_id', $validated['workflow'])->first();

        if ($workflow !== null && ! Invitations::canSend($workflow)) {
            throw ValidationException::withMessages(['workflow' => __('":title" doesn\'t begin "When someone is invited", so it would send nothing.', ['title' => $workflow->title])]);
        }

        $project->forceFill(['invite_workflow_id' => $workflow?->id])->save();

        return back();
    }

    /** A workflow to start from, made in the project and chosen: it emails the invitation. */
    public function sample(Request $request, Project $project): RedirectResponse
    {
        Gate::authorize('manageMembers', $project);
        Gate::authorize('contribute', $project);

        $workflow = InvitationWorkflow::make($project, $request->user());
        $project->forceFill(['invite_workflow_id' => $workflow->id])->save();

        Inertia::flash('toast', ['type' => 'success', 'message' => __('Made ":title": choose its email connection, then publish it.', ['title' => $workflow->title])]);

        return back();
    }

    /**
     * The link. Signed in with its address: into the project. Signed out:
     * to sign up -- or sign in, when the address has an account -- with it
     * filled in, the link kept to join them once they have.
     */
    public function show(Request $request, string $token): RedirectResponse|Response
    {
        $invitation = Invitations::find($token);

        if ($invitation === null) {
            return Inertia::render('auth/Invitation', ['state' => 'gone']);
        }

        $user = $request->user();

        if ($user !== null) {
            $project = Invitations::accept($token, $user);

            if ($project !== null) {
                Inertia::flash('toast', ['type' => 'success', 'message' => __('You joined :project.', ['project' => $project->name])]);

                return redirect()->route('projects.show', $project);
            }

            return Inertia::render('auth/Invitation', [
                'state' => 'other',
                'email' => $invitation->email,
                'signedInAs' => $user->email,
                'project' => $invitation->project->name,
            ]);
        }

        $request->session()->put('invitation', $token);
        $request->session()->put('url.intended', route('projects.show', $invitation->project));
        $has = User::query()->whereRaw('lower(email) = ?', [Str::lower($invitation->email)])->exists();

        return redirect()->route($has ? 'login' : 'register', ['email' => $invitation->email]);
    }
}
