<?php

namespace Tests\Feature;

use App\Mcp\Servers\UserServer;
use App\Mcp\Tools\Trips\CreateTrip;
use App\Mcp\Tools\Trips\UpdateTrip;
use App\Models\Map\Trip;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

/**
 * A day moved along a trip over MCP, as on the page: its stops go with it,
 * it takes the date of where it lands, and a day named by number is the one
 * it was before the call.
 */
class TripMoveDayTest extends TestCase
{
    use RefreshDatabase;

    /** @return list<string> each day's stops, by name */
    private function days(Trip $trip): array
    {
        return array_map(
            fn (array $day) => implode('|', array_column($day['stops'], 'name')),
            $trip->fresh()->content['days'],
        );
    }

    private function trip(User $user): Trip
    {
        UserServer::actingAs($user)->tool(CreateTrip::class, [
            'title' => 'Three days',
            'start_date' => '2026-11-03',
            'days' => [
                ['stops' => [['name' => 'Temple', 'lat' => 13.75, 'lng' => 100.49]]],
                ['mode' => 'auto', 'start' => '08:00', 'stops' => [['name' => 'Market', 'lat' => 13.76, 'lng' => 100.5]]],
                ['stops' => [['name' => 'River', 'lat' => 13.74, 'lng' => 100.48]]],
            ],
        ])->assertOk();

        return Trip::where('title', 'Three days')->sole();
    }

    public function test_a_day_moves_with_its_stops_and_settings()
    {
        $user = User::factory()->create();
        $trip = $this->trip($user);
        $last = $trip->content['days'][2]['id'];

        // The last day, by number, to the front
        UserServer::actingAs($user)->tool(UpdateTrip::class, ['ref_id' => $trip->ref_id, 'update_days' => [['day' => 3, 'position' => 1]]])->assertOk();
        $this->assertSame(['River', 'Temple', 'Market'], $this->days($trip));
        $this->assertSame($last, $trip->fresh()->content['days'][0]['id']);

        // By id, to the front: it keeps its own way of going and its start
        $car = $trip->fresh()->content['days'][2]['id'];
        UserServer::actingAs($user)->tool(UpdateTrip::class, ['ref_id' => $trip->ref_id, 'update_days' => [['day' => $car, 'position' => 1]]])->assertOk();
        $this->assertSame(['Market', 'River', 'Temple'], $this->days($trip));
        $this->assertSame(['auto', '08:00'], [$trip->fresh()->content['days'][0]['mode'], $trip->fresh()->content['days'][0]['start']]);

        // Past the end: it goes last
        UserServer::actingAs($user)->tool(UpdateTrip::class, ['ref_id' => $trip->ref_id, 'update_days' => [['day' => 1, 'position' => 99]]])->assertOk();
        $this->assertSame(['River', 'Temple', 'Market'], $this->days($trip));
    }

    public function test_positions_count_once_days_are_deleted_and_a_bad_one_is_refused()
    {
        $user = User::factory()->create();
        $trip = $this->trip($user);

        // Day 1 taken off; day 3 (as it was) then goes first of the two left
        UserServer::actingAs($user)->tool(UpdateTrip::class, [
            'ref_id' => $trip->ref_id,
            'delete_days' => [1],
            'update_days' => [['day' => 3, 'position' => 1]],
        ])->assertOk();
        $this->assertSame(['River', 'Market'], $this->days($trip));

        UserServer::actingAs($user)->tool(UpdateTrip::class, ['ref_id' => $trip->ref_id, 'update_days' => [['day' => 1, 'position' => 0]]])->assertHasErrors();
        UserServer::actingAs($user)->tool(UpdateTrip::class, ['ref_id' => $trip->ref_id, 'update_days' => [['day' => 7, 'position' => 1]]])->assertHasErrors();
        $this->assertSame(['River', 'Market'], $this->days($trip));
    }
}
