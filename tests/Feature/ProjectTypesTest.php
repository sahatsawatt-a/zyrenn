<?php

namespace Tests\Feature;

use App\Mcp\Servers\UserServer;
use App\Mcp\Tools\Projects\CreateProject;
use App\Mcp\Tools\Projects\ListProjects;
use App\Models\Apps\ProjectType;
use App\Models\Project;
use App\Models\User;
use App\Support\Apps;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Testing\Fluent\AssertableJson;
use Inertia\Testing\AssertableInertia as Assert;
use Tests\TestCase;

/**
 * Project types and the apps a space shows: the templates the app starts
 * with, the sidebar worked out from a project's type and its own switches
 * (or a person's own layout and theirs), changing them, new projects of a
 * type, app admins keeping the types, and MCP.
 */
class ProjectTypesTest extends TestCase
{
    use RefreshDatabase;

    private User $owner;

    protected function setUp(): void
    {
        parent::setUp();
        $this->withoutVite();

        $this->owner = User::factory()->create();
    }

    private function project(string $type = ProjectType::GENERAL): Project
    {
        return Project::start($this->owner, 'Shop', $type);
    }

    private function member(Project $project, string $role): User
    {
        $user = User::factory()->create();
        $project->members()->attach($user, ['role' => $role]);

        return $user;
    }

    /** @return list<string> */
    private function shown(array $sidebar): array
    {
        return array_merge([], ...array_column($sidebar['groups'], 'apps'));
    }

    public function test_the_six_templates_and_the_personal_layout_are_there_every_app_in_a_group()
    {
        $this->assertSame(
            ['software', 'customer-service', 'hardware', 'travel', 'study', 'general'],
            ProjectType::query()->types()->pluck('key')->all(),
        );

        foreach (ProjectType::query()->get() as $type) {
            $placed = Apps::placed($type->groups);
            $expected = $type->personal
                ? array_keys(array_filter(Apps::REGISTRY, fn (bool $projectOnly) => ! $projectOnly))
                : Apps::keys();

            $this->assertEqualsCanonicalizing($expected, $placed, "{$type->key} places every app");
            $this->assertNull(Apps::unplaced($type->groups, $type->on), "{$type->key} has only placed apps on");
        }

        $software = ProjectType::query()->where('key', 'software')->firstOrFail();
        $this->assertSame(['Gather', 'Design', 'Build', 'Check', 'Places', 'Automate'], array_column($software->groups, 'title'));
        $this->assertNotContains('maps', $software->on);
    }

    public function test_a_projects_sidebar_shows_its_types_groups_with_only_the_apps_on()
    {
        $project = $this->project('software');
        $sidebar = Apps::sidebar($this->owner, $project);

        $this->assertSame(['key' => 'software', 'name' => 'Software'], $sidebar['type']);
        $this->assertTrue($sidebar['more']);
        // Places and Automate have nothing on: left out
        $this->assertSame(['Gather', 'Design', 'Build', 'Check'], array_column($sidebar['groups'], 'title'));
        $this->assertSame(['inbox', 'planner', 'chat', 'product'], $sidebar['groups'][0]['apps']);
        $this->assertNotContains('maps', $this->shown($sidebar));

        // A viewer reads it, and may not switch more on
        $this->assertFalse(Apps::sidebar($this->member($project, Project::VIEWER), $project)['more']);

        // ...and it is the shared prop of a page in the project
        $this->actingAs($this->owner)->get(route('projects.edit', $project))
            ->assertInertia(fn (Assert $page) => $page
                ->where('sidebar.type.key', 'software')
                ->where('sidebar.groups.0.title', 'Gather'));
    }

    public function test_a_persons_own_space_has_no_project_only_apps_and_their_own_switches()
    {
        $sidebar = Apps::sidebar($this->owner, null);

        $this->assertNull($sidebar['type']);
        $this->assertTrue($sidebar['more']);
        foreach (['inbox', 'product', 'tickets', 'prototypes'] as $projectOnly) {
            $this->assertNotContains($projectOnly, $this->shown($sidebar));
        }
        $this->assertContains('browser_checks', $this->shown($sidebar));

        $this->actingAs($this->owner)->patch(route('apps.update'), ['apps' => ['maps' => false, 'trips' => false]])->assertSessionHasNoErrors();
        $sidebar = Apps::sidebar($this->owner->refresh(), null);
        $this->assertNotContains('maps', $this->shown($sidebar));
        $this->assertNotContains('Places', array_column($sidebar['groups'], 'title'));

        // An app that is a project's alone is not one's own to switch
        $this->actingAs($this->owner)->patch(route('apps.update'), ['apps' => ['tickets' => true]])->assertStatus(422);

        $this->actingAs($this->owner)->get(route('apps.edit'))
            ->assertInertia(fn (Assert $page) => $page->component('settings/Apps')->where('on', fn ($on) => ! collect($on)->contains('maps')));
    }

    public function test_owners_and_editors_switch_a_projects_apps_and_a_new_type_only_switches_apps_on()
    {
        $project = $this->project('software');
        $editor = $this->member($project, Project::EDITOR);
        $viewer = $this->member($project, Project::VIEWER);

        $this->actingAs($viewer)->patch(route('projects.apps.update', $project), ['apps' => ['maps' => true]])->assertForbidden();

        $this->actingAs($editor)->patch(route('projects.apps.update', $project), ['apps' => ['maps' => true, 'inbox' => false]])->assertSessionHasNoErrors();
        $this->assertTrue(Apps::enabled($project->refresh(), 'maps'));
        $this->assertFalse(Apps::enabled($project, 'inbox'));

        // To Travel: Software's prototypes and tickets stay on though Travel has them off
        $this->actingAs($editor)->patch(route('projects.apps.update', $project), ['type' => 'travel'])->assertSessionHasNoErrors();
        $project->refresh();
        $this->assertSame('travel', $project->type);
        foreach (['prototypes', 'tickets', 'maps', 'notes'] as $kept) {
            $this->assertTrue(Apps::enabled($project, $kept), "{$kept} stays on");
        }
        $this->assertFalse(Apps::enabled($project, 'inbox'), 'what was off stays off');
        $this->assertFalse(Apps::enabled($project, 'trips'), 'not asked to switch the new type\'s on');

        // Asked, the new type's apps come on as well
        $this->actingAs($editor)->patch(route('projects.apps.update', $project), ['type' => 'customer-service', 'switch_on' => true])->assertSessionHasNoErrors();
        $project->refresh();
        foreach (['inbox', 'agents', 'knowledge'] as $on) {
            $this->assertTrue(Apps::enabled($project, $on), "{$on} is on");
        }
        $this->assertFalse(Apps::enabled($project, 'trips'), 'off before, and not on in the new type');

        $this->actingAs($editor)->patch(route('projects.apps.update', $project), ['type' => 'nowhere'])->assertSessionHasErrors('type');
        $this->actingAs($editor)->patch(route('projects.apps.update', $project), ['apps' => ['teleport' => true]])->assertStatus(422);
    }

    public function test_a_new_project_takes_a_type_and_the_settings_and_dashboard_say_what_is_on()
    {
        $this->actingAs($this->owner)->post(route('projects.store'), ['name' => 'Bangkok', 'type' => 'travel'])->assertSessionHasNoErrors();
        $project = Project::query()->where('name', 'Bangkok')->firstOrFail();
        $this->assertSame('travel', $project->type);

        $this->actingAs($this->owner)->post(route('projects.store'), ['name' => 'Plain'])->assertSessionHasNoErrors();
        $this->assertSame(ProjectType::GENERAL, Project::query()->where('name', 'Plain')->value('type'));
        $this->actingAs($this->owner)->post(route('projects.store'), ['name' => 'Odd', 'type' => 'nowhere'])->assertSessionHasErrors('type');

        $this->actingAs($this->owner)->get(route('projects.edit', $project))
            ->assertInertia(fn (Assert $page) => $page
                ->has('types', 6)
                ->where('apps.type', 'travel')
                ->where('apps.on', fn ($on) => collect($on)->contains('trips') && ! collect($on)->contains('tickets')));

        $this->actingAs($this->owner)->get(route('projects.dashboard', $project))
            ->assertInertia(fn (Assert $page) => $page->where('enabled', fn ($on) => collect($on)->contains('maps') && ! collect($on)->contains('inbox')));

        $this->actingAs($this->owner)->getJson(route('project-types.index'))->assertOk()->assertJsonPath('types.0.key', 'software');
    }

    public function test_app_admins_keep_the_types_and_the_rules_of_a_layout_hold()
    {
        $admin = User::factory()->create();
        $admin->forceFill(['is_admin' => true])->save();

        $this->actingAs($this->owner)->get(route('admin.project-types.index'))->assertForbidden();
        $this->actingAs($this->owner)->post(route('admin.project-types.store'), ['name' => 'Mine'])->assertForbidden();

        $this->actingAs($admin)->get(route('admin.project-types.index'))
            ->assertInertia(fn (Assert $page) => $page
                ->component('admin/ProjectTypes')
                ->has('types', 6)
                ->where('types.5.key', 'general')
                ->has('personal.groups')
                ->where('apps.1', ['key' => 'inbox', 'project_only' => true]));

        // A new one starts as a copy of General
        $this->actingAs($admin)->post(route('admin.project-types.store'), ['name' => 'Events', 'icon' => 'calendar'])->assertSessionHasNoErrors();
        $events = ProjectType::query()->where('key', 'events')->firstOrFail();
        $this->assertSame(ProjectType::query()->where('key', 'general')->value('groups'), $events->groups);

        $at = route('admin.project-types.update', 'events');
        $this->actingAs($admin)->patch($at, ['groups' => [['title' => 'Plan', 'apps' => ['notes', 'notes']]]])->assertSessionHasErrors('groups');
        $this->actingAs($admin)->patch($at, ['groups' => [['title' => 'Plan', 'apps' => ['notes']], ['title' => 'plan', 'apps' => ['chat']]]])->assertSessionHasErrors('groups');
        $this->actingAs($admin)->patch($at, ['groups' => [['title' => 'Plan', 'apps' => ['notes']]], 'on' => ['notes', 'maps']])->assertSessionHasErrors('on');
        $this->actingAs($admin)->patch($at, ['groups' => [['title' => null, 'apps' => ['chat']], ['title' => 'Plan', 'apps' => ['notes', 'tables']]], 'on' => ['chat', 'notes'], 'name' => 'Events & talks'])->assertSessionHasNoErrors();
        $events->refresh();
        $this->assertSame(['Events & talks', ['chat', 'notes']], [$events->name, $events->on]);

        // Reordered; and deleted, its projects moved to another first
        $this->actingAs($admin)->put(route('admin.project-types.order'), ['keys' => ['events', 'general']])->assertSessionHasNoErrors();
        $this->assertSame('events', ProjectType::query()->types()->value('key'));

        $project = $this->project('events');
        $this->actingAs($admin)->delete(route('admin.project-types.destroy', 'events'))->assertSessionHasErrors('move_to');
        $this->actingAs($admin)->delete(route('admin.project-types.destroy', 'events'), ['move_to' => 'study'])->assertSessionHasNoErrors();
        $this->assertSame('study', $project->refresh()->type);
        $this->assertNull(ProjectType::query()->where('key', 'events')->first());

        // The personal layout: no project-only apps
        $at = route('admin.personal-layout.update');
        $this->actingAs($admin)->put($at, ['groups' => [['title' => 'Mine', 'apps' => ['notes', 'tickets']]], 'on' => ['notes']])->assertSessionHasErrors('groups');
        $this->actingAs($admin)->put($at, ['groups' => [['title' => 'Mine', 'apps' => ['notes', 'chat']]], 'on' => ['notes']])->assertSessionHasNoErrors();
        $this->assertSame([['title' => 'Mine', 'apps' => ['notes']]], Apps::sidebar($this->owner, null)['groups']);
    }

    public function test_the_last_type_cannot_go()
    {
        $admin = User::factory()->create();
        $admin->forceFill(['is_admin' => true])->save();
        ProjectType::query()->types()->where('key', '!=', 'general')->delete();

        $this->actingAs($admin)->delete(route('admin.project-types.destroy', 'general'))->assertSessionHasErrors('type');
        $this->assertNotNull(ProjectType::query()->where('key', 'general')->first());
    }

    public function test_mcp_starts_a_project_of_a_type_and_lists_each_projects_type()
    {
        UserServer::actingAs($this->owner)
            ->tool(CreateProject::class, ['name' => 'Firmware', 'type' => 'hardware'])
            ->assertOk()
            ->assertStructuredContent(fn (AssertableJson $json) => $json->where('type', 'hardware')->etc());

        UserServer::actingAs($this->owner)
            ->tool(ListProjects::class)
            ->assertStructuredContent(fn (AssertableJson $json) => $json->where('projects.0.type', 'hardware')->etc());

        UserServer::actingAs($this->owner)->tool(CreateProject::class, ['name' => 'Odd', 'type' => 'nowhere'])->assertHasErrors();
    }
}
