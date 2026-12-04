<?php

namespace Tests\Feature;

use App\Events\TripChanged;
use App\Models\Map\Place;
use App\Models\Map\PlaceList;
use App\Models\Map\Trip;
use App\Models\Note\Note;
use App\Models\Project;
use App\Models\User;
use App\Support\Maps\TripDocument;
use App\Support\Maps\Valhalla;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Event;
use Illuminate\Support\Facades\Http;
use Inertia\Testing\AssertableInertia;
use Tests\TestCase;

class MapsTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();

        Cache::flush();
    }

    // ---- trips ----

    public function test_guests_are_sent_to_log_in()
    {
        $this->get(route('trips.index'))->assertRedirect(route('login'));
        $this->get(route('maps.index'))->assertRedirect(route('login'));
    }

    public function test_a_new_trip_has_a_day_to_plan_in_and_opens()
    {
        $user = User::factory()->create();

        $response = $this->actingAs($user)->post(route('trips.store'));

        $trip = $user->trips()->sole();
        $response->assertRedirect(route('trips.show', $trip));
        $this->assertSame('New trip', $trip->title);
        $this->assertCount(1, $trip->content['days']);
        $this->assertSame($user->id, $trip->created_by);
    }

    public function test_a_plan_brought_along_is_kept_in_its_known_shape()
    {
        $user = User::factory()->create();

        $this->actingAs($user)->post(route('trips.store'), [
            'title' => 'Shanghai',
            'content' => [
                'startDate' => '2026-11-13',
                'currency' => '¥',
                'stray' => 'dropped',
                'days' => [[
                    'mode' => 'teleport',
                    'start' => '25:99',
                    'stops' => [
                        ['name' => 'Yu Garden', 'lat' => 31.2272, 'lng' => 121.4921, 'minutes' => 120, 'cost' => '40'],
                        ['name' => 'Nowhere', 'lat' => 999, 'lng' => 0],
                        ['name' => 'Rest', 'rest' => 'here', 'minutes' => 30],
                    ],
                    'legs' => ['a>b' => ['mode' => 'metro', 'minutes' => 20, 'cost' => 4, 'note' => 'Line 2'], 'bad key' => []],
                ]],
            ],
        ]);

        $trip = $user->trips()->sole();
        $day = $trip->content['days'][0];

        $this->assertArrayNotHasKey('stray', $trip->content);
        $this->assertSame('pedestrian', $day['mode']);
        $this->assertSame('09:00', $day['start']);
        // The stop with nowhere to be is left out; the rest needs no place
        $this->assertSame(['Yu Garden', 'Rest'], array_column($day['stops'], 'name'));
        $this->assertSame(40.0, (float) $day['stops'][0]['cost']);
        $this->assertSame(['a>b'], array_keys($day['legs']));
        $this->assertStringContainsString('Yu Garden', (string) $trip->plain_text);
    }

    public function test_saving_counts_revisions_and_turns_away_a_save_from_an_old_copy()
    {
        $user = User::factory()->create();
        $trip = Trip::factory()->for($user)->create();
        $this->assertSame(0, $trip->revision);

        $this->actingAs($user)
            ->patchJson(route('trips.update', $trip), ['title' => 'Shanghai', 'revision' => 0])
            ->assertOk()
            ->assertJsonPath('revision', 1);

        // Another tab, still on revision 0, would undo that
        $this->actingAs($user)
            ->patchJson(route('trips.update', $trip), ['title' => 'Old', 'revision' => 0])
            ->assertStatus(409)
            ->assertJsonPath('trip.title', 'Shanghai')
            ->assertJsonPath('trip.revision', 1);

        $this->assertSame('Shanghai', $trip->fresh()->title);
    }

    public function test_hotels_are_kept_in_the_order_they_are_stayed_in()
    {
        $hotel = fn (string $name, string $checkIn) => ['place' => ['name' => $name, 'lat' => 31.2, 'lng' => 121.4], 'checkIn' => $checkIn, 'checkOut' => ''];

        $doc = TripDocument::normalize(['stays' => [
            $hotel('Not booked yet', ''),
            $hotel('Water town', '2026-11-05T15:00'),
            $hotel('First', '2026-11-03T15:00'),
        ]]);

        $this->assertSame(['First', 'Water town', 'Not booked yet'], array_column(array_column($doc['stays'], 'place'), 'name'));
    }

    public function test_saving_a_trip_tells_whoever_else_has_it_open()
    {
        Event::fake([TripChanged::class]);
        $user = User::factory()->create(['name' => 'Ada']);
        $trip = Trip::factory()->for($user)->create();

        $this->actingAs($user)->patchJson(route('trips.update', $trip), ['title' => 'Shanghai', 'revision' => 0])->assertOk();

        Event::assertDispatched(TripChanged::class, fn (TripChanged $event) => $event->change === 'saved'
            && $event->broadcastWith() === ['change' => 'saved', 'revision' => 1, 'edited_by' => 'Ada']
            && $event->broadcastOn()->name === "presence-trips.{$trip->ref_id}");

        // Nothing new, nothing to tell
        $this->actingAs($user)->patchJson(route('trips.update', $trip), ['title' => 'Shanghai', 'revision' => 1])->assertOk();
        Event::assertDispatchedTimes(TripChanged::class, 1);

        $trip->delete();
        Event::assertDispatched(TripChanged::class, fn (TripChanged $event) => $event->change === 'deleted');
    }

    public function test_a_trips_totals_count_its_stops_the_rides_on_its_routes_and_each_hotel_once()
    {
        $doc = TripDocument::normalize([
            'startDate' => '2026-11-03',
            'currency' => '¥',
            'stays' => [['id' => 'inn', 'place' => ['name' => 'Inn', 'lat' => 31.23, 'lng' => 121.49], 'checkIn' => '2026-11-03T15:00', 'checkOut' => '2026-11-05T11:00', 'cost' => 900]],
            'days' => [
                ['stops' => [
                    ['id' => 'a', 'name' => 'A', 'lat' => 31.24, 'lng' => 121.49, 'cost' => 50],
                    ['id' => 'b', 'name' => 'B', 'lat' => 31.22, 'lng' => 121.47, 'cost' => 20],
                ], 'legs' => [
                    'a>b' => ['mode' => 'metro', 'minutes' => 20, 'cost' => 4],
                    'inn>a' => ['mode' => 'walk', 'minutes' => 10, 'cost' => 0],
                    // Left over from a route since changed: not on it, not counted
                    'b>a' => ['mode' => 'taxi', 'minutes' => 15, 'cost' => 99],
                ]],
                ['stops' => [['name' => 'Rest', 'rest' => 'here', 'minutes' => 30]]],
            ],
        ]);
        $doc['stays'][0]['place']['id'] = 'inn';

        $totals = TripDocument::totals($doc);

        $this->assertSame([70.0, 4.0, 900.0, 974.0], [$totals['stops_cost'], $totals['rides_cost'], $totals['stays_cost'], $totals['total_cost']]);
        $this->assertSame(['2026-11-03', '2026-11-04', 2, 2], [$totals['start_date'], $totals['end_date'], $totals['day_count'], $totals['nights']]);
        $this->assertSame([74.0, 0.0], array_column($totals['days'], 'cost'));
        // A rest isn't a place to see
        $this->assertSame([2, 0], array_column($totals['days'], 'stops'));
    }

    public function test_a_trip_is_offered_to_a_note_and_read_there_with_its_totals()
    {
        $user = User::factory()->create();
        Trip::factory()->for($user)->create(['title' => 'Kyoto']);
        $trip = Trip::factory()->for($user)->create([
            'title' => 'Shanghai',
            'content' => ['startDate' => '2026-11-03', 'days' => [['stops' => [['name' => 'Bund', 'lat' => 31.24, 'lng' => 121.49, 'cost' => 50]]]]],
        ]);

        $this->actingAs($user)->getJson(route('trips.pick', ['q' => 'shang']))
            ->assertOk()
            ->assertJsonCount(1, 'trips')
            ->assertJsonPath('trips.0.ref_id', $trip->ref_id);

        $this->actingAs($user)->getJson(route('trips.content', $trip))
            ->assertOk()
            ->assertJsonPath('title', 'Shanghai')
            ->assertJsonPath('content.days.0.stops.0.name', 'Bund')
            ->assertJsonPath('totals.total_cost', 50)
            ->assertJsonPath('totals.days.0.date', '2026-11-03');

        // A note shared with someone doesn't open the trip it shows to them
        $this->actingAs(User::factory()->create())->getJson(route('trips.content', $trip))->assertForbidden();
    }

    public function test_a_saved_place_on_a_trip_follows_the_place_and_only_the_owners()
    {
        $user = User::factory()->create();
        $mine = Place::factory()->for(PlaceList::factory()->for($user), 'list')->create(['name' => 'Old name', 'lat' => 31.1, 'lng' => 121.1]);
        $theirs = Place::factory()->create(['name' => 'Not yours', 'lat' => 10, 'lng' => 10]);
        $trip = Trip::factory()->for($user)->create(['content' => ['startDate' => '2026-11-03', 'days' => [['stops' => [
            // Written before it was called placeRef
            ['name' => 'Old name', 'lat' => 31.1, 'lng' => 121.1, 'savedId' => $mine->ref_id],
            ['name' => 'Kept copy', 'lat' => 31.3, 'lng' => 121.3, 'placeRef' => $theirs->ref_id],
        ]]]]]);

        $mine->update(['name' => 'Renamed on the map', 'lat' => 31.2, 'lng' => 121.2]);

        $this->actingAs($user)->getJson(route('trips.content', $trip))
            ->assertOk()
            ->assertJsonPath('content.days.0.stops.0.placeRef', $mine->ref_id)
            ->assertJsonPath('content.days.0.stops.0.name', 'Renamed on the map')
            ->assertJsonPath('content.days.0.stops.0.lat', 31.2)
            // Someone else's place is never read through: the copy stands
            ->assertJsonPath('content.days.0.stops.1.name', 'Kept copy');

        // Gone from the map, the stop keeps the copy it had
        $mine->delete();
        $this->actingAs($user)->getJson(route('trips.content', $trip))
            ->assertJsonPath('content.days.0.stops.0.name', 'Old name');
    }

    public function test_someone_elses_trip_is_not_theirs_to_see_or_change()
    {
        $trip = Trip::factory()->create();
        $stranger = User::factory()->create();

        $this->actingAs($stranger)->get(route('trips.show', $trip))->assertForbidden();
        $this->actingAs($stranger)->patchJson(route('trips.update', $trip), ['title' => 'Mine'])->assertForbidden();
        $this->actingAs($stranger)->delete(route('trips.destroy', $trip))->assertForbidden();
    }

    public function test_a_projects_viewers_see_its_trips_and_only_editors_change_them()
    {
        $project = Project::factory()->create();
        $trip = Trip::factory()->create(['user_id' => null, 'project_id' => $project->id]);
        $viewer = User::factory()->create();
        $editor = User::factory()->create();
        $project->members()->attach($viewer, ['role' => Project::VIEWER]);
        $project->members()->attach($editor, ['role' => Project::EDITOR]);

        $this->actingAs($viewer)->get(route('trips.show', $trip))->assertOk();
        $this->actingAs($viewer)->patchJson(route('trips.update', $trip), ['title' => 'No'])->assertForbidden();
        $this->actingAs($editor)->patchJson(route('trips.update', $trip), ['title' => 'Yes'])->assertOk();
        $this->actingAs($viewer)->post(route('projects.trips.store', $project))->assertForbidden();
    }

    public function test_deleting_a_trip_goes_back_to_the_list()
    {
        $user = User::factory()->create();
        $trip = Trip::factory()->for($user)->create();

        $this->actingAs($user)->delete(route('trips.destroy', $trip))->assertRedirect(route('trips.index'));
        $this->assertModelMissing($trip);
    }

    // ---- saved places ----

    public function test_lists_take_the_next_colour_and_places_go_in_ones_own_list()
    {
        $user = User::factory()->create();

        $first = $this->actingAs($user)->postJson(route('place-lists.store'), ['name' => 'Saved'])->assertCreated();
        $second = $this->actingAs($user)->postJson(route('place-lists.store'), ['name' => 'Want to go'])->assertCreated();
        $this->assertNotSame($first->json('list.color'), $second->json('list.color'));

        $this->actingAs($user)->postJson(route('places.store'), [
            'list' => $first->json('list.ref_id'),
            'name' => 'Siam Paragon',
            'lat' => 13.7462,
            'lng' => 100.5347,
        ])->assertCreated()->assertJsonPath('place.list', $first->json('list.ref_id'));

        // Someone else's list is not one to save into
        $theirs = PlaceList::factory()->create();
        $this->actingAs($user)->postJson(route('places.store'), [
            'list' => $theirs->ref_id, 'name' => 'x', 'lat' => 0, 'lng' => 0,
        ])->assertUnprocessable()->assertJsonValidationErrors('list');

        $this->assertSame(1, $user->places()->count());
        $this->assertSame($user->id, $user->places()->sole()->user_id);
    }

    public function test_a_list_shows_an_icon_that_can_be_changed()
    {
        $user = User::factory()->create();

        $made = $this->actingAs($user)->postJson(route('place-lists.store'), ['name' => 'Food'])
            ->assertCreated()
            ->assertJsonPath('list.icon', 'bookmark');
        $list = PlaceList::query()->where('ref_id', $made->json('list.ref_id'))->sole();

        $this->actingAs($user)->patchJson(route('place-lists.update', $list), ['icon' => 'utensils-crossed'])
            ->assertOk()
            ->assertJsonPath('list.icon', 'utensils-crossed');

        // A name of the icon set's kind, not markup
        $this->actingAs($user)->patchJson(route('place-lists.update', $list), ['icon' => '<svg onload=x>'])
            ->assertUnprocessable()
            ->assertJsonValidationErrors('icon');

        Place::factory()->for($list, 'list')->create();
        $this->actingAs($user)->getJson(route('places.pick'))
            ->assertJsonPath('places.0.icon', 'utensils-crossed');
    }

    public function test_a_place_keeps_a_photo_of_its_own_through_a_google_lookup()
    {
        $user = User::factory()->create();
        $place = Place::factory()->for(PlaceList::factory()->for($user), 'list')->create();

        $this->actingAs($user)->patchJson(route('places.update', $place), ['photo' => '/drive/files/abc123xyz9'])
            ->assertOk()
            ->assertJsonPath('place.photo', '/drive/files/abc123xyz9');

        // Google's details are replaced whole; the photo is not among them
        $this->actingAs($user)->patchJson(route('places.update', $place), ['details' => ['found' => true, 'rating' => 4.5]])
            ->assertJsonPath('place.photo', '/drive/files/abc123xyz9');

        // Drawn for everyone who opens the map: the Drive's own address or https, nothing else
        foreach (['http://example.com/a.jpg', 'javascript:alert(1)', '/drive/files/../x', 'data:image/png;base64,xx'] as $bad) {
            $this->actingAs($user)->patchJson(route('places.update', $place), ['photo' => $bad])
                ->assertUnprocessable()
                ->assertJsonValidationErrors('photo');
        }

        $this->actingAs($user)->patchJson(route('places.update', $place), ['photo' => 'https://example.com/a.jpg'])
            ->assertJsonPath('place.photo', 'https://example.com/a.jpg');
        $this->actingAs($user)->patchJson(route('places.update', $place), ['photo' => ''])
            ->assertJsonPath('place.photo', null);
    }

    public function test_a_place_has_several_photos_the_first_its_cover()
    {
        $user = User::factory()->create();
        $place = Place::factory()->for(PlaceList::factory()->for($user), 'list')->create();
        $a = '/drive/files/aaaaaaaaaa';
        $b = '/drive/files/bbbbbbbbbb';
        $c = 'https://example.com/c.jpg';

        $this->actingAs($user)->patchJson(route('places.update', $place), ['photos' => [$a, $b, $c, $b]])
            ->assertOk()
            ->assertJsonPath('place.photos', [$a, $b, $c])
            ->assertJsonPath('place.photo', $a);

        // A new cover alone goes first, ahead of the rest; the old cover goes
        $this->actingAs($user)->patchJson(route('places.update', $place), ['photo' => $c])
            ->assertJsonPath('place.photos', [$c, $b])
            ->assertJsonPath('place.photo', $c);

        $this->actingAs($user)->patchJson(route('places.update', $place), ['photos' => [$a, 'javascript:alert(1)']])
            ->assertUnprocessable()
            ->assertJsonValidationErrors('photos.1');

        $this->actingAs($user)->patchJson(route('places.update', $place), ['photos' => []])
            ->assertJsonPath('place.photos', [])
            ->assertJsonPath('place.photo', null);
    }

    public function test_a_place_links_to_notes_of_its_own_space()
    {
        $user = User::factory()->create();
        $place = Place::factory()->for(PlaceList::factory()->for($user), 'list')->create(['note' => 'A garden']);
        $note = Note::factory()->for($user)->create(['title' => 'Yu Garden']);
        $other = Note::factory()->for($user)->create(['title' => 'Garden tickets']);
        $theirs = Note::factory()->create(['title' => 'Garden of somebody else']);

        // Found by a few letters: one's own, and only notes
        $this->actingAs($user)->getJson(route('places.notes', ['q' => 'garden']))
            ->assertOk()
            ->assertJsonCount(2, 'notes')
            ->assertJsonPath('notes.0.title', 'Garden tickets');

        // In the order given; one that isn't of this space is left out
        $this->patchJson(route('places.update', $place), ['notes' => [$other->ref_id, $theirs->ref_id, $note->ref_id]])
            ->assertOk()
            ->assertJsonPath('place.notes', [
                ['ref_id' => $other->ref_id, 'title' => 'Garden tickets', 'url' => "/notes/{$other->ref_id}"],
                ['ref_id' => $note->ref_id, 'title' => 'Yu Garden', 'url' => "/notes/{$note->ref_id}"],
            ])
            ->assertJsonPath('place.note', 'A garden');

        // Another change leaves them; the map opens with them, as they are called now
        $this->patchJson(route('places.update', $place), ['note' => 'An old garden'])->assertJsonCount(2, 'place.notes');
        $note->update(['title' => 'Yuyuan']);
        $this->get(route('maps.index'))->assertInertia(fn (AssertableInertia $page) => $page->where('places.0.notes.1.title', 'Yuyuan'));

        // A note deleted, or no longer of this space, is no longer linked to
        $other->delete();
        $this->get(route('maps.index'))->assertInertia(fn (AssertableInertia $page) => $page->has('places.0.notes', 1));
        $note->forceFill(['user_id' => null, 'project_id' => Project::start($user, 'Elsewhere')->id])->save();
        $this->get(route('maps.index'))->assertInertia(fn (AssertableInertia $page) => $page->has('places.0.notes', 0));

        $this->patchJson(route('places.update', $place), ['notes' => array_fill(0, 11, 'x')])->assertUnprocessable();
        $this->actingAs(User::factory()->create())->patchJson(route('places.update', $place), ['notes' => []])->assertForbidden();
    }

    public function test_a_place_has_videos_after_its_photos()
    {
        $user = User::factory()->create();
        $place = Place::factory()->for(PlaceList::factory()->for($user), 'list')->create(['photos' => ['/drive/files/aaaaaaaaaa']]);
        $drive = '/drive/files/vvvvvvvvvv';
        $file = 'https://example.com/walk.mp4';
        $youtube = 'https://www.youtube.com/watch?v=dQw4w9WgXcQ';

        $this->actingAs($user)->patchJson(route('places.update', $place), ['videos' => [$drive, $file, $youtube, $file]])
            ->assertOk()
            ->assertJsonPath('place.videos', [$drive, $file, $youtube])
            // The photos and the cover are left as they were
            ->assertJsonPath('place.photo', '/drive/files/aaaaaaaaaa');

        $this->actingAs($user)->patchJson(route('places.update', $place), ['videos' => ['javascript:alert(1)']])
            ->assertUnprocessable()
            ->assertJsonValidationErrors('videos.0');

        $this->actingAs($user)->patchJson(route('places.update', $place), ['videos' => []])
            ->assertJsonPath('place.videos', []);
        $this->assertNull($place->refresh()->videos);
    }

    public function test_a_deleted_list_hands_its_places_to_another()
    {
        $user = User::factory()->create();
        $keep = PlaceList::factory()->for($user)->create(['sort_order' => 0]);
        $gone = PlaceList::factory()->for($user)->create(['sort_order' => 1]);
        $place = Place::factory()->create(['list_id' => $gone->id]);

        $this->actingAs($user)->deleteJson(route('place-lists.destroy', $gone))
            ->assertOk()
            ->assertJsonPath('moved_to', $keep->ref_id);

        $this->assertSame($keep->id, $place->fresh()->list_id);
        $this->assertModelMissing($gone);
    }

    public function test_saved_places_are_offered_wherever_a_place_is_chosen()
    {
        $user = User::factory()->create();
        $list = PlaceList::factory()->for($user)->create(['name' => 'Food', 'color' => '#10b981']);
        Place::factory()->for($list, 'list')->create(['name' => 'Din Tai Fung']);
        Place::factory()->create(['name' => 'Someone else’s']);

        $this->actingAs($user)->getJson(route('places.pick'))
            ->assertOk()
            ->assertJsonCount(1, 'places')
            ->assertJsonPath('places.0.name', 'Din Tai Fung')
            ->assertJsonPath('places.0.list', 'Food')
            ->assertJsonPath('places.0.color', '#10b981');
    }

    public function test_someone_elses_place_is_not_theirs_to_change()
    {
        $place = Place::factory()->create();

        $this->actingAs(User::factory()->create())
            ->patchJson(route('places.update', $place), ['name' => 'Mine'])
            ->assertForbidden();
    }

    // ---- other services, through us ----

    public function test_search_asks_photon_once_and_names_the_app()
    {
        Http::fake(['photon.komoot.io/*' => Http::response(['features' => [[
            'geometry' => ['coordinates' => [121.4921, 31.2272]],
            'properties' => ['name' => 'Yu Garden', 'street' => 'Anren Street', 'city' => 'Shanghai', 'country' => 'China', 'osm_key' => 'tourism', 'osm_value' => 'attraction'],
        ]]])]);

        $user = User::factory()->create();
        $ask = fn () => $this->actingAs($user)->getJson(route('map-services.search', ['q' => 'Yu Garden', 'lat' => 31.23, 'lng' => 121.47]));

        $ask()->assertOk()
            ->assertJsonPath('hits.0.name', 'Yu Garden')
            ->assertJsonPath('hits.0.address', 'Anren Street, Shanghai, China')
            ->assertJsonPath('hits.0.kind', 'tourism/attraction');
        $ask()->assertOk();

        Http::assertSentCount(1);
        Http::assertSent(fn ($request) => str_starts_with($request->header('User-Agent')[0] ?? '', 'ZyrenN-Maps/'));
    }

    public function test_search_in_english_or_thai_asks_photon_for_english_and_says_which_place_it_is()
    {
        Http::fake(['photon.komoot.io/*' => Http::response(['features' => [[
            'geometry' => ['coordinates' => [121.471, 31.2301]],
            'properties' => ['name' => 'Shanghai Museum', 'city' => 'Shanghai', 'osm_type' => 'W', 'osm_id' => 161090899, 'osm_key' => 'tourism', 'osm_value' => 'museum'],
        ]]])]);
        $user = User::factory()->create();
        $search = fn (string $names) => $this->actingAs($user)->getJson(route('map-services.search', ['q' => 'Shanghai Museum', 'lat' => 31.23, 'lng' => 121.47, 'names' => $names]));

        $search('th')->assertOk()->assertJsonPath('hits.0.osm', 'W161090899');
        $search('en')->assertOk();
        $search('local')->assertOk();
        $search('klingon')->assertUnprocessable();

        // Thai and English are one question (Photon has no Thai); each place's own is another, without "lang"
        Http::assertSentCount(2);
        Http::assertSent(fn ($request) => ($request->data()['lang'] ?? null) === 'en');
        Http::assertSent(fn ($request) => ! array_key_exists('lang', $request->data()));
    }

    public function test_a_places_names_in_each_language_are_asked_of_openstreetmap_once()
    {
        Http::fake(['*/api/interpreter' => Http::response(['elements' => [[
            'type' => 'way', 'id' => 161090899,
            'tags' => ['name' => '上海博物馆', 'name:en' => 'Shanghai Museum', 'name:zh-Hans' => '上海博物馆', 'name:fr' => 'Musée de Shanghaï', 'tourism' => 'museum'],
        ]]])]);
        $user = User::factory()->create();
        $names = fn (string $osm) => $this->actingAs($user)->getJson(route('map-services.names', ['osm' => $osm]));

        $names('W161090899')->assertOk()
            ->assertExactJson(['names' => ['local' => '上海博物馆', 'en' => 'Shanghai Museum', 'zh' => '上海博物馆']]);
        $names('W161090899')->assertOk();
        $names('X1')->assertUnprocessable();
        $names('W1;out;')->assertUnprocessable();

        Http::assertSentCount(1);
        Http::assertSent(fn ($request) => str_contains($request['data'], 'way(161090899);out tags;'));
    }

    public function test_a_route_comes_back_as_plain_points_with_its_legs()
    {
        // Two legs: (13.0, 100.0) -> (13.1, 100.1) -> (13.2, 100.2)
        Http::fake(['valhalla1.openstreetmap.de/route' => Http::response(['trip' => [
            'summary' => ['length' => 30.5, 'time' => 2400],
            'legs' => [
                ['shape' => self::encode([[13.0, 100.0], [13.1, 100.1]]), 'summary' => ['length' => 15, 'time' => 1200], 'maneuvers' => [['instruction' => 'Drive north.', 'length' => 15, 'time' => 1200, 'begin_shape_index' => 0]]],
                ['shape' => self::encode([[13.1, 100.1], [13.2, 100.2]]), 'summary' => ['length' => 15.5, 'time' => 1200], 'maneuvers' => [['instruction' => 'Arrive.', 'length' => 0, 'time' => 0, 'begin_shape_index' => 1]]],
            ],
        ]])]);

        $route = $this->actingAs(User::factory()->create())
            ->postJson(route('map-services.route'), [
                'stops' => [['lat' => 13.0, 'lng' => 100.0], ['lat' => 13.1, 'lng' => 100.1], ['lat' => 13.2, 'lng' => 100.2]],
                'costing' => 'auto',
            ])
            ->assertOk()
            ->assertJsonPath('km', 30.5)
            ->assertJsonCount(2, 'legs')
            // Each leg's start in the line: the second begins at its third point
            ->assertJsonPath('legs.0.start', 0)
            ->assertJsonPath('legs.1.start', 2)
            ->assertJsonPath('steps.1.instruction', 'Arrive.');

        // [lng, lat] -- the GeoJSON way round -- whole numbers coming back as such in JSON
        $this->assertEquals([100.0, 13.0], $route->json('line.0'));
        $this->assertEquals([100.2, 13.2], $route->json('line.3'));

        Http::assertSent(fn ($request) => $request->header('X-Client-Id')[0] === Valhalla::CLIENT_ID);
    }

    public function test_a_route_can_keep_off_tolls_highways_and_ferries()
    {
        $trip = ['trip' => [
            'summary' => ['length' => 2.0, 'time' => 600],
            'legs' => [['shape' => self::encode([[13.0, 100.0], [13.01, 100.01]]), 'summary' => ['length' => 2.0, 'time' => 600], 'maneuvers' => []]],
        ]];
        Http::fake(['valhalla1.openstreetmap.de/route' => Http::response($trip)]);
        $user = User::factory()->create();
        $stops = [['lat' => 13.0, 'lng' => 100.0], ['lat' => 13.01, 'lng' => 100.01]];

        // By car: all three, as Valhalla names them
        $this->actingAs($user)
            ->postJson(route('map-services.route'), ['stops' => $stops, 'costing' => 'auto', 'avoid' => ['tolls', 'ferries', 'highways']])
            ->assertOk();
        Http::assertSent(fn ($request) => $request['costing_options'] === ['auto' => ['use_tolls' => 0, 'use_highways' => 0, 'use_ferry' => 0]]);

        // On foot only ferries mean anything; a way kept off nothing asks as it always did
        $this->actingAs($user)
            ->postJson(route('map-services.route'), ['stops' => $stops, 'costing' => 'pedestrian', 'avoid' => ['tolls', 'ferries']])
            ->assertOk();
        Http::assertSent(fn ($request) => ($request['costing_options'] ?? null) === ['pedestrian' => ['use_ferry' => 0]]);

        // Each choice is its own route: the same stops kept off nothing ask again
        $before = count(Http::recorded());
        $this->actingAs($user)
            ->postJson(route('map-services.route'), ['stops' => $stops, 'costing' => 'auto'])
            ->assertOk();
        $this->assertCount($before + 1, Http::recorded());
        $this->assertArrayNotHasKey('costing_options', Http::recorded()[$before][0]->data());

        // Only what can be avoided
        $this->actingAs($user)
            ->postJson(route('map-services.route'), ['stops' => $stops, 'costing' => 'auto', 'avoid' => ['traffic']])
            ->assertUnprocessable()
            ->assertJsonValidationErrors('avoid.0');
    }

    public function test_a_trip_counts_costs_in_other_currencies_at_the_rates_it_keeps()
    {
        $doc = TripDocument::normalize([
            'currency' => '¥',
            'rates' => [
                ['currency' => '฿', 'rate' => 0.2],
                ['currency' => '', 'rate' => 3],
                ['currency' => '$', 'rate' => 0],
                'nonsense',
            ],
            'days' => [['id' => 'd1', 'start' => '09:00', 'stops' => [
                ['id' => 'a', 'name' => 'Temple', 'lat' => 13.75, 'lng' => 100.49, 'cost' => 100, 'currency' => '฿'],
                ['id' => 'b', 'name' => 'Tea', 'lat' => 13.74, 'lng' => 100.5, 'cost' => 30],
                ['id' => 'c', 'name' => 'Ferry', 'lat' => 13.73, 'lng' => 100.51, 'cost' => 5, 'currency' => '€'],
            ]]],
        ]);

        // Only a rate with a currency and a real amount is kept
        $this->assertSame([['currency' => '฿', 'rate' => 0.2]], $doc['rates']);
        $this->assertSame('฿', $doc['days'][0]['stops'][0]['currency']);
        $this->assertArrayNotHasKey('currency', $doc['days'][0]['stops'][1]);

        // 100 ฿ at 0.2 is 20 ¥; 30 in the trip's own; € has no rate, so as it is
        $this->assertSame(55.0, TripDocument::totals($doc)['days'][0]['cost']);
        $this->assertSame(1.0, TripDocument::rateOf($doc, '€'));
        $this->assertSame(0.2, TripDocument::rateOf($doc, '฿'));
    }

    public function test_a_stop_keeps_the_time_it_is_set_for_and_only_a_real_one()
    {
        $stop = fn (mixed $at) => TripDocument::normalize(['days' => [[
            'id' => 'd1', 'start' => '09:00',
            'stops' => [['id' => 's1', 'name' => 'Lunch', 'lat' => 13.7, 'lng' => 100.5, 'minutes' => 60, 'at' => $at]],
        ]]])['days'][0]['stops'][0];

        $this->assertSame('13:00', $stop('13:00')['at']);
        // Not a time of day: left out, as if never set
        foreach (['25:00', '1pm', '13:00:00', 1300, null] as $wrong) {
            $this->assertArrayNotHasKey('at', $stop($wrong), json_encode($wrong));
        }
    }

    public function test_a_booking_keeps_until_when_it_is_and_a_leg_the_other_ways_there()
    {
        $day = fn (array $stop, array $leg) => TripDocument::normalize(['days' => [[
            'id' => 'd1', 'start' => '09:00',
            'stops' => [['id' => 's1', 'name' => 'Market', 'lat' => 31.2, 'lng' => 121.5, ...$stop]],
            'legs' => ['h1>s1' => $leg],
        ]]])['days'][0];
        $metro = ['mode' => 'metro', 'minutes' => 47, 'cost' => 5.0, 'note' => 'Line 13'];
        $taxi = ['mode' => 'taxi', 'minutes' => 55, 'cost' => 90.0, 'note' => 'DiDi'];

        $kept = $day(['at' => '18:00', 'until' => '21:30'], [...$metro, 'others' => [$taxi]]);
        $this->assertSame(['18:00', '21:30'], [$kept['stops'][0]['at'], $kept['stops'][0]['until']]);
        $this->assertEquals([...$metro, 'others' => [$taxi]], ((array) $kept['legs'])['h1>s1']);

        // An end is of a booking; one of each way, and not the one it goes by
        $kept = $day(['until' => '21:30'], [...$metro, 'others' => [$metro, 'odd', $taxi, [...$taxi, 'cost' => 95]]]);
        $this->assertArrayNotHasKey('until', $kept['stops'][0]);
        $this->assertEquals([[...$taxi, 'cost' => 95.0]], ((array) $kept['legs'])['h1>s1']['others']);
        $this->assertArrayNotHasKey('others', ((array) $day([], $metro)['legs'])['h1>s1']);

        // By metro, another route is another way
        $kept = $day([], [...$metro, 'others' => [[...$metro, 'note' => 'Line 2'], [...$metro, 'minutes' => 50]]]);
        $this->assertEquals([[...$metro, 'note' => 'Line 2']], ((array) $kept['legs'])['h1>s1']['others']);

        // Only the way it goes by costs the trip anything
        $doc = TripDocument::normalize(['days' => [['id' => 'd1', 'start' => '09:00', 'stops' => [
            ['id' => 's1', 'name' => 'One', 'lat' => 31.2, 'lng' => 121.5], ['id' => 's2', 'name' => 'Two', 'lat' => 31.3, 'lng' => 121.5],
        ], 'legs' => ['s1>s2' => [...$metro, 'others' => [$taxi]]]]]]);
        $this->assertSame(5.0, TripDocument::totals($doc)['rides_cost']);
    }

    public function test_a_trip_keeps_what_its_routes_keep_off_and_its_routes_do()
    {
        // Kept: what a route can keep off, once each, in one order; anything else dropped
        $doc = TripDocument::normalize(['avoid' => ['ferries', 'traffic', 'tolls', ['x'], 'tolls', 7]]);
        $this->assertSame(['tolls', 'ferries'], $doc['avoid']);
        $this->assertSame([], TripDocument::normalize([])['avoid']);

        $trip = ['trip' => [
            'summary' => ['length' => 2.0, 'time' => 600],
            'legs' => [['shape' => self::encode([[13.0, 100.0], [13.01, 100.01]]), 'summary' => ['length' => 2.0, 'time' => 600], 'maneuvers' => []]],
        ]];
        Http::fake(['valhalla1.openstreetmap.de/route' => Http::response($trip)]);
        $stops = [['lat' => 13.0, 'lng' => 100.0], ['lat' => 13.01, 'lng' => 100.01]];

        // A day's way kept off tolls, the ride in by car kept off nothing
        $this->actingAs(User::factory()->create())
            ->postJson(route('map-services.routes'), ['jobs' => [
                ['key' => 'd1', 'costing' => 'auto', 'stops' => $stops, 'avoid' => ['tolls']],
                ['key' => 'd1:in', 'costing' => 'auto', 'stops' => array_reverse($stops)],
            ]])
            ->assertOk()
            ->assertJsonPath('routes.d1.km', 2);

        Http::assertSent(fn ($request) => ($request['costing_options'] ?? null) === ['auto' => ['use_tolls' => 0]]);
        Http::assertSent(fn ($request) => ! isset($request['costing_options']) && $request['locations'][0]['lat'] === 13.01);

        $this->actingAs(User::factory()->create())
            ->postJson(route('map-services.routes'), ['jobs' => [
                ['key' => 'd1', 'costing' => 'auto', 'stops' => $stops, 'avoid' => ['bridges']],
            ]])
            ->assertUnprocessable()
            ->assertJsonValidationErrors('jobs.0.avoid.0');
    }

    public function test_a_trips_routes_come_in_one_batch_cached_ones_without_asking()
    {
        $route = ['trip' => [
            'summary' => ['length' => 2.0, 'time' => 600],
            'legs' => [['shape' => self::encode([[13.0, 100.0], [13.01, 100.01]]), 'summary' => ['length' => 2.0, 'time' => 600], 'maneuvers' => []]],
        ]];
        Http::fake(['valhalla1.openstreetmap.de/route' => Http::sequence()
            ->push($route)
            ->push($route)
            ->push(['error' => 'No path could be found for input'], 400)]);

        $user = User::factory()->create();
        $a = [['lat' => 13.0, 'lng' => 100.0], ['lat' => 13.01, 'lng' => 100.01]];
        $b = [['lat' => 13.1, 'lng' => 100.1], ['lat' => 13.11, 'lng' => 100.11]];
        $c = [['lat' => 13.2, 'lng' => 100.2], ['lat' => 31.1, 'lng' => 121.8]];

        // One already known: it comes from the cache
        $this->actingAs($user)->postJson(route('map-services.route'), ['stops' => $a, 'costing' => 'pedestrian'])->assertOk();

        $this->actingAs($user)->postJson(route('map-services.routes'), ['jobs' => [
            ['key' => 'day1', 'stops' => $a, 'costing' => 'pedestrian'],
            ['key' => 'day1:in', 'stops' => $b, 'costing' => 'auto'],
            ['key' => 'day2', 'stops' => $c, 'costing' => 'pedestrian'],
        ]])
            ->assertOk()
            ->assertJsonPath('routes.day1.seconds', 600)
            ->assertJsonPath('routes.day1:in.km', 2)
            // One that can't be routed says so, and the others still come
            ->assertJsonPath('routes.day2.error', 'No path could be found for input');

        // The cached one wasn't asked for again: one single, two in the batch
        Http::assertSentCount(3);
    }

    public function test_the_router_saying_no_is_passed_on_in_its_words()
    {
        Http::fake(['valhalla1.openstreetmap.de/*' => Http::response(['error' => 'No path could be found for input'], 400)]);

        $this->actingAs(User::factory()->create())
            ->postJson(route('map-services.route'), [
                'stops' => [['lat' => 13.0, 'lng' => 100.0], ['lat' => 31.1, 'lng' => 121.8]],
                'costing' => 'pedestrian',
            ])
            ->assertUnprocessable()
            ->assertJsonPath('message', 'No path could be found for input');
    }

    public function test_a_map_style_is_served_trimmed_with_todays_tiles_and_kept_when_they_are_down()
    {
        Http::fake([
            'tiles.openfreemap.org/styles/liberty' => Http::sequence()
                ->push([
                    'version' => 8,
                    'sources' => [
                        'ne2_shaded' => ['type' => 'raster', 'tiles' => ['https://tiles.openfreemap.org/natural_earth/ne2sr/{z}/{x}/{y}.png']],
                        'openmaptiles' => ['type' => 'vector', 'url' => 'https://tiles.openfreemap.org/planet'],
                    ],
                    'layers' => [
                        ['id' => 'relief', 'type' => 'raster', 'source' => 'ne2_shaded'],
                        ['id' => 'water', 'type' => 'symbol', 'source' => 'openmaptiles', 'layout' => ['text-font' => ['Noto Sans Italic']]],
                        ['id' => 'background', 'type' => 'background'],
                        ['id' => 'shield', 'type' => 'symbol', 'source' => 'openmaptiles', 'filter' => ['all', ['<=', ['get', 'ref_length'], 6], ['==', ['get', 'class'], 'motorway']]],
                    ],
                ])
                ->push('down', 503),
            'tiles.openfreemap.org/planet' => Http::response(['tiles' => ['https://tiles.openfreemap.org/planet/20261001_pt/{z}/{x}/{y}.pbf'], 'maxzoom' => 14]),
        ]);

        $user = User::factory()->create();
        $style = $this->actingAs($user)->getJson(route('map-services.style', 'liberty'))->assertOk();

        $this->assertArrayNotHasKey('ne2_shaded', $style->json('sources'));
        $this->assertSame(['https://tiles.openfreemap.org/planet/20261001_pt/{z}/{x}/{y}.pbf'], $style->json('sources.openmaptiles.tiles'));
        $this->assertSame(['water', 'background', 'shield'], array_column($style->json('layers'), 'id'));
        $this->assertSame(['Noto Sans Regular'], $style->json('layers.0.layout.text-font'));
        // A road without a ref_length isn't measured against one, so MapLibre needn't warn of it
        $this->assertSame(
            ['all', ['all', ['has', 'ref_length'], ['<=', ['get', 'ref_length'], 6]], ['==', ['get', 'class'], 'motorway']],
            $style->json('layers.2.filter'),
        );

        // A day on, OpenFreeMap is down: yesterday's style still draws a map
        Cache::forget('maps:style:liberty');
        $this->actingAs($user)->getJson(route('map-services.style', 'liberty'))
            ->assertOk()
            ->assertJsonPath('sources.openmaptiles.tiles.0', 'https://tiles.openfreemap.org/planet/20261001_pt/{z}/{x}/{y}.pbf');
    }

    /**
     * Points as an encoded polyline, six decimal places -- what Valhalla sends.
     *
     * @param  list<array{float, float}>  $points  [lat, lng]
     */
    private static function encode(array $points): string
    {
        $out = '';
        $last = [0, 0];

        foreach ($points as $point) {
            foreach ([0, 1] as $axis) {
                $value = (int) round($point[$axis] * 1e6);
                $delta = $value - $last[$axis];
                $last[$axis] = $value;
                $delta = $delta < 0 ? ~($delta << 1) : $delta << 1;

                while ($delta >= 0x20) {
                    $out .= chr((0x20 | ($delta & 0x1F)) + 63);
                    $delta >>= 5;
                }

                $out .= chr($delta + 63);
            }
        }

        return $out;
    }
}
