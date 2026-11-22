<?php

namespace Tests\Feature;

use App\Mcp\Servers\UserServer;
use App\Mcp\Tools\Boards\CreateFloorPlan;
use App\Mcp\Tools\Boards\GetFloorPlan;
use App\Mcp\Tools\Boards\UpdateFloorPlan;
use App\Models\Board\Board;
use App\Models\User;
use App\Support\FloorPlan\FromRooms;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Testing\Fluent\AssertableJson;
use Inertia\Testing\AssertableInertia as Assert;
use Laravel\Mcp\Server\Testing\TestResponse;
use Tests\TestCase;

/**
 * A house drawn to scale (#140): a board of kind floor_plan, at its own
 * address, with its settings beside its pieces; listed as Floor plans and as
 * Houses; made from a description of its rooms, here and over MCP.
 */
class FloorPlanTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();

        $this->withoutVite();
    }

    /** A wall, as the page sends one: centimetres, y down. */
    private function wall(string $id, array $a, array $b, int $thickness = 20): array
    {
        return ['id' => $id, 'kind' => 'wall', 'plan' => ['storey' => 'ground', 'a' => ['x' => $a[0], 'y' => $a[1]], 'b' => ['x' => $b[0], 'y' => $b[1]], 'thickness' => $thickness, 'exterior' => true]];
    }

    /**
     * What a tool answered, as data.
     *
     * @return array<string, mixed>
     */
    private function answerOf(TestResponse $response): array
    {
        $answer = [];
        $response->assertOk()->assertStructuredContent(function (AssertableJson $json) use (&$answer) {
            $answer = $json->toArray();
            $json->etc();
        });

        return $answer;
    }

    /**
     * A table's rows as objects by its columns.
     *
     * @param  array{columns: list<string>, rows: list<list<mixed>>}  $table
     * @return list<array<string, mixed>>
     */
    private function rowsOf(array $table): array
    {
        return array_map(fn ($row) => array_combine($table['columns'], array_pad($row, count($table['columns']), null)), $table['rows']);
    }

    public function test_a_new_one_is_a_floor_plan_with_its_settings_opened_on_its_plan()
    {
        $user = User::factory()->create();

        $response = $this->actingAs($user)->post(route('floorplans.store'), [
            'title' => 'Our house',
            'plan' => ['roof' => ['kind' => 'gable', 'pitch' => 25]],
            'items' => [
                $this->wall('w1', [0, 0], [400, 0]),
                ['id' => 'd1', 'kind' => 'door', 'plan' => ['storey' => 'ground', 'wall' => 'w1', 'at' => 200, 'width' => 90]],
            ],
        ]);

        $board = Board::sole();
        $response->assertRedirect(route('floorplans.show', $board));
        $this->assertSame(Board::FLOOR_PLAN, $board->kind);
        $this->assertSame('gable', $board->plan['roof']['kind']);
        $this->assertEquals(25, $board->plan['roof']['pitch']);
        // The rest filled in from the defaults
        $this->assertSame('ground', $board->plan['storeys'][0]['id']);

        $items = array_column($board->content['items'], null, 'id');
        // A wall's box is its centre line's, grown by half its thickness
        $this->assertEquals(['x' => -10, 'y' => -10, 'width' => 420, 'height' => 20], array_intersect_key($items['w1'], array_flip(['x', 'y', 'width', 'height'])));
        // A door is where it is on its wall, with the door's defaults
        $this->assertEquals(['wall' => 'w1', 'at' => 200, 'width' => 90, 'height' => 200, 'sill' => 0], array_intersect_key($items['d1']['plan'], array_flip(['wall', 'at', 'width', 'height', 'sill'])));
        // ...its box round its middle and the room its leaf swings through
        $this->assertEquals([100, -100, 200, 200], [$items['d1']['x'], $items['d1']['y'], $items['d1']['width'], $items['d1']['height']]);

        $this->actingAs($user)->get(route('floorplans.show', $board))->assertOk()
            ->assertInertia(fn (Assert $page) => $page->component('boards/Show')
                ->where('kind', Board::FLOOR_PLAN)
                ->where('plan.roof.kind', 'gable'));

        // ...and a plain board's address sends it there
        $this->actingAs($user)->get(route('boards.show', $board))->assertRedirect(route('floorplans.show', $board));
    }

    public function test_a_door_on_a_wall_that_is_not_there_is_refused_in_words()
    {
        $user = User::factory()->create();

        $this->actingAs($user)->post(route('floorplans.store'), [
            'items' => [['kind' => 'door', 'plan' => ['wall' => 'nowhere', 'at' => 10]]],
        ])->assertSessionHasErrors(['items' => 'A door is on wall "nowhere", which isn\'t in the plan.']);

        $this->assertSame(0, Board::count());
    }

    public function test_it_is_listed_as_a_floor_plan_and_as_a_house_and_not_among_the_whiteboards()
    {
        $user = User::factory()->create();
        $this->actingAs($user)->post(route('floorplans.store'), ['title' => 'Cottage', 'items' => [$this->wall('w1', [0, 0], [300, 0])]]);
        $whiteboard = (new Board(['title' => 'Ideas']))->ownedBy($user, $user);
        $whiteboard->save();

        $this->actingAs($user)->get(route('floorplans.index'))->assertOk()
            ->assertInertia(fn (Assert $page) => $page->component('floorplans/Index')->has('plans', 1)->where('plans.0.title', 'Cottage')->where('plans.0.walls', 1));
        $this->actingAs($user)->get(route('houses.index'))->assertOk()
            ->assertInertia(fn (Assert $page) => $page->component('houses/Index')->has('plans', 1));
        $this->actingAs($user)->get(route('boards.index'))->assertOk()
            ->assertInertia(fn (Assert $page) => $page->where('boards', fn ($boards) => collect($boards)->pluck('title')->all() === ['Ideas']));

        $board = Board::where('kind', Board::FLOOR_PLAN)->sole();
        $this->actingAs($user)->get(route('houses.show', $board))->assertOk()
            ->assertInertia(fn (Assert $page) => $page->component('houses/Show')->where('can_edit', true)->has('board.content.items', 1));
    }

    public function test_its_settings_change_in_their_ranges_and_only_by_whoever_may()
    {
        $owner = User::factory()->create();
        $this->actingAs($owner)->post(route('floorplans.store'), []);
        $board = Board::sole();

        $this->actingAs($owner)->patch(route('floorplans.update', $board), [
            'storeys' => [['id' => 'ground', 'name' => 'Ground', 'elevation' => 0, 'height' => 300], ['id' => 'floor2', 'name' => 'Upstairs', 'elevation' => 300, 'height' => 280]],
            'north' => 15,
        ])->assertRedirect();
        $board->refresh();
        $this->assertSame(['Ground', 'Upstairs'], array_column($board->plan['storeys'], 'name'));
        $this->assertEquals(15, $board->plan['north']);
        // A roof not mentioned stays as it was
        $this->assertSame('hip', $board->plan['roof']['kind']);

        $this->actingAs($owner)->patch(route('floorplans.update', $board), ['roof' => ['pitch' => 80]])->assertSessionHasErrors('roof.pitch');

        $stranger = User::factory()->create();
        $this->actingAs($stranger)->patch(route('floorplans.update', $board), ['north' => 90])->assertForbidden();
    }

    public function test_a_house_described_by_its_rooms_is_made_as_the_page_makes_it()
    {
        $cases = json_decode((string) file_get_contents(base_path('tests/fixtures/floorplan-descriptions.json')), true)['cases'];

        foreach ($cases as $case) {
            $items = FromRooms::build($case['house'])['items'];
            $of = fn (string ...$kinds) => array_values(array_filter($items, fn ($item) => in_array($item['kind'], $kinds, true)));

            $this->assertEquals($case['expect']['walls'], array_map(fn ($wall) => [$wall['plan']['a']['x'], $wall['plan']['a']['y'], $wall['plan']['b']['x'], $wall['plan']['b']['y'], $wall['plan']['thickness'], $wall['plan']['height'] ?? null], $of('wall')), $case['name']);
            $this->assertEquals($case['expect']['openings'], array_map(fn ($one) => [$one['kind'], $one['plan']['at'], $one['plan']['side'], $one['plan']['width'], $one['plan']['sill']], $of('door', 'window')), $case['name']);
            $this->assertEquals($case['expect']['stairs'], array_map(fn ($one) => [$one['x'], $one['y'], $one['width'], $one['height'], $one['rotation']], $of('stair')), $case['name']);
            $this->assertEquals($case['expect']['furniture'], array_map(fn ($one) => [$one['x'], $one['y'], $one['rotation']], $of('furniture')), $case['name']);
        }
    }

    public function test_an_agent_makes_a_house_reads_it_and_adds_a_room_beside_it()
    {
        $user = User::factory()->create();
        $house = ['storeys' => [[
            'name' => 'Ground floor',
            'height' => 3,
            'rooms' => [['name' => 'Living room', 'use' => 'living', 'rect' => [0, 0, 5, 4]]],
            'doors' => [['at' => [2.5, 0], 'width' => 0.9, 'into' => 'Living room']],
            'windows' => [['at' => [5, 2], 'width' => 1.5]],
            'furniture' => [['piece' => 'sofa-3', 'at' => [2.5, 3]]],
        ]]];

        $made = $this->answerOf(UserServer::actingAs($user)->tool(CreateFloorPlan::class, ['title' => 'Small house', 'house' => $house]));
        $board = Board::sole();
        // It answers with what it came to, not every piece
        $this->assertSame([[$this->roomId($board), 'Living room', 'living']], $made['storeys'][0]['rooms']['rows']);
        $this->assertSame(['wall' => 4, 'room' => 1, 'door' => 1, 'window' => 1, 'furniture' => 1], $made['storeys'][0]['counts']);
        $this->assertSame(['sofa-3' => 1], $made['storeys'][0]['furniture']);
        $this->assertArrayNotHasKey('walls', $made['storeys'][0]);
        $this->assertSame(Board::FLOOR_PLAN, $board->kind);
        $this->assertSame(['wall' => 4, 'room' => 1, 'door' => 1, 'window' => 1, 'furniture' => 1], array_count_values(array_column($board->content['items'], 'kind')));

        // Read back in metres, x east and y north
        $read = $this->answerOf(UserServer::actingAs($user)->tool(GetFloorPlan::class, ['ref_id' => $board->ref_id]));
        $ground = $read['storeys'][0];
        $this->assertSame('hip', $read['roof']['kind']);
        $this->assertSame(['id', 'a', 'b', 'thick_cm', 'outside', 'height_cm', 'piers'], $ground['walls']['columns']);
        $this->assertContains([0, 0], array_column($this->rowsOf($ground['walls']), 'a'));
        // A door's middle on its wall, its style and sill the usual (left out)
        $this->assertSame([2.5, 0], $this->rowsOf($ground['openings'])[0]['at']);
        $this->assertCount(6, $ground['openings']['rows'][0]);
        // A piece at its catalogue size, unturned: just its id and middle
        $this->assertSame([[collect($board->content['items'])->firstWhere('kind', 'furniture')['id'], [2.5, 3]]], $ground['furniture']['pieces']['sofa-3']);

        // A bedroom against its east wall shares it, and its door goes in that wall
        UserServer::actingAs($user)->tool(UpdateFloorPlan::class, [
            'ref_id' => $board->ref_id,
            'add' => ['storeys' => [[
                'id' => 'ground',
                'rooms' => [['name' => 'Bedroom', 'use' => 'bedroom', 'rect' => [5, 0, 8, 4]]],
                'doors' => [['at' => [5, 3], 'width' => 0.8, 'into' => 'Bedroom']],
            ]]],
            'change' => [['id' => $this->roomId($board), 'name' => 'Lounge']],
        ])->assertOk();

        $items = $board->refresh()->content['items'];
        $kinds = array_count_values(array_column($items, 'kind'));
        // Three new walls, not four: the one between was there
        $this->assertSame(7, $kinds['wall']);
        $this->assertSame(['Lounge', 'Bedroom'], array_column(array_values(array_filter($items, fn ($item) => $item['kind'] === 'room')), 'text'));
        $eastWall = collect($items)->first(fn ($item) => $item['kind'] === 'wall' && $item['plan']['a']['x'] == 500 && $item['plan']['b']['x'] == 500);
        $this->assertSame($eastWall['id'], collect($items)->filter(fn ($item) => $item['kind'] === 'door')->last()['plan']['wall']);

        // A wall taken away takes its window with it
        $window = collect($items)->firstWhere('kind', 'window');
        UserServer::actingAs($user)->tool(UpdateFloorPlan::class, ['ref_id' => $board->ref_id, 'remove' => [$window['plan']['wall']]])->assertOk();
        $this->assertNotContains($window['id'], array_column($board->refresh()->content['items'], 'id'));
    }

    private function roomId(Board $board): string
    {
        return collect($board->content['items'])->firstWhere('kind', 'room')['id'];
    }

    /** A warehouse yard: a hall, racks, a forklift and a parking lot. */
    private function warehouse(User $user): Board
    {
        UserServer::actingAs($user)->tool(CreateFloorPlan::class, ['house' => ['storeys' => [
            [
                'height' => 8,
                'rooms' => [['name' => 'Hall', 'use' => 'storage', 'floor' => 'concrete', 'rect' => [0, 0, 30, 50]], ['name' => 'Office', 'use' => 'office', 'rect' => [24, 0, 30, 6]]],
                'furniture' => [
                    ['piece' => 'stock-rack', 'at' => [5, 10]],
                    ['piece' => 'stock-rack', 'at' => [5, 40], 'turn' => 90],
                    ['piece' => 'forklift', 'at' => [15, 25]],
                ],
            ],
            ['id' => 'mezz', 'name' => 'Mezzanine', 'height' => 3, 'rooms' => [['name' => 'Store', 'use' => 'storage', 'rect' => [0, 0, 10, 10]]]],
        ]]])->assertOk();

        return Board::sole();
    }

    public function test_an_agent_reads_a_summary_first_then_only_the_parts_it_asks_for()
    {
        $user = User::factory()->create();
        $board = $this->warehouse($user);
        $read = fn (array $arguments) => $this->answerOf(UserServer::actingAs($user)->tool(GetFloorPlan::class, ['ref_id' => $board->ref_id, ...$arguments]));

        $summary = $read(['parts' => ['summary']]);
        $this->assertSame(['ground', 'mezz'], array_column($summary['storeys'], 'id'));
        $this->assertSame(['Hall', 'Office'], array_column($summary['storeys'][0]['rooms']['rows'], 1));
        $this->assertSame(['stock-rack' => 2, 'forklift' => 1], $summary['storeys'][0]['furniture']);
        $this->assertSame([0, 0, 30, 50], $summary['storeys'][0]['extent']);
        $this->assertArrayHasKey('roof', $summary);
        $this->assertArrayNotHasKey('walls', $summary['storeys'][0]);

        // One storey: no roof, north or site, and only that storey
        $one = $read(['storey' => 'mezz', 'parts' => ['rooms']]);
        $this->assertArrayNotHasKey('roof', $one);
        $this->assertSame(['mezz'], array_column($one['storeys'], 'id'));
        $this->assertSame(['rooms'], array_keys(array_diff_key($one['storeys'][0], array_flip(['id', 'name', 'elevation', 'height']))));

        // A box: only what has its middle in it
        $box = $read(['storey' => 'ground', 'within' => [0, 0, 13, 20]]);
        $this->assertSame(['stock-rack'], array_keys($box['storeys'][0]['furniture']['pieces']));
        $this->assertCount(1, $box['storeys'][0]['furniture']['pieces']['stock-rack']);
        $this->assertSame([[[0, 0], [24, 0]]], array_map(fn ($wall) => [$wall['a'], $wall['b']], $this->rowsOf($box['storeys'][0]['walls'])));
        $this->assertArrayNotHasKey('rooms', $box['storeys'][0]);

        // Some pieces: only furniture, only those
        $racks = $read(['pieces' => ['forklift']]);
        $this->assertSame(['forklift'], array_keys($racks['storeys'][0]['furniture']['pieces']));
        $this->assertArrayNotHasKey('walls', $racks['storeys'][0]);
        $this->assertSame([15, 25], $racks['storeys'][0]['furniture']['pieces']['forklift'][0][1]);

        // A turned piece says so; a room's floor not the usual says so
        $all = $read(['storey' => 'ground', 'parts' => ['furniture', 'rooms']]);
        $this->assertSame([5, 40], $all['storeys'][0]['furniture']['pieces']['stock-rack'][1][1]);
        $this->assertSame(90, $all['storeys'][0]['furniture']['pieces']['stock-rack'][1][2]);
        $this->assertSame('concrete', $this->rowsOf($all['storeys'][0]['rooms'])[0]['floor']);
        $this->assertNull($this->rowsOf($all['storeys'][0]['rooms'])[1]['floor']);

        UserServer::actingAs($user)->tool(GetFloorPlan::class, ['ref_id' => $board->ref_id, 'storey' => 'attic'])->assertHasErrors(['No storey is "attic"']);
    }

    public function test_a_change_answers_with_only_what_it_did_and_rooms_take_a_ceiling_of_their_own()
    {
        $user = User::factory()->create();
        $board = $this->warehouse($user);
        $items = collect($board->content['items']);
        $walls = $items->where('kind', 'wall')->where('plan.storey', 'ground')->pluck('id')->take(2)->values()->all();
        $office = $items->firstWhere('text', 'Office')['id'];

        $answer = $this->answerOf(UserServer::actingAs($user)->tool(UpdateFloorPlan::class, [
            'ref_id' => $board->ref_id,
            'change' => [
                ['id' => $walls[0], 'height_cm' => 310],
                ['id' => $walls[1], 'height_cm' => 310],
                ['id' => $office, 'ceiling_cm' => 280],
            ],
            'add' => ['storeys' => [['id' => 'ground', 'furniture' => [['piece' => 'forklift', 'at' => [20, 25]]]]]],
        ]));

        $this->assertSame([$walls[0], $walls[1], $office], $answer['changed']);
        $this->assertCount(1, $answer['added']);
        $this->assertSame([], $answer['removed']);
        $this->assertArrayNotHasKey('roof', $answer);
        // Only the pieces it touched, as get-floor-plan's tables
        $ground = $answer['storeys'][0];
        $this->assertCount(1, $answer['storeys']);
        $this->assertSame([310, 310], array_column($this->rowsOf($ground['walls']), 'height_cm'));
        $this->assertSame([[$office, 'Office', 'office', [27, 3], null, 280]], $ground['rooms']['rows']);
        $this->assertSame([[$answer['added'][0], [20, 25]]], $ground['furniture']['pieces']['forklift']);
        $this->assertArrayNotHasKey('openings', $ground);

        $kept = collect($board->refresh()->content['items'])->keyBy('id');
        $this->assertEquals(280, $kept[$office]['plan']['ceiling']);
        $this->assertEquals([310, 310], [$kept[$walls[0]]['plan']['height'], $kept[$walls[1]]['plan']['height']]);

        // 0 takes its own ceiling away again
        UserServer::actingAs($user)->tool(UpdateFloorPlan::class, ['ref_id' => $board->ref_id, 'change' => [['id' => $office, 'ceiling_cm' => 0]]])->assertOk();
        $this->assertArrayNotHasKey('ceiling', collect($board->refresh()->content['items'])->firstWhere('id', $office)['plan']);
    }

    public function test_a_fence_or_hedge_as_furniture_along_a_path_is_laid_as_fences_and_a_parking_lot_sized_to_its_box()
    {
        $user = User::factory()->create();
        $board = $this->warehouse($user);

        UserServer::actingAs($user)->tool(UpdateFloorPlan::class, [
            'ref_id' => $board->ref_id,
            'add' => ['storeys' => [['id' => 'ground', 'furniture' => [
                ['piece' => 'fence', 'path' => [[0, -12], [10, -12], [10, -7]]],
                ['piece' => 'hedge', 'path' => [[-2, 0], [-2, 120]]],
                ['piece' => 'parking-lot', 'rect' => [0, -10, 20, 0]],
            ]]]],
        ])->assertOk();

        $items = collect($board->refresh()->content['items']);
        // The old shorthand: a fence a leg, joined, in the piece's style
        $fences = $items->where('kind', 'fence')->values();
        $this->assertSame(['mesh', 'mesh', 'hedge'], $fences->pluck('plan.style')->all());
        $this->assertEquals([['x' => 0, 'y' => 1200], ['x' => 1000, 'y' => 1200]], [$fences[0]['plan']['a'], $fences[0]['plan']['b']]);
        $this->assertEquals($fences[0]['plan']['b'], $fences[1]['plan']['a']);
        // A fence is never split, however long; a hedge is thick
        $this->assertEquals([['x' => -200, 'y' => 0], ['x' => -200, 'y' => -12000], 60], [$fences[2]['plan']['a'], $fences[2]['plan']['b'], $fences[2]['plan']['thickness']]);
        $this->assertSame([], $items->where('kind', 'furniture')->whereIn('plan.piece', ['fence', 'hedge'])->all());
        $lot = $items->firstWhere('plan.piece', 'parking-lot');
        $this->assertEquals([0, 0, 2000, 1000, 0], [$lot['x'], $lot['y'], $lot['width'], $lot['height'], $lot['rotation']]);

        // Read back by its middle
        $read = $this->answerOf(UserServer::actingAs($user)->tool(GetFloorPlan::class, ['ref_id' => $board->ref_id, 'pieces' => ['parking-lot']]));
        $this->assertSame([[10, -5], null, 20, 10], array_slice($read['storeys'][0]['furniture']['pieces']['parking-lot'][0], 1));

        // Each laid only its own way
        UserServer::actingAs($user)->tool(UpdateFloorPlan::class, ['ref_id' => $board->ref_id, 'add' => ['storeys' => [['id' => 'ground', 'furniture' => [['piece' => 'sofa-3', 'path' => [[0, 0], [2, 0]]]]]]]])
            ->assertHasErrors(['"path" is for fence, hedge']);
        UserServer::actingAs($user)->tool(UpdateFloorPlan::class, ['ref_id' => $board->ref_id, 'add' => ['storeys' => [['id' => 'ground', 'furniture' => [['piece' => 'fence', 'rect' => [0, 0, 2, 2]]]]]]])
            ->assertHasErrors(['"rect" is for']);
        UserServer::actingAs($user)->tool(UpdateFloorPlan::class, ['ref_id' => $board->ref_id, 'add' => ['storeys' => [['id' => 'ground', 'furniture' => [['piece' => 'fence', 'path' => [[0, 0]]]]]]]])
            ->assertHasErrors(['2 to 200 points']);
    }

    public function test_a_gate_goes_in_a_fence_and_a_door_in_a_wall_never_the_other_way()
    {
        $user = User::factory()->create();
        $fence = ['id' => 'f1', 'kind' => 'fence', 'plan' => ['storey' => 'ground', 'a' => ['x' => 0, 'y' => 1000], 'b' => ['x' => 2000, 'y' => 1000]]];
        $gate = ['id' => 'g1', 'kind' => 'gate', 'plan' => ['storey' => 'ground', 'wall' => 'f1', 'at' => 1990, 'width' => 600]];

        $this->actingAs($user)->post(route('floorplans.store'), ['items' => [$gate, $this->wall('w1', [0, 0], [400, 0]), $fence]])->assertRedirect();
        $items = array_column(Board::sole()->content['items'], null, 'id');
        // A fence with no style is a mesh one, its thickness the style's; its box as a wall's
        $this->assertEquals(['storey' => 'ground', 'a' => ['x' => 0, 'y' => 1000], 'b' => ['x' => 2000, 'y' => 1000], 'thickness' => 10, 'style' => 'mesh'], $items['f1']['plan']);
        $this->assertEquals([-5, 995, 2010, 10, 0], [$items['f1']['x'], $items['f1']['y'], $items['f1']['width'], $items['f1']['height'], $items['f1']['rotation']]);
        // The gate kept on its fence, a sliding one 2 m tall, its box as a door's
        $this->assertEquals(['storey' => 'ground', 'wall' => 'f1', 'at' => 1990, 'width' => 600, 'height' => 200, 'sill' => 0, 'style' => 'sliding', 'hinge' => 'a', 'side' => 'left'], $items['g1']['plan']);
        $this->assertEquals([1385, 395, 1210, 1210], [$items['g1']['x'], $items['g1']['y'], $items['g1']['width'], $items['g1']['height']]);

        $this->actingAs($user)->post(route('floorplans.store'), ['items' => [$this->wall('w1', [0, 0], [400, 0]), [...$gate, 'plan' => [...$gate['plan'], 'wall' => 'w1']]]])
            ->assertSessionHasErrors(['items' => 'A gate goes in a fence, and "w1" is a wall: put a door in it.']);
        $this->actingAs($user)->post(route('floorplans.store'), ['items' => [$fence, ['kind' => 'door', 'plan' => ['wall' => 'f1', 'at' => 100]]]])
            ->assertSessionHasErrors(['items' => 'A door goes in a wall, and "f1" is a fence: put a gate in it.']);
        $this->actingAs($user)->post(route('floorplans.store'), ['items' => [$gate]])
            ->assertSessionHasErrors(['items' => 'A gate is on fence "f1", which isn\'t in the plan.']);
        $this->assertSame(1, Board::count());
    }

    public function test_an_agent_fences_a_yard_puts_gates_in_it_reads_them_and_takes_a_fence_away_with_its_gates()
    {
        $user = User::factory()->create();
        UserServer::actingAs($user)->tool(CreateFloorPlan::class, ['house' => ['storeys' => [[
            'rooms' => [['name' => 'Hall', 'use' => 'storage', 'rect' => [0, 0, 10, 10]]],
            'fences' => [
                ['path' => [[-5, -5], [15, -5], [15, 15], [-5, 15]], 'closed' => true],
                ['path' => [[-5, -10], [15, -10]], 'style' => 'palisade', 'height' => 1.8],
            ],
            'gates' => [['at' => [5, -4.5], 'width' => 6], ['at' => [15.3, 5], 'width' => 1.2, 'style' => 'swing', 'height' => 1.5]],
        ]]]])->assertOk();
        $board = Board::sole();
        $items = collect($board->content['items']);

        // A fence a leg, the closed one joined back to its first point, each end shared exactly
        $fences = $items->where('kind', 'fence')->values();
        $this->assertCount(5, $fences);
        foreach ([[0, 1], [1, 2], [2, 3], [3, 0]] as [$one, $next]) {
            $this->assertSame($fences[$one]['plan']['b'], $fences[$next]['plan']['a']);
        }
        $this->assertEquals(['palisade', 180, 10], [$fences[4]['plan']['style'], $fences[4]['plan']['height'], $fences[4]['plan']['thickness']]);
        // Fences close no room: the hall still has its four walls
        $this->assertCount(4, $items->where('kind', 'wall'));

        // Each gate in the fence nearest, at the point along it
        $gates = $items->where('kind', 'gate')->values();
        $this->assertEquals([$fences[0]['id'], 1000, 600, 'sliding'], [$gates[0]['plan']['wall'], $gates[0]['plan']['at'], $gates[0]['plan']['width'], $gates[0]['plan']['style']]);
        $this->assertEquals([$fences[1]['id'], 1000, 120, 150, 'swing'], [$gates[1]['plan']['wall'], $gates[1]['plan']['at'], $gates[1]['plan']['width'], $gates[1]['plan']['height'], $gates[1]['plan']['style']]);

        // Counted in the summary, read as tables of their own
        $summary = $this->answerOf(UserServer::actingAs($user)->tool(GetFloorPlan::class, ['ref_id' => $board->ref_id, 'parts' => ['summary']]));
        $this->assertSame([5, 2], [$summary['storeys'][0]['counts']['fence'], $summary['storeys'][0]['counts']['gate']]);
        $read = $this->answerOf(UserServer::actingAs($user)->tool(GetFloorPlan::class, ['ref_id' => $board->ref_id]));
        $ground = $read['storeys'][0];
        $this->assertSame(['id', 'a', 'b', 'style', 'height_cm', 'thick_cm'], $ground['fences']['columns']);
        $this->assertSame([$fences[0]['id'], [-5, -5], [15, -5]], $ground['fences']['rows'][0]);
        $this->assertSame([$fences[4]['id'], [-5, -10], [15, -10], 'palisade', 180], $ground['fences']['rows'][4]);
        $this->assertSame(['id', 'fence', 'at', 'width', 'style', 'height'], $ground['gates']['columns']);
        $this->assertSame([[$gates[0]['id'], $fences[0]['id'], [5, -5], 6], [$gates[1]['id'], $fences[1]['id'], [15, 5], 1.2, 'swing', 1.5]], $ground['gates']['rows']);
        $this->assertSame(['fences'], array_keys(array_diff_key($this->answerOf(UserServer::actingAs($user)->tool(GetFloorPlan::class, ['ref_id' => $board->ref_id, 'parts' => ['fences']]))['storeys'][0], array_flip(['id', 'name', 'elevation', 'height']))));

        // Changed: a fence's style takes that style's thickness, a gate moved along its fence
        UserServer::actingAs($user)->tool(UpdateFloorPlan::class, ['ref_id' => $board->ref_id, 'change' => [
            ['id' => $fences[4]['id'], 'style' => 'hedge', 'height_cm' => 0],
            ['id' => $gates[0]['id'], 'at' => [2, -6], 'style' => 'swing'],
        ]])->assertOk();
        $now = collect($board->refresh()->content['items'])->keyBy('id');
        $this->assertEquals(['storey' => 'ground', 'a' => ['x' => -500, 'y' => 1000], 'b' => ['x' => 1500, 'y' => 1000], 'thickness' => 60, 'style' => 'hedge'], $now[$fences[4]['id']]['plan']);
        $this->assertEquals([700, 'swing'], [$now[$gates[0]['id']]['plan']['at'], $now[$gates[0]['id']]['plan']['style']]);

        // A gate far from any fence is refused in words
        UserServer::actingAs($user)->tool(UpdateFloorPlan::class, ['ref_id' => $board->ref_id, 'add' => ['storeys' => [['id' => 'ground', 'gates' => [['at' => [5, 5], 'width' => 3]]]]]])
            ->assertHasErrors(['A gate at [5, 5] is on no fence']);
        // ...one near a fence already there goes in it
        $added = $this->answerOf(UserServer::actingAs($user)->tool(UpdateFloorPlan::class, ['ref_id' => $board->ref_id, 'add' => ['storeys' => [['id' => 'ground', 'gates' => [['at' => [-5.5, 5], 'width' => 3]]]]]]));
        $this->assertSame($fences[3]['id'], collect($board->refresh()->content['items'])->firstWhere('id', $added['added'][0])['plan']['wall']);

        // A fence taken away takes its gates with it
        $answer = $this->answerOf(UserServer::actingAs($user)->tool(UpdateFloorPlan::class, ['ref_id' => $board->ref_id, 'remove' => [$fences[0]['id']]]));
        $this->assertEqualsCanonicalizing([$fences[0]['id'], $gates[0]['id']], $answer['removed']);
        $this->assertSame([$gates[1]['id'], $added['added'][0]], collect($board->refresh()->content['items'])->where('kind', 'gate')->pluck('id')->values()->all());
    }

    public function test_pieces_taken_away_and_added_in_one_change_never_share_an_id()
    {
        $user = User::factory()->create();
        $house = ['storeys' => [[
            'rooms' => [['name' => 'Hall', 'use' => 'hall', 'rect' => [0, 0, 6, 4]]],
            'furniture' => [['piece' => 'column', 'at' => [0, 0]], ['piece' => 'column', 'at' => [6, 0]]],
        ]]];
        UserServer::actingAs($user)->tool(CreateFloorPlan::class, ['house' => $house])->assertOk();
        $board = Board::sole();
        $old = collect($board->content['items'])->where('kind', 'furniture')->pluck('id')->all();

        UserServer::actingAs($user)->tool(UpdateFloorPlan::class, [
            'ref_id' => $board->ref_id,
            'remove' => $old,
            'add' => ['storeys' => [['id' => 'ground', 'rooms' => [], 'furniture' => [
                ['piece' => 'concrete-column', 'at' => [0.1, 0.075]],
                ['piece' => 'concrete-column', 'at' => [5.9, 0.075]],
            ]]]],
        ])->assertOk();

        $now = collect($board->refresh()->content['items'])->where('kind', 'furniture');
        $this->assertSame(['concrete-column', 'concrete-column'], $now->pluck('plan.piece')->values()->all());
        $this->assertEmpty(array_intersect($old, $now->pluck('id')->all()));
    }

    public function test_a_storey_made_lower_carries_the_storeys_above_down_with_it()
    {
        $user = User::factory()->create();
        $hall = ['rooms' => [['name' => 'Hall', 'use' => 'hall', 'rect' => [0, 0, 6, 4]]]];
        $house = ['storeys' => [
            ['name' => 'Ground floor', 'height' => 4, ...$hall],
            ['name' => 'Mezzanine', 'height' => 4, ...$hall],
        ]];
        UserServer::actingAs($user)->tool(CreateFloorPlan::class, ['house' => $house])->assertOk();
        $board = Board::sole();
        [$ground, $mezzanine] = $board->plan['storeys'];
        $this->assertEquals(400, $mezzanine['elevation']);

        UserServer::actingAs($user)->tool(UpdateFloorPlan::class, [
            'ref_id' => $board->ref_id,
            'settings' => ['storeys' => [['id' => $ground['id'], 'height' => 3]]],
        ])->assertOk();

        $storeys = collect($board->refresh()->plan['storeys'])->keyBy('id');
        $this->assertEquals([0, 300], [$storeys[$ground['id']]['elevation'], $storeys[$ground['id']]['height']]);
        $this->assertEquals([300, 400], [$storeys[$mezzanine['id']]['elevation'], $storeys[$mezzanine['id']]['height']]);
    }

    public function test_an_agent_is_told_in_words_when_a_door_is_on_no_wall()
    {
        $user = User::factory()->create();

        UserServer::actingAs($user)->tool(CreateFloorPlan::class, ['house' => ['storeys' => [[
            'rooms' => [['name' => 'Hall', 'use' => 'hall', 'rect' => [0, 0, 2, 2]]],
            'doors' => [['at' => [1, 1], 'width' => 0.8]],
        ]]]])->assertHasErrors(['is on no wall']);

        $this->assertSame(0, Board::count());
    }

    public function test_an_agent_places_furniture_declaratively_against_walls_and_beside_pieces()
    {
        $user = User::factory()->create();
        $house = ['storeys' => [[
            'name' => 'Ground floor',
            'height' => 3,
            'rooms' => [
                [
                    'name' => 'Bedroom',
                    'use' => 'bedroom',
                    'rect' => [0, 4, 6, 8],
                    'furniture' => [
                        ['piece' => 'bed-queen', 'against' => 'north'],
                        ['piece' => 'nightstand', 'beside' => 'bed-queen', 'side' => 'both'],
                        ['piece' => 'wardrobe', 'against' => 'west', 'align' => 'south'],
                    ],
                ],
                [
                    'name' => 'Living room',
                    'use' => 'living',
                    'rect' => [0, 0, 6, 4],
                    'furniture' => [
                        ['piece' => 'sofa-3', 'against' => 'north'],
                        ['piece' => 'coffee-table', 'in_front_of' => 'sofa-3'],
                        ['piece' => 'tv-unit', 'against' => 'south'],
                    ],
                ],
            ],
            'furniture' => [
                ['piece' => 'counter', 'room' => 'Living room', 'against' => 'east', 'chain' => ['stove', 'sink']],
            ],
        ]]];

        $made = $this->answerOf(UserServer::actingAs($user)->tool(CreateFloorPlan::class, ['title' => 'Declarative house', 'house' => $house]));
        $board = Board::sole();

        $this->assertEquals(['nightstand' => 2, 'bed-queen' => 1, 'wardrobe' => 1, 'sofa-3' => 1, 'coffee-table' => 1, 'tv-unit' => 1, 'counter' => 1, 'stove' => 1, 'sink' => 1], $made['storeys'][0]['furniture']);

        $items = collect($board->content['items'])->keyBy('id');
        $pieces = collect($board->content['items'])->where('kind', 'furniture');

        // Bed is centered in Bedroom (x: 0..6, center = 300 cm), flush to north wall (y: 8, exterior wall 20cm, inner face = 7.9m)
        $bed = $pieces->firstWhere('plan.piece', 'bed-queen');
        $this->assertNotNull($bed);
        $this->assertEquals(0, $bed['rotation']); // Facing south
        // Nightstands are placed on both sides of the bed, aligned to headboard
        $nightstands = $pieces->where('plan.piece', 'nightstand')->values();
        $this->assertCount(2, $nightstands);
        $this->assertLessThan($bed['x'], $nightstands[0]['x']);
        $this->assertGreaterThan($bed['x'], $nightstands[1]['x']);

        // Kitchen counter, stove, sink chained along east wall
        $counter = $pieces->firstWhere('plan.piece', 'counter');
        $stove = $pieces->firstWhere('plan.piece', 'stove');
        $sink = $pieces->firstWhere('plan.piece', 'sink');
        $this->assertNotNull($counter);
        $this->assertNotNull($stove);
        $this->assertNotNull($sink);
        // They are turned 90 to face West
        $this->assertEquals(90, $counter['rotation']);
        $this->assertEquals(90, $stove['rotation']);
        $this->assertEquals(90, $sink['rotation']);
    }
}
