<?php

namespace Tests\Feature;

use App\Mcp\Servers\UserServer;
use App\Mcp\Tools\Projects\InviteToProject;
use App\Models\Project;
use App\Models\ProjectInvitation;
use App\Models\User;
use App\Models\Workflow\Workflow;
use App\Models\Workflow\WorkflowRun;
use App\Support\Projects\InvitationWorkflow;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Http;
use Tests\TestCase;

/**
 * Asking people into a project who have no account yet (#72): an invitation
 * with a link that joins them once they sign up or in with its address, and
 * the project's own workflow to tell them -- the app sends no mail itself.
 */
class ProjectInvitationTest extends TestCase
{
    use RefreshDatabase;

    private User $owner;

    private Project $project;

    protected function setUp(): void
    {
        parent::setUp();
        $this->withoutVite();

        config(['queue.default' => 'database']);
        Http::preventStrayRequests();
        $this->owner = User::factory()->create(['name' => 'Ada']);
        $this->project = Project::start($this->owner, 'Course');
    }

    /** Asked in through the Members page, and what it flashed back. */
    private function invite(string $email, string $role = Project::EDITOR): array
    {
        $response = $this->actingAs($this->owner)
            ->post(route('projects.members.store', $this->project), ['email' => $email, 'role' => $role])
            ->assertSessionHasNoErrors();

        return session('inertia.flash_data')['invited'] ?? $response->getSession()->get('inertia.flash_data.invited') ?? [];
    }

    /** The project's invitation workflow: "When someone is invited", then set data -- published. */
    private function sender(): Workflow
    {
        $node = fn (string $key, string $type, array $config = []) => ['id' => $key, 'key' => $key, 'type' => $type, 'position' => ['x' => 0, 'y' => 0], 'config' => $config];
        $workflow = Workflow::factory()->forProject($this->project, $this->owner)->steps([
            $node('invited', 'trigger.invited'),
            $node('say', 'data.set', ['fields' => [['name' => 'to', 'value' => '{{ trigger.email }}']]]),
        ], [['id' => 'invited.out.say', 'source' => 'invited', 'sourceHandle' => 'out', 'target' => 'say']])->create();
        $this->actingAs($this->owner)->postJson(route('workflows.publish', $workflow), ['revision' => $workflow->revision])->assertOk();
        $this->actingAs($this->owner)->put(route('projects.invitations.workflow', $this->project), ['workflow' => $workflow->ref_id])->assertSessionHasNoErrors();

        return $workflow->fresh();
    }

    /** The secret in a link. */
    private function secret(string $link): string
    {
        return basename(parse_url($link, PHP_URL_PATH));
    }

    public function test_someone_without_an_account_is_invited_with_a_link_to_send_by_hand()
    {
        $invited = $this->invite('Bo@Example.com', Project::VIEWER);

        $invitation = $this->project->invitations()->sole();
        $this->assertSame(['bo@example.com', Project::VIEWER, $this->owner->id], [$invitation->email, $invitation->role, $invitation->invited_by]);
        $this->assertTrue($invitation->expires_at->between(now()->addDays(6), now()->addDays(8)));
        $this->assertNull($invitation->sent_at);
        // Kept only as its hash: the link holds the secret
        $this->assertSame(hash('sha256', $this->secret($invited['link'])), $invitation->token);
        $this->assertFalse($invited['added']);
        $this->assertNull($invited['sent']);
        $this->assertStringContainsString('copy the link', $invited['unsent']);

        $this->actingAs($this->owner)->get(route('projects.edit', $this->project))
            ->assertInertia(fn ($page) => $page->where('settings.invitations.0.email', 'bo@example.com'));
    }

    public function test_the_projects_workflow_is_run_to_tell_them_either_way()
    {
        $this->sender();
        $member = User::factory()->create(['email' => 'cy@example.com', 'name' => 'Cy']);

        $invited = $this->invite('bo@example.com');
        $added = $this->invite('cy@example.com', Project::VIEWER);
        $this->work();

        $runs = WorkflowRun::query()->orderBy('id')->get();
        $this->assertCount(2, $runs);
        $this->assertSame([$runs[0]->ref_id, $runs[1]->ref_id], [$invited['sent'], $added['sent']]);
        $this->assertSame($runs[0]->ref_id, $this->project->invitations()->sole()->sent_run);
        $this->assertEquals(
            ['kind' => 'invitation', 'email' => 'bo@example.com', 'name' => null, 'role' => Project::EDITOR, 'project' => 'Course', 'project_ref' => $this->project->ref_id, 'invited_by' => 'Ada', 'link' => $invited['link']],
            array_intersect_key($runs[0]->trigger_data, array_flip(['kind', 'email', 'name', 'role', 'project', 'project_ref', 'invited_by', 'link'])),
        );
        $this->assertNotNull($runs[0]->trigger_data['expires_at']);
        // Written for an email
        $this->assertSame(now()->addDays(7)->translatedFormat('j F Y'), $runs[0]->trigger_data['expires_on']);
        $this->assertSame(['Editor', $this->owner->email, route('projects.show', $this->project)], [$runs[0]->trigger_data['role_label'], $runs[0]->trigger_data['inviter_email'], $runs[0]->trigger_data['project_url']]);
        $this->assertNull($runs[1]->trigger_data['expires_on']);
        $this->assertSame('Viewer', $runs[1]->trigger_data['role_label']);
        $this->assertSame(['added', 'cy@example.com', 'Cy', Project::VIEWER], [$runs[1]->trigger_data['kind'], $runs[1]->trigger_data['email'], $runs[1]->trigger_data['name'], $runs[1]->trigger_data['role']]);
        $this->assertSame(route('projects.show', $this->project), $runs[1]->trigger_data['link']);
        $this->assertSame(Project::VIEWER, $this->project->roleOf($member));
    }

    public function test_an_unpublished_workflow_sends_nothing_and_says_so()
    {
        $draft = Workflow::factory()->forProject($this->project, $this->owner)->steps([
            ['id' => 'invited', 'key' => 'invited', 'type' => 'trigger.invited', 'position' => ['x' => 0, 'y' => 0], 'config' => []],
        ])->create(['title' => 'Mail them']);
        $this->actingAs($this->owner)->put(route('projects.invitations.workflow', $this->project), ['workflow' => $draft->ref_id])->assertSessionHasNoErrors();

        $invited = $this->invite('bo@example.com');

        $this->assertNull($invited['sent']);
        $this->assertStringContainsString('"Mail them" isn\'t published', $invited['unsent']);
        $this->assertSame(0, WorkflowRun::count());
    }

    public function test_signing_up_from_the_link_joins_the_project_and_the_link_is_spent()
    {
        $link = $this->invite('bo@example.com', Project::VIEWER)['link'];
        $this->app['auth']->forgetGuards();
        $this->flushSession();

        // Signed out: to sign up, with the address filled in
        $this->get($link)->assertRedirect(route('register', ['email' => 'bo@example.com']));
        $this->get(route('register'))
            ->assertInertia(fn ($page) => $page->where('email', 'bo@example.com')->where('invitation.project', 'Course'));

        $this->post(route('register.store'), [
            'name' => 'Bo', 'email' => 'bo@example.com', 'password' => 'a-long-password-1', 'password_confirmation' => 'a-long-password-1',
        ])->assertRedirect(route('projects.show', $this->project));

        $bo = User::query()->where('email', 'bo@example.com')->sole();
        $this->assertSame(Project::VIEWER, $this->project->roleOf($bo));
        // The link reached the address: it is theirs
        $this->assertTrue($bo->hasVerifiedEmail());
        $this->assertNotNull($this->project->invitations()->sole()->accepted_at);

        // Once only
        $this->get($link)->assertInertia(fn ($page) => $page->component('auth/Invitation')->where('state', 'gone'));
    }

    public function test_someone_with_an_account_signs_in_from_the_link_and_joins()
    {
        $link = $this->invite('bo@example.com')['link'];
        // They made an account some other way meanwhile
        $bo = User::factory()->create(['email' => 'bo@example.com', 'password' => 'a-long-password-1']);
        $this->app['auth']->forgetGuards();
        $this->flushSession();

        $this->get($link)->assertRedirect(route('login', ['email' => 'bo@example.com']));
        $this->post(route('login.store'), ['email' => 'bo@example.com', 'password' => 'a-long-password-1'])
            ->assertRedirect(route('projects.show', $this->project));

        $this->assertSame(Project::EDITOR, $this->project->roleOf($bo));
    }

    public function test_signed_in_with_another_address_the_link_says_so_and_joins_nobody()
    {
        $link = $this->invite('bo@example.com')['link'];
        $other = User::factory()->create();

        $this->actingAs($other)->get($link)
            ->assertInertia(fn ($page) => $page->component('auth/Invitation')->where('state', 'other')->where('email', 'bo@example.com'));
        $this->assertNull($this->project->roleOf($other));

        // Signed in with it already: straight in
        $bo = User::factory()->create(['email' => 'bo@example.com']);
        $this->actingAs($bo)->get($link)->assertRedirect(route('projects.show', $this->project));
        $this->assertSame(Project::EDITOR, $this->project->roleOf($bo));
    }

    public function test_sent_again_it_has_a_new_link_and_taken_back_it_has_none()
    {
        $first = $this->invite('bo@example.com')['link'];
        $invitation = $this->project->invitations()->sole();
        $this->travel(3)->days();

        $this->actingAs($this->owner)->post(route('projects.invitations.resend', [$this->project, $invitation]))->assertSessionHasNoErrors();
        $second = session('inertia.flash_data')['invited']['link'];

        $this->assertNotSame($first, $second);
        $this->assertTrue($invitation->fresh()->expires_at->gt(now()->addDays(6)));
        $this->actingAs(User::factory()->create(['email' => 'bo@example.com']))->get($first)
            ->assertInertia(fn ($page) => $page->where('state', 'gone'));

        $this->actingAs($this->owner)->delete(route('projects.invitations.destroy', [$this->project, $invitation]));
        $this->assertSame(0, ProjectInvitation::count());
    }

    public function test_a_link_runs_out_after_a_week()
    {
        $link = $this->invite('bo@example.com')['link'];
        $this->travel(8)->days();

        $this->actingAs(User::factory()->create(['email' => 'bo@example.com']))->get($link)
            ->assertInertia(fn ($page) => $page->where('state', 'gone'));
    }

    public function test_only_its_owners_invite_and_choose_the_workflow_and_only_one_of_its_own()
    {
        $editor = User::factory()->create();
        $this->project->members()->attach($editor, ['role' => Project::EDITOR]);
        $elsewhere = Workflow::factory()->for($this->owner)->create();

        $this->actingAs($editor)->post(route('projects.members.store', $this->project), ['email' => 'bo@example.com', 'role' => 'viewer'])->assertForbidden();
        $this->actingAs($this->owner)->put(route('projects.invitations.workflow', $this->project), ['workflow' => $elsewhere->ref_id])->assertSessionHasErrors('workflow');
    }

    public function test_only_workflows_that_begin_when_someone_is_invited_are_offered_or_taken()
    {
        $sender = $this->sender();
        $other = Workflow::factory()->forProject($this->project, $this->owner)->create(['title' => 'Daily status']);

        $this->actingAs($this->owner)->get(route('projects.edit', $this->project))
            ->assertInertia(fn ($page) => $page->where('settings.workflows', [['ref_id' => $sender->ref_id, 'title' => $sender->title]]));

        $this->actingAs($this->owner)->put(route('projects.invitations.workflow', $this->project), ['workflow' => $other->ref_id])->assertSessionHasErrors('workflow');
        $this->assertSame($sender->id, $this->project->fresh()->invite_workflow_id);
    }

    public function test_a_workflow_to_start_from_is_made_and_chosen()
    {
        $this->actingAs($this->owner)->post(route('projects.invitations.sample', $this->project))->assertSessionHasNoErrors();

        $workflow = $this->project->fresh()->inviteWorkflow;
        $this->assertSame(InvitationWorkflow::TITLE, $workflow->title);
        $this->assertSame(['trigger.invited', 'logic.if', 'mail.send', 'mail.send'], array_column($workflow->definition['nodes'], 'type'));
        $this->assertSame('{{ trigger.email }}', $workflow->definition['nodes'][2]['config']['to']);
    }

    public function test_over_mcp_the_same_way()
    {
        UserServer::actingAs($this->owner)
            ->tool(InviteToProject::class, ['project' => 'Course', 'email' => 'bo@example.com', 'role' => 'viewer'])
            ->assertOk()
            ->assertSee('"invited":true')
            ->assertSee('/invitations/');

        $this->assertSame(Project::VIEWER, $this->project->invitations()->sole()->role);

        $viewer = User::factory()->create();
        $this->project->members()->attach($viewer, ['role' => Project::VIEWER]);
        UserServer::actingAs($viewer)
            ->tool(InviteToProject::class, ['project' => 'Course', 'email' => 'cy@example.com'])
            ->assertHasErrors(['Only the owners']);
    }
}
