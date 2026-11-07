<?php

namespace Tests\Feature;

use App\Mcp\Servers\UserServer;
use App\Mcp\Tools\Trips\CreateTrip;
use App\Mcp\Tools\Trips\GetTrip;
use App\Mcp\Tools\Trips\UpdateTrip;
use App\Models\Map\Trip;
use App\Models\User;
use App\Support\Maps\TripDocument;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Testing\Fluent\AssertableJson;
use Tests\TestCase;

/**
 * A trip's budget: what the whole trip may cost, in its own currency. Kept
 * in the trip's document only when it is above nothing, set and taken away
 * over MCP as on the page, and read back with the trip's totals.
 */
class TripBudgetTest extends TestCase
{
    use RefreshDatabase;

    public function test_a_budget_is_kept_only_when_it_is_above_nothing()
    {
        $this->assertSame(15000.0, TripDocument::normalize(['budget' => 15000])['budget']);
        $this->assertSame(1250.5, TripDocument::normalize(['budget' => '1250.5'])['budget']);

        foreach ([null, 0, -5, '', 'lots', 2e9, [1]] as $odd) {
            $this->assertNull(TripDocument::normalize(['budget' => $odd])['budget'], json_encode($odd));
        }

        // A trip from before budgets has none
        $this->assertNull(TripDocument::normalize([])['budget']);
    }

    public function test_an_agent_sets_a_budget_reads_it_back_and_takes_it_away()
    {
        $user = User::factory()->create();
        UserServer::actingAs($user)->tool(CreateTrip::class, [
            'title' => 'On a budget',
            'start_date' => '2026-11-03',
            'currency' => '฿',
            'budget' => 15000,
            'days' => [['stops' => [
                ['name' => 'Temple', 'lat' => 13.75, 'lng' => 100.49, 'cost' => 500],
            ]]],
        ])->assertOk();

        $trip = Trip::where('title', 'On a budget')->sole();
        $this->assertEquals(15000, $trip->content['budget']);

        UserServer::actingAs($user)->tool(GetTrip::class, ['ref_id' => $trip->ref_id])
            ->assertOk()
            ->assertStructuredContent(fn (AssertableJson $json) => $json
                ->where('budget', 15000)
                ->where('totals.total_cost', 500)
                ->etc());

        UserServer::actingAs($user)->tool(UpdateTrip::class, ['ref_id' => $trip->ref_id, 'budget' => 9000])->assertOk();
        $this->assertEquals(9000, $trip->fresh()->content['budget']);

        // 0 takes it away, and so does nothing at all
        UserServer::actingAs($user)->tool(UpdateTrip::class, ['ref_id' => $trip->ref_id, 'budget' => 0])->assertOk();
        $this->assertNull($trip->fresh()->content['budget']);

        UserServer::actingAs($user)->tool(UpdateTrip::class, ['ref_id' => $trip->ref_id, 'budget' => 700])->assertOk();
        UserServer::actingAs($user)->tool(UpdateTrip::class, ['ref_id' => $trip->ref_id, 'budget' => null])->assertOk();
        $this->assertNull($trip->fresh()->content['budget']);

        UserServer::actingAs($user)->tool(UpdateTrip::class, ['ref_id' => $trip->ref_id, 'budget' => -1])->assertHasErrors();
    }
}
