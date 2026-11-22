<?php

namespace Tests\Feature;

use App\Mcp\Servers\UserServer;
use App\Mcp\Tools\Boards\UpdateFloorPlan;
use App\Models\Board\Board;
use App\Models\Board\BoardShape;
use App\Models\Project;
use App\Models\User;
use App\Support\FloorPlan\PlanItems;
use App\Support\FloorPlan\RoomTypes;
use App\Support\FloorPlan\WallMerge;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

/**
 * Room types (#187): a room kept to put on any plan, its rooms put down as
 * copies or following it -- put down again on the person's other plans when
 * it is updated -- and walls lying on each other made one (merge).
 */
class FloorPlanRoomTypesTest extends TestCase
{
    use RefreshDatabase;

    /** @return array{cases: list<array<string, mixed>>} */
    private function cases(): array
    {
        return json_decode((string) file_get_contents(base_path('tests/fixtures/room-type-placements.json')), true);
    }

    /** Two values the same, numbers within a fiftieth of a centimetre. */
    private function assertAlike(mixed $expected, mixed $actual, string $where): void
    {
        if (is_array($expected) && is_array($actual)) {
            $this->assertEqualsCanonicalizing(array_map('strval', array_keys($expected)), array_map('strval', array_keys($actual)), "{$where}: its fields");

            foreach ($expected as $key => $value) {
                $this->assertAlike($value, $actual[$key], "{$where}.{$key}");
            }

            return;
        }

        if (is_numeric($expected) && is_numeric($actual) && ! is_string($expected)) {
            $this->assertEqualsWithDelta((float) $expected, (float) $actual, 0.02, $where);

            return;
        }

        $this->assertSame($expected, $actual, $where);
    }

    public function test_a_type_is_put_down_and_put_down_again_as_the_page_does()
    {
        foreach ($this->cases()['cases'] as $case) {
            $n = 0;
            $ids = function () use (&$n) {
                return 'n'.(++$n);
            };

            $got = isset($case['place'])
                ? RoomTypes::place($case['type'], $case['place'], $case['walls'] ?? [], $ids)
                : RoomTypes::replaced($case['items'], $case['replace']['of'], $case['type'], $case['replace']['change'], $ids);

            // An empty map is a list to JSON's way of reading
            if (is_array($got) && isset($got['openings']) && $got['openings'] === []) {
                $got['openings'] = [];
            }

            $this->assertAlike($case['expected'], $got, $case['name']);
        }
    }

    public function test_a_room_in_a_warehouse_keeps_the_warehouses_wall_and_its_door_goes_into_it()
    {
        $walls = [
            'north' => ['a' => ['x' => 0, 'y' => 0], 'b' => ['x' => 2000, 'y' => 0], 'thickness' => 20, 'exterior' => true],
            'o-top' => ['a' => ['x' => 0, 'y' => 12], 'b' => ['x' => 400, 'y' => 12], 'thickness' => 10],
            'o-right' => ['a' => ['x' => 400, 'y' => 12], 'b' => ['x' => 400, 'y' => 312], 'thickness' => 10],
        ];
        $door = ['wall' => 'o-top', 'at' => 200, 'width' => 80, 'hinge' => 'a', 'side' => 'left'];

        $merged = WallMerge::merge($walls, ['d1' => $door], fn () => 'new');

        $this->assertSame(['o-top'], $merged['removed']);
        $this->assertEquals(['x' => 400, 'y' => 0], $merged['changed']['o-right']['a']);
        $this->assertSame('north', $merged['openings']['d1']['wall']);
        $this->assertEqualsWithDelta(200, $merged['openings']['d1']['at'], 0.01);
    }

    public function test_a_plans_cleaning_keeps_a_pieces_tag_and_drops_a_broken_one()
    {
        $clean = PlanItems::clean([
            ['id' => 'w1', 'kind' => 'wall', 'plan' => ['storey' => 'ground', 'a' => ['x' => 0, 'y' => 0], 'b' => ['x' => 400, 'y' => 0], 'thickness' => 10,
                'type' => ['ref' => 'abc', 'of' => 'r1', 'rev' => 3, 'follow' => true, 'at' => ['x' => 0, 'y' => 0], 'turn' => 45, 'flip' => 0, 'part' => 'w1', 'extra' => 'x']]],
            ['id' => 'w2', 'kind' => 'wall', 'plan' => ['storey' => 'ground', 'a' => ['x' => 0, 'y' => 0], 'b' => ['x' => 0, 'y' => 300], 'thickness' => 10, 'type' => ['of' => 'r1']]],
        ], ['ground']);

        $this->assertSame(['ref' => 'abc', 'of' => 'r1', 'rev' => 3, 'follow' => true, 'at' => ['x' => 0.0, 'y' => 0.0], 'turn' => 0, 'flip' => false, 'part' => 'w1'], $clean[0]['plan']['type']);
        $this->assertArrayNotHasKey('type', $clean[1]['plan']);
    }

    /** A plan with a room put down from `$type`, at `$x`, following it or a copy. */
    private function planWith(User|Project $owner, User $by, BoardShape $type, float $x, bool $follow, string $of = 'room1'): Board
    {
        $n = 0;
        $items = RoomTypes::place(RoomTypes::shapeOf($type), ['at' => ['x' => $x, 'y' => 0], 'turn' => 0, 'flip' => false, 'follow' => $follow, 'storey' => 'ground', 'of' => $of], [], function () use (&$n) {
            return 'p'.(++$n);
        });
        $board = $this->floorPlan($owner, $by);
        $board->content = ['items' => array_map(RoomTypes::asBoardItem(...), $items)];
        $board->save();

        return $board;
    }

    private function floorPlan(User|Project $owner, User $by): Board
    {
        $board = (new Board)->ownedBy($owner, $by);
        $board->title = 'House';
        $board->kind = Board::FLOOR_PLAN;
        $board->plan = ['storeys' => [['id' => 'ground', 'name' => 'Ground floor', 'elevation' => 0, 'height' => 280]]];
        $board->content = ['items' => []];
        $board->save();

        return $board;
    }

    /** @return list<array<string, mixed>> the bedroom from the shared cases, as the page sends a type */
    private function bedroom(): array
    {
        return $this->cases()['cases'][0]['type']['items'];
    }

    public function test_a_room_kept_as_a_type_is_offered_on_plans_and_not_among_the_shapes()
    {
        $user = User::factory()->create();
        $board = $this->floorPlan($user, $user);

        $made = $this->actingAs($user)->postJson(route('boards.room-types.store', $board), [
            'name' => 'Bedroom', 'items' => $this->bedroom(), 'width' => 400, 'height' => 300,
        ])->assertCreated()
            ->assertJsonPath('name', 'Bedroom')
            ->assertJsonPath('revision', 1);

        $type = BoardShape::where('ref_id', $made->json('ref_id'))->sole();
        $this->assertSame(BoardShape::ROOM, $type->kind);
        // Kept on no storey, its door still on its own wall
        $this->assertArrayNotHasKey('storey', $type->items[0]['plan']);
        $door = collect($type->items)->firstWhere('kind', 'door');
        $this->assertContains($door['plan']['wall'], collect($type->items)->where('kind', 'wall')->pluck('id')->all());

        $this->actingAs($user)->getJson(route('boards.room-types.index', $board))->assertOk()->assertJsonPath('types.0.name', 'Bedroom');
        $this->actingAs($user)->getJson(route('boards.shapes.index', $board))->assertOk()->assertJsonCount(0, 'shapes');

        // A door on a wall it hasn't is refused in words
        $this->actingAs($user)->postJson(route('boards.room-types.store', $board), [
            'name' => 'Broken', 'width' => 100, 'height' => 100,
            'items' => [['id' => 'o1', 'kind' => 'door', 'plan' => ['wall' => 'nowhere', 'at' => 50]]],
        ])->assertJsonValidationErrors('items');
    }

    public function test_updating_a_type_puts_its_following_rooms_down_again_on_other_plans_and_leaves_copies_be()
    {
        $user = User::factory()->create();
        $type = (new BoardShape(['kind' => BoardShape::ROOM, 'name' => 'Bedroom', 'items' => $this->bedroom(), 'width' => 400, 'height' => 300]))->ownedBy($user, $user);
        $type->save();
        $from = $this->planWith($user, $user, $type, 0, true);
        $following = $this->planWith($user, $user, $type, 1000, true);
        $copy = $this->planWith($user, $user, $type, 2000, false);
        $stranger = User::factory()->create();
        $theirs = $this->planWith($stranger, $stranger, $type, 0, true);

        $wardrobe = ['id' => 'p9', 'kind' => 'furniture', 'x' => 300, 'y' => 20, 'width' => 60, 'height' => 120, 'rotation' => 0, 'text' => '', 'plan' => ['piece' => 'wardrobe', 'height' => 200]];
        $this->actingAs($user)->putJson(route('room-types.update', $type), [
            'items' => [...$this->bedroom(), $wardrobe], 'width' => 400, 'height' => 300, 'board' => $from->ref_id,
        ])->assertOk()
            ->assertJsonPath('revision', 2)
            ->assertJsonPath('followed', ['plans' => 1, 'rooms' => 1]);

        $wardrobes = fn (Board $board) => collect($board->refresh()->content['items'])->where('plan.piece', 'wardrobe');
        // Where the room is on that plan, from the new revision
        $this->assertCount(1, $wardrobes($following));
        $this->assertEquals(1300, $wardrobes($following)->first()['x']);
        $this->assertSame(2, $wardrobes($following)->first()['plan']['type']['rev']);
        // The plan it came from does its own; a copy is on its own; nobody else's plan is touched
        $this->assertCount(0, $wardrobes($from));
        $this->assertCount(0, $wardrobes($copy));
        $this->assertCount(0, $wardrobes($theirs));

        // Someone else may not change it
        $this->actingAs($stranger)->putJson(route('room-types.update', $type), ['items' => $this->bedroom(), 'width' => 400, 'height' => 300])->assertForbidden();
    }

    public function test_a_projects_room_types_are_offered_on_its_plans_and_kept_for_it_by_its_editors()
    {
        $owner = User::factory()->create();
        $viewer = User::factory()->create();
        $project = Project::start($owner, 'Builders');
        $project->members()->attach($viewer, ['role' => Project::VIEWER]);
        $board = $this->floorPlan($project, $owner);

        $this->actingAs($owner)->postJson(route('boards.room-types.store', $board), [
            'name' => 'Unit', 'items' => $this->bedroom(), 'width' => 400, 'height' => 300, 'for_project' => true,
        ])->assertCreated()->assertJsonPath('shared', true);
        // A viewer changes nothing on the plan, and keeps no type from it
        $this->actingAs($viewer)->postJson(route('boards.room-types.store', $board), [
            'name' => 'Mine', 'items' => $this->bedroom(), 'width' => 400, 'height' => 300,
        ])->assertForbidden();

        $this->actingAs($viewer)->getJson(route('boards.room-types.index', $board))->assertOk()
            ->assertJsonPath('types.0.name', 'Unit')
            ->assertJsonPath('types.0.can_change', false);
    }

    public function test_an_agent_merges_a_rooms_walls_into_the_warehouses_it_was_drawn_along()
    {
        $user = User::factory()->create();
        $board = $this->floorPlan($user, $user);
        $wall = fn (string $id, array $a, array $b, int $t = 10, bool $outside = false) => ['id' => $id, 'kind' => 'wall', 'plan' => ['storey' => 'ground', 'a' => ['x' => $a[0], 'y' => $a[1]], 'b' => ['x' => $b[0], 'y' => $b[1]], 'thickness' => $t, ...($outside ? ['exterior' => true] : [])]];
        $board->content = ['items' => PlanItems::clean([
            $wall('north', [0, 0], [2000, 0], 20, true),
            $wall('west', [0, 1000], [0, 0], 20, true),
            $wall('o-top', [0, 12], [400, 12]),
            $wall('o-right', [400, 12], [400, 312]),
            $wall('o-bottom', [400, 312], [0, 312]),
            $wall('o-left', [0, 312], [0, 12]),
            ['id' => 'd1', 'kind' => 'door', 'plan' => ['storey' => 'ground', 'wall' => 'o-top', 'at' => 200, 'width' => 80]],
        ], ['ground'])];
        $board->save();

        UserServer::actingAs($user)->tool(UpdateFloorPlan::class, ['ref_id' => $board->ref_id, 'merge_walls' => ['nowhere']])
            ->assertHasErrors(['No wall of this plan is nowhere.']);

        $answer = UserServer::actingAs($user)->tool(UpdateFloorPlan::class, ['ref_id' => $board->ref_id, 'merge_walls' => ['all']]);
        $answer->assertOk();

        $items = collect($board->refresh()->content['items'])->keyBy('id');
        $this->assertFalse($items->has('o-top'));
        $this->assertFalse($items->has('o-left'));
        $this->assertSame('north', $items['d1']['plan']['wall']);
        // The office's side walls now meet the warehouse's on its line
        $this->assertEquals(['x' => 400, 'y' => 0], $items['o-right']['plan']['a']);
        $this->assertEquals(['x' => 0, 'y' => 312], $items['o-bottom']['plan']['b']);
    }
}
