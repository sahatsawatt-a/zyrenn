<?php

namespace Tests\Feature;

use App\Http\Controllers\Board\CadController;
use App\Models\Board\Board;
use App\Models\Project;
use App\Models\User;
use App\Support\Apps;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Inertia\Testing\AssertableInertia as Assert;
use Tests\TestCase;

class CadTest extends TestCase
{
    use RefreshDatabase;

    private function drawing(User $user, array $sheet = []): Board
    {
        $this->actingAs($user)->post(route('cad.store'), ['title' => 'Plate', 'width' => 400, 'height' => 300, 'thickness' => 3, 'material' => 'acrylic', ...$sheet])
            ->assertRedirect();

        return $user->cads()->sole();
    }

    public function test_a_new_drawing_is_a_board_on_a_sheet_of_the_size_chosen()
    {
        $board = $this->drawing(User::factory()->create());

        $this->assertSame(Board::CAD, $board->kind);
        // Kept as JSON: a whole number comes back whole
        $this->assertEquals(['width' => 400, 'height' => 300, 'thickness' => 3, 'material' => 'acrylic', 'kerf' => 0.15], $board->cad);

        // Its sheet: a locked frame, ten units to the millimetre
        $sheet = $board->content['items'][0];
        $this->assertEquals([CadController::SHEET, 'frame', true, 4000, 3000], [$sheet['id'], $sheet['kind'], $sheet['locked'], $sheet['width'], $sheet['height']]);
        $this->assertSame('Sheet 400 × 300 mm, 3 mm acrylic', $sheet['text']);

        $this->get(route('cad.show', $board))->assertInertia(fn (Assert $page) => $page
            ->component('boards/Show')
            ->where('cad.width', 400)
            ->where('prototype', null));
    }

    public function test_a_new_drawing_can_come_with_its_parts_on_it()
    {
        $user = User::factory()->create();

        // A design's plate, as its parts to make send it: a cut line round
        // it and its hole, in board units, where the points say
        $this->actingAs($user)->post(route('cad.store'), [
            'title' => 'Car, plates', 'width' => 300, 'height' => 200, 'thickness' => 3, 'material' => 'acrylic', 'kerf' => 0.15,
            'items' => [[
                'kind' => 'path', 'd' => 'M80 80 L1780 80 L1780 1040 L80 1040 Z M200 200 L230 200 L230 230 L200 230 Z',
                'stroke' => '#ff0000', 'fill' => 'transparent', 'lineWidth' => 2, 'text' => 'chassis',
            ]],
        ])->assertRedirect();

        $items = $user->cads()->sole()->content['items'];
        $this->assertSame(['frame', 'path'], array_column($items, 'kind'));
        $this->assertSame(CadController::SHEET, $items[0]['id']);
        $this->assertEquals([80, 80, 1700, 960, '#ff0000', 'chassis'], [$items[1]['x'], $items[1]['y'], $items[1]['width'], $items[1]['height'], $items[1]['stroke'], $items[1]['text']]);
        $this->assertSame(2, substr_count($items[1]['d'], 'Z'));
    }

    public function test_it_is_listed_with_drawings_and_not_with_boards()
    {
        $user = User::factory()->create();
        $board = $this->drawing($user);
        $plain = Board::factory()->for($user)->create();

        $this->get(route('cad.index'))->assertInertia(fn (Assert $page) => $page
            ->component('cad/Index')
            ->has('drawings', 1)
            ->where('drawings.0.ref_id', $board->ref_id)
            ->where('drawings.0.parts', 0)
            ->where('drawings.0.sheet.material', 'acrylic'));

        $this->get(route('boards.index'))->assertInertia(fn (Assert $page) => $page->has('boards', 1)->where('boards.0.ref_id', $plain->ref_id));
        $this->get(route('boards.show', $board))->assertRedirect(route('cad.show', $board));
        $this->get(route('cad.show', $plain))->assertNotFound();
        $this->get(route('boards.show', $plain))->assertInertia(fn (Assert $page) => $page->where('cad', null));
    }

    public function test_its_sheet_and_kerf_change_and_a_deleted_one_goes_back_to_the_drawings()
    {
        $user = User::factory()->create();
        $board = $this->drawing($user);

        $this->patch(route('cad.update', $board), ['kerf' => 0.2, 'thickness' => 6])->assertRedirect();
        $this->assertEquals([0.2, 6, 400], [$board->refresh()->cad['kerf'], $board->cad['thickness'], $board->cad['width']]);
        $this->patch(route('cad.update', $board), ['width' => 5])->assertSessionHasErrors('width');

        $this->delete(route('boards.destroy', $board))->assertRedirect(route('cad.index'));
        $this->assertModelMissing($board);
    }

    public function test_someone_elses_drawing_is_not_theirs_and_a_projects_viewers_only_look()
    {
        $board = $this->drawing(User::factory()->create());
        $this->actingAs(User::factory()->create())->get(route('cad.show', $board))->assertForbidden();

        $project = Project::factory()->create();
        $viewer = User::factory()->create();
        $editor = User::factory()->create();
        $project->members()->attach($viewer, ['role' => Project::VIEWER]);
        $project->members()->attach($editor, ['role' => Project::EDITOR]);

        $this->actingAs($viewer)->post(route('projects.cad.store', $project), ['width' => 300, 'height' => 200, 'thickness' => 3])->assertForbidden();
        $this->actingAs($editor)->post(route('projects.cad.store', $project), ['width' => 300, 'height' => 200, 'thickness' => 3])->assertRedirect();
        $shared = $project->cads()->sole();

        $this->actingAs($viewer)->get(route('cad.show', $shared))->assertOk();
        $this->actingAs($viewer)->patch(route('cad.update', $shared), ['kerf' => 0.3])->assertForbidden();
        $this->actingAs($editor)->get(route('projects.cad.index', $project))->assertInertia(fn (Assert $page) => $page->has('drawings', 1));
    }

    public function test_laser_cad_is_an_app_of_ones_own_space_and_a_hardware_project()
    {
        $this->assertFalse(Apps::REGISTRY['cad']);
        $this->assertContains('cad', collect(Apps::templates())->firstWhere('key', 'hardware')['on']);
    }
}
