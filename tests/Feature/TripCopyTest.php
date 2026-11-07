<?php

namespace Tests\Feature;

use App\Models\Map\Trip;
use App\Models\Map\TripFolder;
use App\Models\Project;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

/**
 * A copy of a trip: its days and stops, stays, costs and rates, beside it
 * in its folder, a trip of its own -- for someone who may change it.
 */
class TripCopyTest extends TestCase
{
    use RefreshDatabase;

    private function content(): array
    {
        return [
            'startDate' => '2026-12-01',
            'currency' => 'THB',
            'rates' => [['currency' => 'CNY', 'rate' => 5]],
            'days' => [['stops' => [
                ['name' => 'Disneyland', 'lat' => 31.14, 'lng' => 121.66, 'cost' => 475, 'currency' => 'CNY', 'at' => '09:00'],
            ]]],
        ];
    }

    public function test_a_copy_has_the_trips_days_stops_and_costs_beside_it_and_opens()
    {
        $user = User::factory()->create();
        $folder = TripFolder::factory()->for($user)->create(['name' => 'Asia']);
        $trip = Trip::factory()->for($user)->create(['title' => 'Shanghai', 'content' => $this->content(), 'folder_id' => $folder->id]);

        $response = $this->actingAs($user)->post(route('trips.copy', $trip));

        $copy = Trip::query()->where('title', 'Shanghai (copy)')->sole();
        $response->assertRedirect(route('trips.show', $copy));
        $this->assertNotSame($trip->ref_id, $copy->ref_id);
        $this->assertSame($folder->id, $copy->folder_id);
        $this->assertEquals($trip->fresh()->content, $copy->content);
        $this->assertSame('Disneyland', $copy->content['days'][0]['stops'][0]['name']);
        $this->assertSame('09:00', $copy->content['days'][0]['stops'][0]['at']);
        $this->assertSame('CNY', $copy->content['days'][0]['stops'][0]['currency']);
        $this->assertStringContainsString('Disneyland', (string) $copy->plain_text);
        $this->assertSame([['currency' => 'CNY', 'rate' => 5]], $copy->content['rates']);
        $this->assertSame('Shanghai', $trip->fresh()->title);
    }

    public function test_a_projects_trip_is_copied_into_the_project_by_an_editor_not_a_viewer_or_a_stranger()
    {
        $owner = User::factory()->create();
        $editor = User::factory()->create();
        $viewer = User::factory()->create();
        $project = Project::start($owner, 'Travel');
        $project->members()->attach($editor, ['role' => 'editor']);
        $project->members()->attach($viewer, ['role' => 'viewer']);
        $trip = Trip::factory()->create(['user_id' => null, 'project_id' => $project->id, 'title' => 'Offsite', 'content' => $this->content()]);

        $this->actingAs($viewer)->post(route('trips.copy', $trip))->assertForbidden();
        $this->actingAs(User::factory()->create())->post(route('trips.copy', $trip))->assertForbidden();

        $this->actingAs($editor)->post(route('trips.copy', $trip))->assertRedirect();
        $copy = Trip::query()->where('title', 'Offsite (copy)')->sole();
        $this->assertSame($project->id, $copy->project_id);
        $this->assertSame($editor->id, $copy->created_by);
    }
}
