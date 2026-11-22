<?php

namespace Tests\Feature;

use App\Mcp\Servers\UserServer;
use App\Mcp\Tools\Boards\GetFloorPlan;
use App\Mcp\Tools\Boards\LookAtHouse;
use App\Models\Board\Board;
use App\Models\User;
use App\Support\FloorPlan\FromRooms;
use App\Support\FloorPlan\Furniture;
use App\Support\FloorPlan\PlanItems;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\Client\Request;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\URL;
use Illuminate\Testing\Fluent\AssertableJson;
use Illuminate\Validation\ValidationException;
use Inertia\Testing\AssertableInertia as Assert;
use Tests\TestCase;

/**
 * A house looked at from several sides (#140), for MCP to check its work by
 * eye: the server's browser builds it on a signed page and shoots it from a
 * room's corners, its ceiling, above, outside or points given.
 */
class HouseViewsTest extends TestCase
{
    use RefreshDatabase;

    private const JPEG = "\xFF\xD8\xFFfake";

    private function house(User $user): Board
    {
        $board = (new Board)->ownedBy($user, $user);
        $board->title = 'Our warehouse';
        $board->kind = Board::FLOOR_PLAN;
        $board->plan = null;
        $board->content = ['items' => []];
        $board->save();

        return $board;
    }

    private function said(array $said): void
    {
        Http::fake(['chrome:3000/run' => Http::response(['result' => json_encode($said)])]);
    }

    public function test_a_room_is_looked_at_from_its_corners_and_its_ceiling_with_its_heights_said()
    {
        $this->said([
            'image' => 'data:image/jpeg;base64,'.base64_encode(self::JPEG),
            'room' => ['name' => 'Office', 'ceiling_cm' => 290, 'walls_top_cm' => 300],
            'views' => [['name' => 'Office: from its south-west corner', 'at' => [24.5, 10.6], 'toward' => 45, 'storey' => 'ground']],
        ]);
        $user = User::factory()->create();
        $board = $this->house($user);

        UserServer::actingAs($user)
            ->tool(LookAtHouse::class, ['ref_id' => $board->ref_id, 'room' => 'Office'])
            ->assertOk()
            ->assertSee(['"Our warehouse" in 3D: 1 views', base64_encode(self::JPEG)])
            ->assertStructuredContent(fn (AssertableJson $json) => $json
                ->where('room.ceiling_cm', 290)
                ->where('room.walls_top_cm', 300)
                ->where('views.0.toward', 45)
                ->etc());

        Http::assertSent(fn (Request $request) => str_ends_with($request->url(), '/run')
            && $request['timeout'] === 170000
            && str_contains($request['url'], "/houses/{$board->ref_id}/views?")
            && str_contains(urldecode($request['url']), '"room":"Office"')
            && str_contains($request['url'], 'signature='));
    }

    public function test_points_asked_for_go_to_the_page_as_metres_and_a_failure_is_said_in_words()
    {
        $this->said(['error' => 'No room is called "Attic".']);
        $user = User::factory()->create();
        $board = $this->house($user);

        UserServer::actingAs($user)
            ->tool(LookAtHouse::class, ['ref_id' => $board->ref_id, 'room' => 'Attic', 'views' => [['at' => [5, 3], 'toward' => 90, 'height' => 1.2]]])
            ->assertHasErrors(['The house could not be pictured: No room is called "Attic".']);

        Http::assertSent(fn (Request $request) => str_contains(urldecode($request['url']), '"views":[{"at":[5,3],"toward":90,"height":1.2}]'));
    }

    public function test_a_piece_keeps_its_phase_and_a_shutter_open_by_day_through_cleaning()
    {
        $clean = PlanItems::clean([
            ['id' => 'w1', 'kind' => 'wall', 'plan' => ['storey' => 'ground', 'a' => ['x' => 0, 'y' => 0], 'b' => ['x' => 600, 'y' => 0], 'thickness' => 10, 'phase' => 2]],
            ['id' => 'd1', 'kind' => 'door', 'plan' => ['storey' => 'ground', 'wall' => 'w1', 'at' => 300, 'width' => 240, 'height' => 240, 'sill' => 0, 'style' => 'roller', 'dayOpen' => true, 'phase' => 1]],
            ['id' => 'w2', 'kind' => 'wall', 'plan' => ['storey' => 'ground', 'a' => ['x' => 0, 'y' => 500], 'b' => ['x' => 600, 'y' => 500], 'thickness' => 10, 'phase' => 40]],
        ], ['ground']);
        $by = collect($clean)->keyBy('id');

        $this->assertSame(2, $by['w1']['plan']['phase']);
        // The first phase is said by saying nothing; too many is the most there are
        $this->assertArrayNotHasKey('phase', $by['d1']['plan']);
        $this->assertSame(9, $by['w2']['plan']['phase']);
        $this->assertTrue($by['d1']['plan']['dayOpen']);
    }

    public function test_get_floor_plan_sends_a_picture_of_the_plan_with_its_pieces()
    {
        $this->said(['plan' => 'data:image/jpeg;base64,'.base64_encode(self::JPEG), 'views' => []]);
        $user = User::factory()->create();
        $board = $this->house($user);

        UserServer::actingAs($user)
            ->tool(GetFloorPlan::class, ['ref_id' => $board->ref_id, 'image' => true, 'phase' => 2])
            ->assertOk()
            ->assertSee(['its plan as the printed sheet draws it once phase 2 is built', base64_encode(self::JPEG)])
            ->assertStructuredContent(fn (AssertableJson $json) => $json->where('ref_id', $board->ref_id)->etc());

        Http::assertSent(fn (Request $request) => str_contains(urldecode($request['url']), '"plan":true')
            && str_contains(urldecode($request['url']), '"phase":2'));
    }

    public function test_furniture_is_placed_by_the_way_it_faces()
    {
        $made = FromRooms::build(['storeys' => [[
            'rooms' => [['name' => 'Office', 'use' => 'office', 'rect' => [0, 0, 4, 3]]],
            'furniture' => [
                ['piece' => 'desk', 'at' => [2, 1], 'facing' => 'north'],
                ['piece' => 'whiteboard', 'at' => [3.9, 1.5], 'facing' => 'west'],
            ],
        ]]]);
        $pieces = collect($made['items'])->where('kind', 'furniture')->values();

        $this->assertSame([180, 90], $pieces->pluck('rotation')->all());

        $this->expectException(ValidationException::class);
        Furniture::turnFacing('up');
    }

    public function test_the_page_is_for_a_signed_link_only()
    {
        $user = User::factory()->create();
        $board = $this->house($user);

        $this->get("/houses/{$board->ref_id}/views")->assertForbidden();

        $this->get(URL::temporarySignedRoute('houses.views', now()->addMinutes(5), ['board' => $board, 'ask' => '{"outside":true}'], absolute: false))
            ->assertOk()
            ->assertInertia(fn (Assert $page) => $page
                ->component('houses/Views')
                ->where('ask.outside', true)
                ->where('title', 'Our warehouse'));
    }
}
