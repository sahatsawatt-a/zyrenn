<?php

namespace Tests\Feature;

use App\Models\Drive\DriveFile;
use App\Models\Graphic\Graphic;
use App\Models\Project;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Storage;
use Inertia\Testing\AssertableInertia as Assert;
use Tests\TestCase;

class GraphicTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();

        Storage::fake(DriveFile::DISK);
    }

    /** A page as the design editor sends it: every value words, as a form sends them. */
    private static function page(string $id = 'p1', array $layers = []): array
    {
        return [
            'id' => $id,
            'background' => ['colour' => '#FDE68A', 'fade' => '#f472b6'],
            'layers' => ['size' => ['width' => '1080', 'height' => '1350'], 'items' => $layers],
        ];
    }

    public function test_guests_are_sent_to_log_in()
    {
        $this->get(route('graphics.index'))->assertRedirect(route('login'));
    }

    public function test_a_design_is_started_at_a_size_listed_and_opened()
    {
        $user = User::factory()->create();

        // Blank: one white page
        $this->actingAs($user)->post(route('graphics.store'), ['width' => 1080, 'height' => 1920, 'name' => 'Launch story'])
            ->assertRedirect();
        $story = $user->graphics()->sole();
        $this->assertSame([1080, 1920], [$story->width, $story->height]);
        $this->assertSame(['colour' => '#ffffff'], $story->pages[0]['background']);
        $this->assertSame([], $story->pages[0]['layers']['items']);

        // From a template: its pages, made plain
        $made = $this->actingAs($user)->postJson(route('graphics.store'), [
            'width' => 1080, 'height' => 1350, 'name' => 'Sale',
            'pages' => [self::page('a', [[
                'id' => 't', 'name' => 'Title', 'kind' => 'text', 'text' => 'ลดราคา 50%', 'x' => '540', 'y' => '300',
                'font' => 'display', 'size' => '120', 'bold' => '1', 'colour' => '#111827',
            ]])],
        ])->assertCreated()->assertJsonPath('graphic.pages', 1);
        $sale = Graphic::query()->where('ref_id', $made->json('graphic.ref_id'))->sole();
        $this->assertSame(['colour' => '#fde68a', 'fade' => '#f472b6'], $sale->pages[0]['background']);
        $this->assertSame('ลดราคา 50%', $sale->pages[0]['layers']['items'][0]['text']);

        $this->actingAs($user)->get(route('graphics.index'))->assertInertia(fn (Assert $page) => $page
            ->component('media/Graphics')
            ->has('graphics', 2)
            ->where('graphics.0.ref_id', $sale->ref_id));

        $this->actingAs($user)->get(route('graphics.show', $sale))->assertInertia(fn (Assert $page) => $page
            ->component('media/Graphic')
            ->where('graphic.width', 1080)
            ->where('editable', true)
            ->where('project', null)
            ->where('brand', ['colours' => [], 'fonts' => [], 'logos' => []]));

        // Nothing that isn't a page, nor a side no canvas has
        $this->actingAs($user)->postJson(route('graphics.store'), [
            'width' => 9000, 'height' => 10,
            'pages' => [['id' => 'x', 'background' => ['colour' => 'red'], 'layers' => ['size' => ['width' => 1, 'height' => 1], 'items' => [['id' => 'a', 'kind' => 'video', 'x' => 0, 'y' => 0]]]]],
        ])->assertUnprocessable()->assertJsonValidationErrors(['width', 'height', 'pages.0.background.colour', 'pages.0.layers.items.0.kind']);
    }

    public function test_a_design_is_saved_its_picture_kept_and_an_older_save_refused()
    {
        $user = User::factory()->create();
        $graphic = Graphic::factory()->for($user)->create();
        $jpeg = 'data:image/jpeg;base64,'.base64_encode("\xFF\xD8\xFF\xE0".str_repeat('x', 40));

        $this->actingAs($user)->patchJson(route('graphics.update', $graphic), [
            'name' => 'Two pages',
            'pages' => [self::page('a'), self::page('b')],
            'revision' => 0,
            'preview' => $jpeg,
        ])->assertOk()->assertJsonPath('revision', 1);

        $graphic->refresh();
        $this->assertSame(['a', 'b'], array_column($graphic->pages, 'id'));
        $this->get($graphic->card()['preview'])->assertOk();

        // Saved from what it was before: refused, with what it is now
        $this->actingAs($user)->patchJson(route('graphics.update', $graphic), ['pages' => [self::page('c')], 'revision' => 0])
            ->assertStatus(409)->assertJsonPath('graphic.name', 'Two pages');

        // Only a JPEG is its picture
        $this->actingAs($user)->patchJson(route('graphics.update', $graphic), ['preview' => 'data:image/png;base64,AAAA'])
            ->assertUnprocessable()->assertJsonValidationErrors(['preview']);

        // Deleted, its picture goes with it
        $preview = $graphic->preview;
        $this->actingAs($user)->deleteJson(route('graphics.destroy', $graphic))->assertOk();
        $this->assertModelMissing($graphic);
        Storage::disk(DriveFile::DISK)->assertMissing($preview);
    }

    public function test_a_projects_designs_are_its_members_and_changed_only_by_who_may()
    {
        $owner = User::factory()->create();
        $project = Project::start($owner, 'Shop');
        $viewer = User::factory()->create();
        $project->members()->attach($viewer, ['role' => 'viewer']);
        $stranger = User::factory()->create();

        $this->actingAs($owner)->post(route('projects.graphics.store', $project), ['width' => 1200, 'height' => 630])->assertRedirect();
        $graphic = $project->graphics()->sole();

        $this->actingAs($owner)->get(route('graphics.show', $graphic))
            ->assertInertia(fn (Assert $page) => $page->where('project.ref_id', $project->ref_id));
        $this->actingAs($viewer)->get(route('graphics.show', $graphic))
            ->assertInertia(fn (Assert $page) => $page->where('editable', false));
        $this->actingAs($viewer)->patchJson(route('graphics.update', $graphic), ['name' => 'Mine'])->assertForbidden();
        $this->actingAs($viewer)->post(route('projects.graphics.store', $project), ['width' => 100, 'height' => 100])->assertForbidden();
        $this->actingAs($stranger)->get(route('graphics.show', $graphic))->assertForbidden();
    }

    public function test_a_space_keeps_a_brand_kit()
    {
        $user = User::factory()->create();
        $logo = DriveFile::factory()->for($user)->create();

        $this->actingAs($user)->getJson(route('brand-kit.show'))->assertJsonPath('brand.colours', []);
        $this->actingAs($user)->putJson(route('brand-kit.update'), [
            'colours' => ['#7C3AED', '#7c3aed', '#f59e0b'],
            'fonts' => ['display', 'modern'],
            'logos' => [['src' => '/drive/files/'.$logo->ref_id, 'name' => 'Logo']],
        ])->assertOk()->assertJsonPath('brand.colours', ['#7c3aed', '#f59e0b']);
        $this->actingAs($user)->getJson(route('brand-kit.show'))->assertJsonPath('brand.fonts', ['display', 'modern']);

        $this->actingAs($user)->putJson(route('brand-kit.update'), [
            'colours' => ['purple'], 'fonts' => ['comic'], 'logos' => [['src' => 'https://elsewhere.example/a.png']],
        ])->assertUnprocessable()->assertJsonValidationErrors(['colours.0', 'fonts.0', 'logos.0.src']);

        // A project's is its own
        $project = Project::start($user, 'Shop');
        $this->actingAs($user)->getJson(route('projects.brand-kit.show', $project))->assertJsonPath('brand.colours', []);
    }
}
