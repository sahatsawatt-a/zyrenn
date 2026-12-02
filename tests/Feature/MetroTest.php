<?php

namespace Tests\Feature;

use App\Jobs\FetchMetro;
use App\Mcp\Servers\UserServer;
use App\Mcp\Tools\Places\GetMetroRoute;
use App\Models\User;
use App\Support\Maps\Metro;
use App\Support\Maps\MetroRouter;
use App\Support\Maps\Overpass;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\Client\Request;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Queue;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Sleep;
use Illuminate\Testing\Fluent\AssertableJson;
use Tests\TestCase;

/**
 * The metro on the map and in Directions, over a small made-up city: Line 1
 * runs west to east through Alpha, Beta and Cross; Line 2 north from Cross
 * through Delta to Echo. Cross is where they meet, its two lines' stops a few
 * metres apart. Overpass is faked: a cell's question, then the network's.
 */
class MetroTest extends TestCase
{
    use RefreshDatabase;

    private const LAT = 13.70;

    private const LNG = 100.50;

    /** Overpass's servers all too busy to answer. */
    private bool $busy = false;

    protected function setUp(): void
    {
        parent::setUp();

        Storage::fake('local');
    }

    public function test_guests_are_sent_to_log_in()
    {
        $this->getJson(route('map-services.metro.near', ['lat' => self::LAT, 'lng' => self::LNG]))->assertUnauthorized();
    }

    public function test_a_place_not_asked_about_before_is_fetched_on_the_queue()
    {
        Queue::fake();
        Http::fake();

        $this->actingAs(User::factory()->create())
            ->getJson(route('map-services.metro.near', ['lat' => self::LAT, 'lng' => self::LNG]))
            ->assertOk()
            ->assertExactJson(['state' => 'fetching', 'networks' => []]);

        Queue::assertPushed(FetchMetro::class, fn (FetchMetro $job) => $job->cell === Metro::cellOf(self::LAT, self::LNG) && $job->network === null);
        // Never while the page waits
        Http::assertNothingSent();
    }

    public function test_the_network_is_kept_and_drawn_with_its_lines_stations_and_exits()
    {
        $this->fakeOverpass();
        $user = User::factory()->create();

        // The queue runs at once here: the first answer is "fetching", the next has it
        $this->actingAs($user)->getJson(route('map-services.metro.near', ['lat' => self::LAT, 'lng' => self::LNG]))->assertJsonPath('state', 'fetching');
        $near = $this->actingAs($user)->getJson(route('map-services.metro.near', ['lat' => self::LAT, 'lng' => self::LNG]))
            ->assertOk()
            ->assertJsonPath('state', 'ready')
            ->assertJsonPath('networks.0.name', 'Test Metro')
            ->json();

        $network = $this->actingAs($user)->getJson(route('map-services.metro.network', $near['networks'][0]['id']))
            ->assertOk()
            ->assertHeader('ETag')
            ->json();

        $this->assertSame(['1', '2'], array_column($network['lines'], 'id'));
        $this->assertSame(['Line 1', 'Line 2'], array_column($network['lines'], 'label'));
        $this->assertSame('#e3002b', $network['lines'][0]['colour']);
        // Line 2's colour wasn't given: one of its own, the same every time
        $this->assertMatchesRegularExpression('/^#[0-9a-f]{6}$/', $network['lines'][1]['colour']);
        $this->assertSame(['Echo', 'Cross'], array_column($network['lines'][1]['routes'], 'towards'));
        $this->assertSame(4, $network['lines'][0]['routes'][0]['minutes']);
        $this->assertCount(1, $network['lines'][0]['shape']);

        // Cross's two stop nodes, one a line, are one station on both lines
        $stations = collect($network['stations'])->keyBy('name');
        $this->assertSame(['Alpha', 'Beta', 'Cross', 'Delta', 'Echo'], $stations->keys()->sort()->values()->all());
        $this->assertSame(['1', '2'], $stations['Cross']['lines']);
        $this->assertSame('ครอส', $stations['Cross']['local']);
        // Its point is the station as mapped, not the train station of its name further off
        $this->assertEqualsWithDelta([self::LAT + 0.0002, self::LNG + 0.0203], [$stations['Cross']['lat'], $stations['Cross']['lng']], 1e-9);
        // Each line's platform where that line's own stop is
        $this->assertEqualsWithDelta([['1', self::LNG + 0.02, self::LAT], ['2', self::LNG + 0.0202, self::LAT + 0.0003]], $stations['Cross']['platforms'], 1e-9);
        // A station with no node of its own sits at its stops
        $this->assertSame([self::LAT, self::LNG], [$stations['Alpha']['lat'], $stations['Alpha']['lng']]);

        // An exit takes the station it is beside; one far from any is left out
        $this->assertSame([['Alpha', 'A'], ['Echo', '4']], collect($network['exits'])
            ->map(fn (array $exit) => [$stations->firstWhere('id', $exit['station'])['name'], $exit['ref']])->sortBy(0)->values()->all());

        // Asked once each: the cell, then its network
        Http::assertSentCount(2);
    }

    public function test_a_route_rides_changes_and_says_which_exit()
    {
        $this->fakeOverpass();
        $this->warmUp();

        $route = $this->actingAs(User::factory()->create())->postJson(route('map-services.metro.route'), ['stops' => [
            ['lat' => self::LAT, 'lng' => self::LNG - 0.002],      // just west of Alpha
            ['lat' => self::LAT + 0.032, 'lng' => self::LNG + 0.021], // just past Echo
        ]])->assertOk()->assertJsonPath('state', 'ready')->json();

        $steps = $route['legs'][0]['steps'];
        $this->assertSame(['walk', 'ride', 'change', 'ride', 'walk'], array_column($steps, 'kind'));
        $this->assertSame('A', $steps[0]['exit']);
        $this->assertSame(['Line 1', 'Alpha', 'Cross', 2, 'Cross'], [$steps[1]['line']['label'], $steps[1]['from']['name'], $steps[1]['to']['name'], $steps[1]['stops'], $steps[1]['towards']]);
        $this->assertSame(['Line 2', 'Echo', 2], [$steps[3]['line']['label'], $steps[3]['to']['name'], $steps[3]['stops']]);
        // Line 1's ride follows its track round the bend, from its platform at Alpha to its platform at Cross
        $this->assertContains([self::LNG + 0.005, self::LAT - 0.001], $steps[1]['path']);
        $this->assertSame([self::LNG, self::LAT], $steps[1]['path'][0]);
        $this->assertSame([self::LNG + 0.02, self::LAT], end($steps[1]['path']));
        // Line 2 has no track: platform to platform
        $this->assertEqualsWithDelta([[self::LNG + 0.0202, self::LAT + 0.0003], [self::LNG + 0.02, self::LAT + 0.015], [self::LNG + 0.02, self::LAT + 0.03]], $steps[3]['path'], 1e-9);
        // The change walks from one line's platform to the other's
        $this->assertEqualsWithDelta([[self::LNG + 0.02, self::LAT], [self::LNG + 0.0202, self::LAT + 0.0003]], $steps[2]['line'], 1e-9);
        // The walk in goes through the entrance to the platform
        $this->assertSame([self::LNG - 0.001, self::LAT], $steps[0]['line'][1]);
        $this->assertSame([self::LNG, self::LAT], end($steps[0]['line']));
        $this->assertSame('4', $steps[4]['exit']);
        // Walked from that exit, not from the station's middle
        $this->assertEqualsWithDelta(150, $steps[4]['metres'], 20);
        // Line 1's own 4 minutes end to end, shared by length: both its stretches
        $this->assertSame(4, $steps[1]['minutes']);
        $this->assertSame(
            'Line 1 from Alpha towards Cross, 2 stops; change at Cross to Line 2 towards Echo, 2 stops; get off at Echo, exit 4',
            $route['legs'][0]['note'],
        );
        $this->assertSame(1, $route['legs'][0]['changes']);
        $this->assertSame($route['minutes'], array_sum(array_column($steps, 'minutes')) + 3 + 2 + 2, 'wait, in and out of the stations');
    }

    public function test_over_mcp_a_route_is_told_in_words_with_a_note_for_a_trip()
    {
        $this->fakeOverpass();
        Sleep::fake(syncWithCarbon: true);

        // Not asked about before: fetched, waited for, and answered in one call
        UserServer::actingAs(User::factory()->create())->tool(GetMetroRoute::class, ['places' => [
            ['lat' => self::LAT, 'lng' => self::LNG - 0.002],
            ['lat' => self::LAT + 0.032, 'lng' => self::LNG + 0.021],
        ]])->assertOk()->assertStructuredContent(fn (AssertableJson $json) => $json
            ->where('state', 'ready')
            ->has('legs', 1)
            ->where('legs.0.changes', 1)
            ->where('legs.0.ride_note', 'Line 1 from Alpha towards Cross, 2 stops; change at Cross to Line 2 towards Echo, 2 stops; get off at Echo, exit 4')
            ->where('legs.0.steps.0.entrance', 'A')
            ->where('legs.0.steps.1', ['kind' => 'ride', 'line' => 'Line 1', 'towards' => 'Cross', 'from' => 'Alpha', 'to' => 'Cross (ครอส)', 'stops' => 2, 'minutes' => 4])
            ->where('legs.0.steps.2.at', 'Cross (ครอส)')
            ->where('legs.0.steps.4.exit', '4')
            ->etc());
    }

    public function test_over_mcp_a_city_still_being_fetched_says_so()
    {
        Queue::fake();
        Sleep::fake(syncWithCarbon: true);

        UserServer::actingAs(User::factory()->create())
            ->tool(GetMetroRoute::class, ['places' => [['lat' => self::LAT, 'lng' => self::LNG], ['lat' => self::LAT, 'lng' => self::LNG + 0.02]], 'wait' => 4])
            ->assertOk()
            ->assertStructuredContent(fn (AssertableJson $json) => $json->where('state', 'fetching')->etc());
        Sleep::assertSleptTimes(2);
    }

    public function test_over_mcp_far_from_any_station_is_said_plainly()
    {
        $this->fakeOverpass();
        $this->warmUp();

        // South of every station, in the same patch of the map
        UserServer::actingAs(User::factory()->create())
            ->tool(GetMetroRoute::class, ['places' => [['lat' => self::LAT - 0.15, 'lng' => self::LNG], ['lat' => self::LAT - 0.15, 'lng' => self::LNG + 0.02]]])
            ->assertHasErrors(['No metro station within 2 km']);
    }

    public function test_a_long_route_s_note_for_a_trip_is_its_rides()
    {
        $router = new MetroRouter([]);
        $ride = fn (string $line, string $to) => ['kind' => 'ride', 'line' => ['label' => $line], 'to' => ['name' => $to]];
        $short = (new \ReflectionMethod($router, 'shortNote'))->invoke($router, [
            $ride('Line 13', 'Wuning Road'), ['kind' => 'change'], $ride('Line 14', 'Yuyuan Garden'), ['kind' => 'walk', 'exit' => '7'],
        ]);

        $this->assertSame('Line 13 to Wuning Road, Line 14 to Yuyuan Garden; exit 7', $short);
    }

    public function test_a_line_mapped_one_way_is_ridden_back_too()
    {
        $this->fakeOverpass();
        $this->warmUp();

        $steps = $this->actingAs(User::factory()->create())->postJson(route('map-services.metro.route'), ['stops' => [
            ['lat' => self::LAT + 0.032, 'lng' => self::LNG + 0.021],
            ['lat' => self::LAT, 'lng' => self::LNG + 0.021],
        ]])->assertJsonPath('state', 'ready')->json('legs.0.steps');

        // Line 2 is mapped both ways: Echo to Cross is "towards Cross"
        $this->assertSame('Cross', $steps[1]['towards']);
    }

    public function test_a_place_in_a_patch_not_looked_at_yet_is_ridden_to_on_a_network_already_kept()
    {
        $this->fakeOverpass();
        Metro::fetchCell(Metro::cellOf(self::LAT, self::LNG));
        Queue::fake();

        // Just west of Alpha is the next cell over, which no map has looked at
        $this->assertNotSame(Metro::cellOf(self::LAT, self::LNG), Metro::cellOf(self::LAT, self::LNG - 0.002));

        $this->actingAs(User::factory()->create())->postJson(route('map-services.metro.route'), ['stops' => [
            ['lat' => self::LAT, 'lng' => self::LNG - 0.002],
            ['lat' => self::LAT + 0.032, 'lng' => self::LNG + 0.021],
        ]])->assertJsonPath('state', 'ready');

        // Its own lookup still goes on the queue, for the map
        Queue::assertPushed(FetchMetro::class, fn (FetchMetro $job) => $job->cell === Metro::cellOf(self::LAT, self::LNG - 0.002));
    }

    public function test_far_from_any_station_there_is_no_metro_route()
    {
        $this->fakeOverpass();
        $this->warmUp();
        Metro::fetchCell(Metro::cellOf(self::LAT + 0.2, self::LNG + 0.2));

        $this->actingAs(User::factory()->create())->postJson(route('map-services.metro.route'), ['stops' => [
            ['lat' => self::LAT, 'lng' => self::LNG],
            ['lat' => self::LAT + 0.2, 'lng' => self::LNG + 0.2],
        ]])->assertOk()->assertJsonPath('state', 'none');
    }

    public function test_where_no_metro_runs_it_says_so_and_asks_no_more()
    {
        Http::fake(['*' => Http::response(['elements' => []])]);
        $user = User::factory()->create();

        $this->actingAs($user)->getJson(route('map-services.metro.near', ['lat' => 40.0, 'lng' => -100.0]));
        $this->actingAs($user)->getJson(route('map-services.metro.near', ['lat' => 40.0, 'lng' => -100.0]))
            ->assertExactJson(['state' => 'none', 'networks' => []]);

        Http::assertSentCount(1);
    }

    public function test_busy_servers_are_tried_in_turn_and_a_failure_is_said_and_kept_a_while()
    {
        $this->fakeOverpass();
        $this->busy = true;
        $user = User::factory()->create();

        $this->actingAs($user)->getJson(route('map-services.metro.near', ['lat' => self::LAT, 'lng' => self::LNG]));
        $this->actingAs($user)->getJson(route('map-services.metro.near', ['lat' => self::LAT, 'lng' => self::LNG]))
            ->assertJsonPath('state', 'failed')
            ->assertJsonPath('message', fn (string $why) => str_contains($why, 'answered 429'));

        // Each server once, and not again while the failure is kept
        Http::assertSentCount(count(Overpass::SERVERS));
        $this->actingAs($user)->getJson(route('map-services.metro.near', ['lat' => self::LAT, 'lng' => self::LNG]));
        Http::assertSentCount(count(Overpass::SERVERS));

        $this->travel(Metro::RETRY_MINUTES + 1)->minutes();
        $this->busy = false;
        $this->actingAs($user)->getJson(route('map-services.metro.near', ['lat' => self::LAT, 'lng' => self::LNG]));
        $this->actingAs($user)->getJson(route('map-services.metro.near', ['lat' => self::LAT, 'lng' => self::LNG]))
            ->assertJsonPath('state', 'ready');
    }

    public function test_a_network_kept_a_month_is_fetched_again_and_shown_meanwhile()
    {
        $this->fakeOverpass();
        $this->warmUp();

        $this->travel(Metro::FRESH_DAYS + 1)->days();
        Queue::fake();

        $this->actingAs(User::factory()->create())->getJson(route('map-services.metro.near', ['lat' => self::LAT, 'lng' => self::LNG]))
            ->assertJsonPath('state', 'ready');
        Queue::assertPushed(FetchMetro::class, fn (FetchMetro $job) => $job->network === null);
    }

    public function test_a_network_is_kept_by_the_browser_only_by_its_version()
    {
        $this->fakeOverpass();
        $this->warmUp();
        $user = User::factory()->create();

        $near = $this->actingAs($user)->getJson(route('map-services.metro.near', ['lat' => self::LAT, 'lng' => self::LNG]))->json('networks.0');
        $this->assertSame(Metro::version($near['id']), $near['version']);

        // By its version a browser may keep it a week; without, it asks again each time
        $this->assertStringContainsString('max-age=604800', (string) $this->actingAs($user)
            ->get(route('map-services.metro.network', ['id' => $near['id'], 'v' => $near['version']]))->headers->get('Cache-Control'));
        $this->assertStringContainsString('max-age=0', (string) $this->actingAs($user)
            ->get(route('map-services.metro.network', $near['id']))->headers->get('Cache-Control'));

        // Fetched again, it has a new version: a copy of the old one is never asked for
        $this->travel(5)->seconds();
        Storage::disk('local')->put('maps/metro/networks/'.$near['id'].'.json', (string) Storage::disk('local')->get('maps/metro/networks/'.$near['id'].'.json'));
        touch(Storage::disk('local')->path('maps/metro/networks/'.$near['id'].'.json'), now()->timestamp);
        $this->assertNotSame($near['version'], $this->actingAs($user)
            ->getJson(route('map-services.metro.near', ['lat' => self::LAT, 'lng' => self::LNG]))->json('networks.0.version'));
    }

    public function test_an_unknown_network_is_not_found()
    {
        $this->actingAs(User::factory()->create())
            ->getJson(route('map-services.metro.network', 'abcdef012345'))
            ->assertNotFound();
    }

    /** The made-up city asked about, so its network is kept. */
    private function warmUp(): void
    {
        Metro::fetchCell(Metro::cellOf(self::LAT, self::LNG));
        // West of Alpha is the next cell over
        Metro::fetchCell(Metro::cellOf(self::LAT, self::LNG - 0.002));
    }

    /**
     * Overpass answering for the made-up city: the cell's question with the
     * routes' tags, the network's with everything.
     */
    private function fakeOverpass(): void
    {
        $tags1 = ['type' => 'route', 'route' => 'subway', 'ref' => '1', 'network' => 'Test Metro', 'colour' => '#E3002B'];
        $tags2 = ['type' => 'route', 'route' => 'subway', 'ref' => '2', 'network' => 'Test Metro'];

        $stop = fn (int $id, string $name, float $lat, float $lng, array $more = []) => [
            'type' => 'node', 'id' => $id, 'lat' => $lat, 'lon' => $lng,
            'tags' => ['railway' => 'stop', 'public_transport' => 'stop_position', 'name' => $name, ...$more],
        ];
        $member = fn (int $id) => ['type' => 'node', 'ref' => $id, 'role' => 'stop'];

        $network = [
            ['type' => 'relation', 'id' => 11, 'tags' => [...$tags1, 'to' => 'Cross', 'duration' => '00:04'], 'members' => [
                $member(1), $member(2), $member(3),
                ['type' => 'way', 'ref' => 100, 'role' => ''],
            ]],
            // The other way, a platform among its members, not a stop
            ['type' => 'relation', 'id' => 12, 'tags' => [...$tags1, 'duration' => '00:04'], 'members' => [
                $member(3), ['type' => 'way', 'ref' => 900, 'role' => 'platform'], $member(2), $member(1),
                ['type' => 'way', 'ref' => 100, 'role' => ''],
            ]],
            ['type' => 'relation', 'id' => 21, 'tags' => $tags2, 'members' => [$member(4), $member(5), $member(6)]],
            ['type' => 'relation', 'id' => 22, 'tags' => $tags2, 'members' => [$member(6), $member(5), $member(4)]],
            $stop(1, 'Alpha', self::LAT, self::LNG),
            $stop(2, 'Beta', self::LAT, self::LNG + 0.01),
            $stop(3, 'ครอส', self::LAT, self::LNG + 0.02, ['name:en' => 'Cross']),
            $stop(4, 'ครอส', self::LAT + 0.0003, self::LNG + 0.0202, ['name:en' => 'Cross']),
            $stop(5, 'Delta', self::LAT + 0.015, self::LNG + 0.02),
            $stop(6, 'Echo', self::LAT + 0.03, self::LNG + 0.02),
            // Cross as mapped, between its two lines' stops; a train station of the name far off
            ['type' => 'node', 'id' => 30, 'lat' => self::LAT + 0.0002, 'lon' => self::LNG + 0.0203, 'tags' => ['public_transport' => 'station', 'railway' => 'station', 'station' => 'subway', 'name' => 'ครอส']],
            ['type' => 'node', 'id' => 31, 'lat' => self::LAT + 0.009, 'lon' => self::LNG + 0.02, 'tags' => ['railway' => 'station', 'train' => 'yes', 'name' => 'ครอส']],
            ['type' => 'way', 'id' => 100, 'tags' => ['railway' => 'subway'], 'geometry' => [
                // A bend between Alpha and Beta, which a ride follows
                ['lat' => self::LAT, 'lon' => self::LNG], ['lat' => self::LAT - 0.001, 'lon' => self::LNG + 0.005], ['lat' => self::LAT, 'lon' => self::LNG + 0.01], ['lat' => self::LAT, 'lon' => self::LNG + 0.02],
            ]],
            ['type' => 'node', 'id' => 7, 'lat' => self::LAT, 'lon' => self::LNG - 0.001, 'tags' => ['railway' => 'subway_entrance', 'ref' => 'A']],
            ['type' => 'node', 'id' => 8, 'lat' => self::LAT + 0.031, 'lon' => self::LNG + 0.0205, 'tags' => ['railway' => 'subway_entrance', 'ref' => '4']],
            // Nowhere near a station
            ['type' => 'node', 'id' => 9, 'lat' => self::LAT - 0.05, 'lon' => self::LNG, 'tags' => ['railway' => 'subway_entrance', 'ref' => '9']],
        ];

        Http::fake(fn (Request $request) => $this->busy
            ? Http::response('Too many requests', 429)
            : Http::response(['elements' => str_contains(urldecode($request->body()), 'out tags')
                ? [['type' => 'relation', 'id' => 11, 'tags' => $tags1], ['type' => 'relation', 'id' => 21, 'tags' => $tags2]]
                : $network,
            ]));
    }
}
