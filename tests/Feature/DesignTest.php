<?php

namespace Tests\Feature;

use App\Events\DesignChanged;
use App\Models\Design\Design;
use App\Models\Design\DesignFolder;
use App\Models\Project;
use App\Models\User;
use App\Support\Apps;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Event;
use Inertia\Testing\AssertableInertia as Assert;
use Tests\TestCase;

class DesignTest extends TestCase
{
    use RefreshDatabase;

    private const PNG = 'data:image/png;base64,iVBORw0KGgo=';

    public function test_a_new_design_starts_as_a_box_to_change_and_opens()
    {
        $user = User::factory()->create();
        $folder = DesignFolder::factory()->for($user)->create(['name' => 'Cases']);

        $this->actingAs($user)->post(route('designs.store'), ['folder' => $folder->ref_id])
            ->assertRedirect(route('designs.show', $design = $user->designs()->sole()));

        $this->assertSame('New design', $design->title);
        $this->assertSame(Design::STARTER, $design->source);
        $this->assertSame($folder->id, $design->folder_id);

        $this->get(route('designs.show', $design))->assertInertia(fn (Assert $page) => $page
            ->component('designs/Show')
            ->where('design.source', Design::STARTER)
            ->where('design.has_preview', false)
            ->where('breadcrumbs.0.name', 'Cases'));
    }

    public function test_designs_open_on_the_builder_until_the_person_opens_the_code_on_any_design()
    {
        $user = User::factory()->create();
        $other = User::factory()->create();
        $design = Design::factory()->for($user)->create();

        $this->actingAs($user)->get(route('designs.show', $design))
            ->assertInertia(fn (Assert $page) => $page->where('code', false));

        $this->putJson(route('designs.code'), ['open' => true])->assertOk()->assertJsonPath('open', true);
        $this->putJson(route('designs.code'), ['open' => 'maybe'])->assertUnprocessable();

        // Theirs on every design, and nobody else's
        $this->get(route('designs.show', Design::factory()->for($user)->create()))
            ->assertInertia(fn (Assert $page) => $page->where('code', true));
        $this->assertFalse($other->fresh()->design_code);
    }

    public function test_the_list_shows_each_designs_picture_and_parts_and_finds_one_by_its_text()
    {
        $user = User::factory()->create();
        Design::factory()->for($user)->create(['title' => 'Bracket', 'source' => "arm: box 30, 4, 10\nfoot: cylinder 8, 3"]);
        Design::factory()->for($user)->create(['title' => 'Sensor case', 'preview' => self::PNG]);
        Design::factory()->create();

        $this->actingAs($user)->get(route('designs.index'))->assertInertia(fn (Assert $page) => $page
            ->component('designs/Index')
            ->has('designs', 2));

        $this->get(route('designs.index', ['q' => 'cylinder']))->assertInertia(fn (Assert $page) => $page
            ->has('designs', 1)
            ->where('designs.0.title', 'Bracket')
            ->where('designs.0.parts', 2)
            ->where('designs.0.picture', null));

        $this->get(route('designs.index', ['q' => 'sensor']))->assertInertia(fn (Assert $page) => $page
            ->where('designs.0.picture', self::PNG));
    }

    public function test_saving_keeps_the_text_and_picture_and_tells_whoever_else_has_it_open()
    {
        Event::fake([DesignChanged::class]);
        $user = User::factory()->create();
        $design = Design::factory()->for($user)->create();

        $this->actingAs($user)->patchJson(route('designs.update', $design), [
            'title' => 'Lid',
            'source' => 'lid: box 60, 40, 2',
            'preview' => self::PNG,
            'revision' => 0,
        ])->assertOk()->assertJsonPath('revision', 1);

        $this->assertSame(['Lid', 'lid: box 60, 40, 2', self::PNG], [$design->refresh()->title, $design->source, $design->preview]);
        Event::assertDispatched(DesignChanged::class, fn (DesignChanged $event) => $event->change === 'saved');

        // A picture alone is not a new revision
        $this->patchJson(route('designs.update', $design), ['preview' => self::PNG])->assertJsonPath('revision', 1);
        $this->patchJson(route('designs.update', $design), ['preview' => 'data:text/html,<b>'])->assertJsonValidationErrors('preview');
    }

    public function test_a_save_from_an_older_copy_is_refused_with_what_is_there_now()
    {
        $user = User::factory()->create();
        $design = Design::factory()->for($user)->create(['title' => 'Case']);
        $this->actingAs($user)->patchJson(route('designs.update', $design), ['source' => 'a: box 1, 1, 1', 'revision' => 0])->assertOk();

        $this->patchJson(route('designs.update', $design), ['source' => 'b: box 2, 2, 2', 'revision' => 0])
            ->assertStatus(409)
            ->assertJsonPath('design.source', 'a: box 1, 1, 1')
            ->assertJsonPath('design.revision', 1);

        $this->getJson(route('designs.source', $design))->assertJsonPath('source', 'a: box 1, 1, 1');
    }

    public function test_someone_elses_design_is_not_theirs_and_a_projects_viewers_only_look()
    {
        $design = Design::factory()->create();
        $stranger = User::factory()->create();

        $this->actingAs($stranger)->get(route('designs.show', $design))->assertForbidden();
        $this->getJson(route('designs.source', $design))->assertForbidden();

        $project = Project::factory()->create();
        $shared = Design::factory()->create(['user_id' => null, 'project_id' => $project->id]);
        $viewer = User::factory()->create();
        $editor = User::factory()->create();
        $project->members()->attach($viewer, ['role' => Project::VIEWER]);
        $project->members()->attach($editor, ['role' => Project::EDITOR]);

        $this->actingAs($viewer)->get(route('designs.show', $shared))->assertOk();
        $this->actingAs($viewer)->patchJson(route('designs.update', $shared), ['title' => 'No'])->assertForbidden();
        $this->actingAs($viewer)->post(route('projects.designs.store', $project))->assertForbidden();
        $this->actingAs($editor)->patchJson(route('designs.update', $shared), ['title' => 'Yes'])->assertOk();
        $this->actingAs($editor)->getJson(route('projects.designs.pick', $project))->assertJsonPath('designs.0.title', 'Yes');
    }

    public function test_deleting_a_design_goes_back_to_its_folder()
    {
        $user = User::factory()->create();
        $folder = DesignFolder::factory()->for($user)->create();
        $design = Design::factory()->for($user)->create(['folder_id' => $folder->id]);

        $this->actingAs($user)->delete(route('designs.destroy', $design))
            ->assertRedirect(route('designs.index', ['folder' => $folder->ref_id]));
        $this->assertModelMissing($design);
    }

    public function test_designs_are_an_app_of_ones_own_space_and_a_hardware_project()
    {
        $this->assertFalse(Apps::REGISTRY['designs']);
        $hardware = collect(Apps::templates())->firstWhere('key', 'hardware');
        $this->assertContains('designs', $hardware['on']);
    }

    public function test_openscad_is_read_to_look_at_before_it_is_made_a_design()
    {
        $user = User::factory()->create();

        $this->actingAs($user)->postJson(route('designs.openscad'), ['openscad' => "w = 30; // [10:60]\ncube([w, 20, 2]);"])
            ->assertOk()
            ->assertJsonPath('problems', [])
            ->assertJsonPath('source', "// Read from OpenSCAD\nlet w = 30 from 10 to 60\n\nblock: box w, 20, 2 at w / 2, 10, 0\n");
        $this->actingAs($user)->postJson(route('designs.openscad'), ['openscad' => 'hull() { cube(1); }'])
            ->assertJsonPath('problems.0.line', 1);
        $this->assertSame(0, Design::query()->count());
        $this->app['auth']->forgetGuards();
        $this->postJson(route('designs.openscad'), ['openscad' => 'cube(1);'])->assertUnauthorized();
    }
}
