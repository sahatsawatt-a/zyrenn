<?php

namespace Tests\Feature;

use App\Models\AppSetting;
use App\Models\Design\Design;
use App\Models\Design\PartArt;
use App\Models\Project;
use App\Models\User;
use App\Support\Design\SystemParts;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Inertia\Testing\AssertableInertia as Assert;
use Tests\TestCase;

/**
 * The system's parts store, for its admins. What it shows is kept with the
 * code and drawn in the page (tests/e2e/model-store.mjs); what they change is
 * kept here and stands in for it, for everyone (SystemParts).
 */
class ModelStoreTest extends TestCase
{
    use RefreshDatabase;

    private const CELL = "// AA cell\n// A cell\nbody: cylinder 14, 50\n";

    private const LED = '<svg xmlns="http://www.w3.org/2000/svg" width="60" height="60" viewBox="0 0 60 60"><circle cx="30" cy="24" r="20" fill="{{colour}}"/></svg>';

    protected function setUp(): void
    {
        parent::setUp();

        $this->withoutVite();
    }

    private function admin(): User
    {
        return User::factory()->create(['is_admin' => true]);
    }

    public function test_only_admins_see_it_or_change_anything()
    {
        $someone = User::factory()->create();

        $this->actingAs($someone)->get(route('admin.models.page'))->assertForbidden();
        $this->actingAs($someone)->post(route('admin.models.edit'), ['name' => 'system:aa_cell', 'title' => 'AA cell', 'source' => self::CELL])->assertForbidden();
        $this->actingAs($someone)->putJson(route('admin.models.art.save', 'bb_led'), ['svg' => self::LED])->assertForbidden();
        $this->actingAs($someone)->deleteJson(route('admin.models.art.reset', 'bb_led'))->assertForbidden();

        $this->assertSame(0, Design::query()->count());
        $this->assertSame(0, PartArt::query()->count());
    }

    public function test_an_admin_sees_the_page_with_what_is_changed()
    {
        $admin = $this->admin();
        SystemParts::design($admin, 'model:bb_led', 'LED in 3D', "// LED\nbody: sphere 5\n");

        $this->actingAs($admin)
            ->get(route('admin.models.page'))
            ->assertInertia(fn (Assert $page) => $page
                ->component('admin/Models')
                ->where('edited.designs.model:bb_led.by', $admin->name)
                ->has('edited.art', 0));
    }

    public function test_a_design_is_opened_in_the_builder_in_the_parts_store_project()
    {
        $admin = $this->admin();

        $answer = $this->actingAs($admin)
            ->post(route('admin.models.edit'), ['name' => 'system:aa_cell', 'title' => 'AA cell', 'source' => self::CELL]);

        $design = Design::query()->where('system_name', 'system:aa_cell')->sole();
        $answer->assertRedirect(route('designs.show', $design));
        // As sent, less the line's end the request trims
        $this->assertSame(rtrim(self::CELL), $design->source);

        $project = Project::findOrFail(AppSetting::read(SystemParts::PROJECT));
        $this->assertSame('Parts store', $project->name);
        $this->assertSame($project->id, $design->project_id);

        // The builder shows it, and says it is the system's own
        $this->actingAs($admin)->get(route('designs.show', $design))
            ->assertInertia(fn (Assert $page) => $page->where('system', 'system:aa_cell'));

        // Opened again, by another admin: the same design, and they may change it
        $other = $this->admin();
        $this->actingAs($other)
            ->post(route('admin.models.edit'), ['name' => 'system:aa_cell', 'title' => 'AA cell', 'source' => 'body: box 1, 1, 1'])
            ->assertRedirect(route('designs.show', $design));
        $this->assertSame(1, Design::query()->whereNotNull('system_name')->count());
        $this->assertSame(Project::EDITOR, $project->members()->whereKey($other->id)->sole()->pivot->role);
    }

    public function test_only_the_systems_own_names_may_be_stood_in_for()
    {
        $this->actingAs($this->admin())
            ->post(route('admin.models.edit'), ['name' => 'mine:anything', 'title' => 'x', 'source' => self::CELL])
            ->assertSessionHasErrors('name');
    }

    public function test_every_page_is_told_which_changes_to_draw_with()
    {
        $admin = $this->admin();
        $someone = User::factory()->create();

        $this->assertSame('', SystemParts::version());
        $this->actingAs($someone)->getJson(route('system-parts'))
            ->assertOk()->assertJson(['version' => '', 'designs' => [], 'art' => []]);

        $design = SystemParts::design($admin, 'system:aa_cell', 'AA cell', self::CELL);
        $first = SystemParts::version();
        $this->assertNotSame('', $first);

        $this->actingAs($someone)->get(route('dashboard'))
            ->assertInertia(fn (Assert $page) => $page->where('systemParts', $first));

        // Changed in the builder: the version moves on, the text with it
        $design->source = "// AA cell\nbody: cylinder 14.5, 50.5\n";
        $design->save();
        $this->assertNotSame($first, SystemParts::version());

        // ...and anyone -- the renderer, signed in as nobody -- has it
        auth()->logout();
        $this->getJson(route('system-parts'))
            ->assertOk()
            ->assertJsonPath('designs.system:aa_cell.source', "// AA cell\nbody: cylinder 14.5, 50.5\n");

        // Taken back: none, as built
        $this->actingAs($admin)->delete(route('admin.models.reset', 'system:aa_cell'))->assertRedirect();
        $this->assertSame('', SystemParts::version());
        $this->assertNull(Design::query()->find($design->id));
    }

    public function test_a_drawing_is_kept_for_everyone_and_taken_back()
    {
        $admin = $this->admin();

        $this->actingAs($admin)->putJson(route('admin.models.art.save', 'bb_led'), ['svg' => self::LED])
            ->assertOk()
            ->assertJsonPath('version', SystemParts::version());
        $this->assertSame($admin->id, PartArt::query()->where('symbol', 'bb_led')->sole()->updated_by);
        $this->getJson(route('system-parts'))->assertJsonPath('art.bb_led', self::LED);

        // Changed again: still the one
        $this->actingAs($admin)->putJson(route('admin.models.art.save', 'bb_led'), ['svg' => str_replace('r="20"', 'r="19"', self::LED)])->assertOk();
        $this->assertSame(1, PartArt::query()->count());

        $this->actingAs($admin)->deleteJson(route('admin.models.art.reset', 'bb_led'))
            ->assertOk()
            ->assertJsonPath('version', '');
        $this->assertSame(0, PartArt::query()->count());
    }

    public function test_a_drawing_is_a_picture_and_nothing_that_runs()
    {
        $admin = $this->admin();

        foreach ([
            'not a picture',
            '<svg><script>alert(1)</script></svg>',
            '<svg><rect onclick="alert(1)"/></svg>',
            '<svg><a href="javascript:alert(1)"><rect/></a></svg>',
            '<svg><foreignObject><div/></foreignObject></svg>',
            '<svg><image href="https://example.com/x.png"/></svg>',
        ] as $svg) {
            $this->actingAs($admin)->putJson(route('admin.models.art.save', 'bb_led'), ['svg' => $svg])
                ->assertUnprocessable()
                ->assertJsonValidationErrors('svg');
        }

        $this->assertSame(0, PartArt::query()->count());
    }
}
