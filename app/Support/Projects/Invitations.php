<?php

namespace App\Support\Projects;

use App\Models\Project;
use App\Models\ProjectInvitation;
use App\Models\User;
use App\Models\Workflow\Workflow;
use App\Models\Workflow\WorkflowRun;
use App\Support\Workflow\Engine;
use Illuminate\Support\Carbon;
use Illuminate\Support\Str;
use Illuminate\Validation\ValidationException;
use Throwable;

/**
 * Asking someone into a project (#72), however it is asked -- the Members
 * page or MCP. Someone with an account is added at once; anyone else gets an
 * invitation, a link that joins them once they have one -- signing up with
 * the address, or signing in with it -- and runs out after a week.
 *
 * Either way the project's invitation workflow, when one is chosen, is run
 * to tell them: a workflow beginning "When someone is invited", given what
 * to say (kind "invitation" or "added", email, name, role and role_label,
 * project, project_ref and project_url, invited_by and inviter_email, link,
 * expires_at and expires_on). The app sends no mail itself.
 */
final class Invitations
{
    /** What the chosen workflow is started by. */
    public const TRIGGER = 'invited';

    /**
     * Whether a workflow begins "When someone is invited" -- its draft or
     * what is published -- so it is one that could send them.
     */
    public static function canSend(Workflow $workflow): bool
    {
        $begins = fn (array $definition) => in_array('trigger.'.self::TRIGGER, array_column($definition['nodes'] ?? [], 'type'), true);

        return $begins($workflow->draft()) || $begins($workflow->publishedVersion->definition ?? []);
    }

    /**
     * Ask someone in.
     *
     * @return array{added?: User, invitation?: ProjectInvitation, link: string, sent: WorkflowRun|null, unsent: string|null}
     *
     * @throws ValidationException when they are in the project already
     */
    public static function invite(Project $project, string $email, string $role, User $by): array
    {
        $email = Str::lower(trim($email));
        $user = User::query()->whereRaw('lower(email) = ?', [$email])->first();

        if ($user !== null) {
            if ($project->roleOf($user) !== null) {
                throw ValidationException::withMessages(['email' => __(':name is already in the project.', ['name' => $user->name])]);
            }

            $project->members()->attach($user, ['role' => $role]);
            // An invitation they had is spent: they are in
            $project->invitations()->where('email', $email)->delete();

            $link = route('projects.show', $project);
            [$sent, $unsent] = self::tell($project, [
                'kind' => 'added',
                'email' => $user->email,
                'name' => $user->name,
                'role' => $role,
                'link' => $link,
                'expires_at' => null,
            ], $by);

            return ['added' => $user, 'link' => $link, 'sent' => $sent, 'unsent' => $unsent];
        }

        $invitation = $project->invitations()->firstOrNew(['email' => $email]);
        $invitation->fill(['role' => $role, 'invited_by' => $by->id]);

        return ['invitation' => $invitation, ...self::send($invitation, $by)];
    }

    /**
     * An invitation sent again -- a new link, good for another week; the
     * one before stops working.
     *
     * @return array{link: string, sent: WorkflowRun|null, unsent: string|null}
     */
    public static function send(ProjectInvitation $invitation, User $by): array
    {
        $secret = Str::random(40);
        $invitation->fill([
            'token' => hash('sha256', $secret),
            'expires_at' => now()->addDays(ProjectInvitation::DAYS),
            'sent_at' => null,
            'sent_run' => null,
        ])->save();

        $link = route('invitations.show', $secret);
        [$sent, $unsent] = self::tell($invitation->project, [
            'kind' => 'invitation',
            'email' => $invitation->email,
            'name' => null,
            'role' => $invitation->role,
            'link' => $link,
            'expires_at' => $invitation->expires_at->toIso8601String(),
        ], $by);

        if ($sent !== null) {
            $invitation->forceFill(['sent_at' => now(), 'sent_run' => $sent->ref_id])->save();
        }

        return ['link' => $link, 'sent' => $sent, 'unsent' => $unsent];
    }

    /** The open invitation a link's secret is for. */
    public static function find(string $secret): ?ProjectInvitation
    {
        return ProjectInvitation::query()->open()->where('token', hash('sha256', $secret))->first();
    }

    /**
     * The person joins the project the link asked them into -- when it is
     * still open and for their address. Their address is then known to be
     * theirs: the link reached it. Answers the project, or null.
     */
    public static function accept(string $secret, User $user): ?Project
    {
        $invitation = self::find($secret);

        if ($invitation === null || Str::lower($invitation->email) !== Str::lower($user->email)) {
            return null;
        }

        $project = $invitation->project;

        if ($project->roleOf($user) === null) {
            $project->members()->attach($user, ['role' => $invitation->role]);
        }

        $invitation->forceFill(['accepted_at' => now(), 'accepted_by' => $user->id])->save();

        if (! $user->hasVerifiedEmail()) {
            $user->markEmailAsVerified();
        }

        return $project;
    }

    /**
     * The project's invitation workflow run to tell them, when one is
     * chosen and published: the run, or why nothing was sent.
     *
     * @param  array<string, mixed>  $what
     * @return array{0: WorkflowRun|null, 1: string|null}
     */
    private static function tell(Project $project, array $what, User $by): array
    {
        $workflow = $project->inviteWorkflow;

        if ($workflow === null) {
            return [null, __('No workflow sends invitations yet: copy the link and send it yourself.')];
        }

        $version = $workflow->publishedVersion;

        if ($version === null || ! in_array('trigger.'.self::TRIGGER, array_column($version->definition['nodes'] ?? [], 'type'), true)) {
            return [null, __('":title" isn\'t published with "When someone is invited", so nothing was sent: copy the link and send it yourself.', ['title' => $workflow->title])];
        }

        try {
            return [Engine::start($workflow, $version, $by, self::TRIGGER, null, [
                ...$what,
                // As an email says it: "25 October 2026", "Editor"
                'expires_on' => is_string($what['expires_at'] ?? null)
                    ? Carbon::parse($what['expires_at'])->translatedFormat('j F Y')
                    : null,
                'role_label' => ucfirst((string) $what['role']),
                'project' => $project->name,
                'project_ref' => $project->ref_id,
                'project_url' => route('projects.show', $project),
                'invited_by' => $by->name,
                'inviter_email' => $by->email,
            ]), null];
        } catch (Throwable $problem) {
            report($problem);

            return [null, __('":title" couldn\'t be started: copy the link and send it yourself.', ['title' => $workflow->title])];
        }
    }
}
