<?php

namespace Tests\Feature;

use App\Models\Board\Board;
use App\Models\Project;
use App\Models\User;
use App\Support\Apps;
use App\Support\Board\Symbols;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Inertia\Testing\AssertableInertia as Assert;
use Tests\TestCase;

class CircuitTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();

        // The list page is new: not in a build until the next deploy
        $this->withoutVite();
    }

    private function circuit(User $user, array $with = []): Board
    {
        $this->actingAs($user)->post(route('circuits.store'), ['title' => 'Blink', ...$with])->assertRedirect();

        return $user->circuits()->latest('id')->firstOrFail();
    }

    public function test_a_new_circuit_starts_empty_or_with_an_uno_beside_a_breadboard_when_asked()
    {
        $user = User::factory()->create();

        // Nothing on it it doesn't need: no breadboard, no board
        $empty = $this->circuit($user);
        $this->assertSame(Board::CIRCUIT, $empty->kind);
        $this->assertSame([], array_column($empty->content['items'] ?? [], 'symbol'));

        $board = $this->circuit($user, ['start' => 'uno']);

        $this->assertSame(Board::CIRCUIT, $board->kind);
        $this->assertTrue($board->isCircuit());

        // Each at the size the parts library draws it
        // On a white bench round them, which keeps them seen on a dark board
        [$bench, $uno, $breadboard] = $board->content['items'];
        $this->assertEquals(['frame', '#ffffff', -60, -80, 1480, 560], [$bench['kind'], $bench['fill'], $bench['x'], $bench['y'], $bench['width'], $bench['height']]);
        $this->assertEquals(['symbol', 'bb_uno', 'U1', 0, 0], [$uno['kind'], $uno['symbol'], $uno['text'], $uno['x'], $uno['y']]);
        $this->assertEquals(['symbol', 'bb_half', 'Breadboard (half)', 700, 0], [$breadboard['kind'], $breadboard['symbol'], $breadboard['text'], $breadboard['x'], $breadboard['y']]);
        $this->assertEquals([Symbols::all()['bb_half']['width'], Symbols::all()['bb_half']['height']], [$breadboard['width'], $breadboard['height']]);

        $alone = $this->circuit($user, ['start' => 'breadboard']);
        $this->assertSame(['', 'bb_half'], array_column($alone->content['items'], 'symbol'));
        $this->assertSame(0, $alone->content['items'][1]['x']);

        $empty = $this->circuit($user, ['start' => 'empty', 'title' => '']);
        $this->assertSame([], $empty->content['items']);
        $this->assertSame('Untitled circuit', $empty->title);

        $this->post(route('circuits.store'), ['start' => 'mega'])->assertSessionHasErrors('start');

        $this->get(route('circuits.show', $board))->assertInertia(fn (Assert $page) => $page
            ->component('boards/Show')
            ->where('circuit', true)
            ->where('cad', null)
            ->where('prototype', null));
    }

    public function test_one_can_start_with_a_diagram_already_built_on_a_breadboard()
    {
        $user = User::factory()->create();
        $board = $this->circuit($user, ['items' => [
            ['id' => 'bb', 'kind' => 'symbol', 'symbol' => 'bb_half', 'x' => 0, 'y' => 0, 'text' => 'Breadboard'],
            ['id' => 'r1', 'kind' => 'symbol', 'symbol' => 'bb_resistor', 'x' => 120, 'y' => 80, 'text' => "R1\n220"],
            ['id' => 'wire1', 'kind' => 'arrow', 'from' => ['item' => 'r1', 'pin' => '2'], 'to' => ['item' => 'bb', 'pin' => 'tn11'], 'lineWidth' => 5, 'stroke' => '#111111'],
        ]]);

        $items = collect($board->content['items'])->keyBy('id');
        $this->assertSame(['bb', 'r1', 'wire1'], $items->keys()->all());
        // Made whole, as the board tools make them: at its own size, its wire on its pins
        $this->assertEquals(Symbols::all()['bb_resistor']['width'], $items['r1']['width']);
        $this->assertSame(['item' => 'bb', 'pin' => 'tn11'], array_intersect_key($items['wire1']['to'], ['item' => 1, 'pin' => 1]));

        // What is wrong with them is said as the form's
        $this->post(route('circuits.store'), ['items' => [['id' => 'x', 'kind' => 'symbol', 'symbol' => 'flux_capacitor']]])->assertSessionHasErrors('items.0.symbol');
    }

    public function test_a_board_can_be_made_with_a_diagram_on_it()
    {
        $user = User::factory()->create();

        // As a circuit's "Draw as a diagram" sends it: a resistor's symbol
        $this->actingAs($user)->post(route('boards.store'), ['title' => 'Blink as a diagram', 'items' => [
            ['id' => 'r1', 'kind' => 'symbol', 'symbol' => 'resistor', 'x' => 0, 'y' => 0, 'text' => "R1\n220"],
        ]])->assertRedirect();

        $board = $user->boards()->sole();
        $this->assertSame('Blink as a diagram', $board->title);
        $this->assertSame(['resistor'], array_column($board->content['items'], 'symbol'));

        // A plain new board is as it was: empty, untitled
        $this->post(route('boards.store'))->assertRedirect();
        $this->assertNull($user->boards()->latest('id')->first()->content);
    }

    public function test_it_is_listed_with_circuits_and_not_with_boards()
    {
        $user = User::factory()->create();
        $board = $this->circuit($user, ['start' => 'uno']);
        $plain = Board::factory()->for($user)->create();

        $this->get(route('circuits.index'))->assertInertia(fn (Assert $page) => $page
            ->component('circuits/Index')
            ->has('circuits', 1)
            ->where('circuits.0.ref_id', $board->ref_id)
            ->where('circuits.0.parts', 2)
            ->has("previews.board:{$board->ref_id}"));

        $this->get(route('boards.index'))->assertInertia(fn (Assert $page) => $page->has('boards', 1)->where('boards.0.ref_id', $plain->ref_id));
        // ...but a note's picker offers it beside the boards, to show in a note
        $this->getJson(route('boards.pick'))->assertOk()
            ->assertJsonFragment(['ref_id' => $board->ref_id, 'kind' => 'circuit'])
            ->assertJsonFragment(['ref_id' => $plain->ref_id, 'kind' => 'board']);
        $this->get(route('boards.show', $board))->assertRedirect(route('circuits.show', $board));
        $this->get(route('circuits.show', $plain))->assertNotFound();
        $this->get(route('boards.show', $plain))->assertInertia(fn (Assert $page) => $page->where('circuit', false));

        // The board tools still reach it, and say what it is
        $this->assertTrue($user->boardsAndPrototypes()->whereKey($board->id)->exists());
    }

    public function test_a_deleted_one_goes_back_to_the_circuits()
    {
        $board = $this->circuit(User::factory()->create());

        $this->delete(route('boards.destroy', $board))->assertRedirect(route('circuits.index'));
        $this->assertModelMissing($board);
    }

    public function test_someone_elses_circuit_is_not_theirs_and_a_projects_viewers_only_look()
    {
        $board = $this->circuit(User::factory()->create());
        $this->actingAs(User::factory()->create())->get(route('circuits.show', $board))->assertForbidden();

        $project = Project::factory()->create();
        $viewer = User::factory()->create();
        $editor = User::factory()->create();
        $project->members()->attach($viewer, ['role' => Project::VIEWER]);
        $project->members()->attach($editor, ['role' => Project::EDITOR]);

        $this->actingAs($viewer)->post(route('projects.circuits.store', $project))->assertForbidden();
        $this->actingAs($editor)->post(route('projects.circuits.store', $project), ['start' => 'breadboard'])->assertRedirect();
        $shared = $project->circuits()->sole();

        $this->actingAs($viewer)->get(route('circuits.show', $shared))->assertOk();
        $this->actingAs($editor)->get(route('projects.circuits.index', $project))->assertInertia(fn (Assert $page) => $page->has('circuits', 1));

        $this->actingAs($editor)->delete(route('boards.destroy', $shared))->assertRedirect(route('projects.circuits.index', $project));
    }

    public function test_circuits_is_an_app_of_ones_own_space_and_a_hardware_project()
    {
        $this->assertFalse(Apps::REGISTRY['circuits']);
        $this->assertContains('circuits', collect(Apps::templates())->firstWhere('key', 'hardware')['on']);
        $this->assertContains('circuits', Apps::personalTemplate()['on']);
    }
}
