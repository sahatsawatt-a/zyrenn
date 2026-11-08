<?php

namespace Tests\Feature;

use App\Mcp\Servers\UserServer;
use App\Mcp\Tools\Things\GetThingTests;
use App\Mcp\Tools\Things\RunThingTest;
use App\Models\Thing\Thing;
use App\Models\User;
use App\Support\Things\ThingSetup;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\Client\Request;
use Illuminate\Http\JsonResponse;
use Illuminate\Support\Facades\Http;
use Illuminate\Testing\TestResponse;
use Tests\TestCase;

/**
 * A guided test for each of a thing's parts (#171): what the person at the
 * bench is asked to do, what the thing then says checked, each step ended
 * by what it hears or by its time; an output moved by the board's own test,
 * time-limited and rested after; a failure's likely cause, as found on the
 * bench; a soil sensor's readings kept as its calibration; the record kept,
 * each part's last result shown; from the page and over MCP.
 */
class ThingTestsTest extends TestCase
{
    use RefreshDatabase;

    private const KEY = 'test-broker-key';

    /** The owner's ESP32 bench, as wired on 2026-11-07. */
    private const BENCH = [
        ['name' => 'knob', 'kind' => 'analog', 'pins' => ['signal' => '35']],
        ['name' => 'soil', 'kind' => 'soil', 'pins' => ['signal' => 'GPIO34']],
        ['name' => 'dht', 'kind' => 'dht22', 'pins' => ['data' => 4], 'settings' => ['module' => true]],
        ['name' => 'distance', 'kind' => 'hcsr04', 'pins' => ['trig' => 5, 'echo' => 18]],
        ['name' => 'a', 'kind' => 'servo', 'pins' => ['signal' => 13]],
        ['name' => 'relay', 'kind' => 'relay', 'pins' => ['signal' => 26]],
        ['name' => 'pump', 'kind' => 'output', 'pins' => ['signal' => 27]],
    ];

    protected function setUp(): void
    {
        parent::setUp();

        config([
            'queue.default' => 'database',
            'things.broker_url' => 'http://mqtt:8083',
            'things.broker_key' => self::KEY,
        ]);
        Http::fake(['mqtt:8083/*' => Http::response(['ok' => true])]);
    }

    private function thing(User $user, bool $online = true): Thing
    {
        $thing = (new Thing(['name' => 'Bench']))->ownedBy($user, $user);
        $thing->save();
        ThingSetup::save($thing, self::BENCH);
        $thing->forceFill(['online' => $online])->save();

        return $thing->refresh();
    }

    /**
     * @param  array<string, mixed>  $message
     * @return TestResponse<JsonResponse>
     */
    private function says(Thing $thing, array $message): TestResponse
    {
        return $this->withHeader('X-Things-Key', self::KEY)
            ->postJson('/internal/things/heard', ['ref' => $thing->ref_id, 'message' => $message])
            ->assertOk();
    }

    /** @return array<string, mixed> */
    private function tests(User $user, Thing $thing): array
    {
        return $this->actingAs($user)->getJson(route('things.tests', $thing))->assertOk()->json();
    }

    /** @return list<array<mixed>> what the thing was told, in order */
    private function told(): array
    {
        return array_values(Http::recorded(fn (Request $request) => str_ends_with($request->url(), '/publish'))
            ->map(fn (array $sent): array => (array) json_decode($sent[0]->body(), true)['message'])->all());
    }

    public function test_a_knob_passes_once_it_has_been_turned_end_to_end(): void
    {
        $user = User::factory()->create();
        $thing = $this->thing($user);

        $begun = $this->actingAs($user)->postJson(route('things.tests.store', $thing), ['parts' => ['knob']])->assertOk()->json();
        $this->assertSame('Turn it to one end and hold it there a moment, then all the way to the other end.', $begun['running']['steps'][0]['say']);
        $this->assertSame([], $this->told(), 'a sensor is only watched');

        $this->says($thing, ['sensors' => ['knob' => 150, 'soil' => 2900]]);
        $this->assertSame('running', $this->tests($user, $thing)['running']['state']);
        $this->says($thing, ['sensors' => ['knob' => 4012, 'soil' => 2900]]);

        // Seen end to end: passed at once, not at its time's end
        $tests = $this->tests($user, $thing);
        $this->assertNull($tests['running']);
        $this->assertSame('passed', $tests['last']['knob']['state']);
        $this->assertSame('It went from 150 to 4012.', $tests['last']['knob']['said']);

        // Its step's job, come later, changes nothing
        $this->travel(13)->seconds();
        $this->work();
        $this->assertCount(1, $this->tests($user, $thing)['runs']);
    }

    public function test_a_failure_says_its_likely_cause(): void
    {
        $user = User::factory()->create();
        $thing = $this->thing($user);

        // Nothing from it at all
        $this->actingAs($user)->postJson(route('things.tests.store', $thing), ['parts' => ['knob']])->assertOk();
        $this->travel(13)->seconds();
        $this->work();
        $this->assertSame('No reading from it: check its 3V3, GND and signal wires (signal on GPIO35).', $this->tests($user, $thing)['last']['knob']['said']);

        // It and everything else at 0: the power dipped
        $this->actingAs($user)->postJson(route('things.tests.store', $thing), ['parts' => ['knob']])->assertOk();
        $this->says($thing, ['sensors' => ['knob' => 0, 'soil' => 0, 'distance' => 0]]);
        $this->travel(13)->seconds();
        $this->work();
        $this->assertStringStartsWith('It reads 0, and so does everything else: the power dipped.', $this->tests($user, $thing)['last']['knob']['said']);

        // An HC-SR04 whose echo goes straight into a pin
        $this->actingAs($user)->postJson(route('things.tests.store', $thing), ['parts' => ['distance']])->assertOk();
        $this->says($thing, ['sensors' => ['distance' => 0.0, 'knob' => 900]]);
        $this->travel(9)->seconds();
        $this->work();
        $tests = $this->tests($user, $thing);
        $this->assertSame('failed', $tests['last']['distance']['state']);
        $this->assertStringStartsWith('Its echo goes straight into a GPIO: add the divider', $tests['last']['distance']['said']);
    }

    public function test_an_output_is_moved_by_the_boards_own_test_once_it_is_clear_and_rested_after(): void
    {
        $user = User::factory()->create();
        $thing = $this->thing($user);

        // Asked first; with water, said so
        $this->actingAs($user)->postJson(route('things.tests.store', $thing), ['parts' => ['relay']])
            ->assertStatus(422)->assertJsonPath('message', 'Testing "relay" moves it: make sure it is clear of hands and things, then say it is ready.');
        $this->actingAs($user)->postJson(route('things.tests.store', $thing), ['parts' => ['pump']])
            ->assertStatus(422)->assertJsonPath('message', fn (string $said) => str_contains($said, 'water is involved'));

        $this->actingAs($user)->postJson(route('things.tests.store', $thing), ['parts' => ['relay'], 'ready' => true])->assertOk();
        $this->assertSame([['test' => 'relay']], $this->told());

        $this->says($thing, ['event' => 'testing', 'part' => 'relay']);
        $this->says($thing, ['sensors' => ['knob' => 1], 'joints' => ['relay' => 1]]);
        $this->says($thing, ['event' => 'tested', 'part' => 'relay']);

        $tests = $this->tests($user, $thing);
        $this->assertSame('passed', $tests['last']['relay']['state']);
        $this->assertSame([['test' => 'relay'], ['stop' => true]], $this->told(), 'rested after, whatever it did');

        // A board that never takes the test
        $this->actingAs($user)->postJson(route('things.tests.store', $thing), ['parts' => ['a'], 'ready' => true])->assertOk();
        $this->travel(10)->seconds();
        $this->work();
        $this->assertStringStartsWith('The board didn\'t take the test: is it running its program', $this->tests($user, $thing)['last']['a']['said']);
    }

    public function test_a_soil_sensor_read_dry_then_in_water_keeps_them_as_its_calibration(): void
    {
        $user = User::factory()->create();
        $thing = $this->thing($user);

        $this->actingAs($user)->postJson(route('things.tests.store', $thing), ['parts' => ['soil']])->assertOk();
        foreach ([2910, 2895, 2902] as $raw) {
            $this->says($thing, ['sensors' => ['soil' => $raw]]);
        }
        $this->travel(6)->seconds();
        $this->work();

        $running = $this->tests($user, $thing)['running'];
        $this->assertSame(1, $running['step']);
        $this->assertSame('Now put it in water, up to its line.', $running['steps'][1]['say']);

        foreach ([1300, 1180, 1190] as $raw) {
            $this->says($thing, ['sensors' => ['soil' => $raw]]);
        }
        $this->travel(10)->seconds();
        $this->work();

        $tests = $this->tests($user, $thing);
        $this->assertSame('passed', $tests['last']['soil']['state']);
        $this->assertSame('Dry it read 2902, in water 1190: kept as its calibration.', $tests['last']['soil']['said']);
        $soil = collect($thing->refresh()->partsOf())->firstWhere('name', 'soil');
        $this->assertSame([['raw' => 2902, 'value' => 0], ['raw' => 1190, 'value' => 100]], $soil['settings']['calibration']);
        $this->assertArrayHasKey('tests', (array) $thing->getAttribute('settings'), 'its record kept through keeping its parts');
    }

    public function test_all_its_parts_one_after_another_and_stopped(): void
    {
        $user = User::factory()->create();
        $thing = $this->thing($user);

        $this->actingAs($user)->postJson(route('things.tests.store', $thing), ['parts' => ['dht', 'knob'], 'ready' => true])->assertOk();
        $this->says($thing, ['sensors' => ['dht_temp' => 27.4, 'dht_humidity' => 61]]);

        $tests = $this->tests($user, $thing);
        $this->assertSame('It read 27.4 °C, 61 %.', $tests['last']['dht']['said']);
        $this->assertSame('knob', $tests['running']['part'], 'the next begun at once');

        $this->actingAs($user)->deleteJson(route('things.tests.stop', $thing))->assertOk();
        $tests = $this->tests($user, $thing);
        $this->assertNull($tests['running']);
        $this->assertSame('stopped', $tests['last']['knob']['state']);
        $this->assertContains(['stop' => true], $this->told());
    }

    public function test_only_when_it_is_on_and_by_those_who_may_tell_it(): void
    {
        $user = User::factory()->create();
        $off = $this->thing($user, online: false);

        $this->actingAs($user)->postJson(route('things.tests.store', $off), ['parts' => ['knob']])
            ->assertStatus(422)->assertJsonPath('message', fn (string $said) => str_starts_with($said, 'It isn\'t on'));

        $thing = $this->thing($user);
        $this->actingAs(User::factory()->create())->postJson(route('things.tests.store', $thing), ['parts' => ['knob']])->assertForbidden();

        $this->actingAs($user)->postJson(route('things.tests.store', $thing), ['parts' => ['knob']])->assertOk();
        $this->actingAs($user)->postJson(route('things.tests.store', $thing), ['parts' => ['dht']])
            ->assertStatus(422)->assertJsonPath('message', 'A test of "knob" is running: wait for it, or stop it.');
    }

    public function test_over_mcp(): void
    {
        $user = User::factory()->create();
        $thing = $this->thing($user);

        $begun = $this->mcpAnswer($user, RunThingTest::class, ['ref_id' => $thing->ref_id, 'part' => 'dht', 'wait' => false]);
        $this->assertFalse($begun['done']);
        $this->assertSame('dht', $begun['running']['part']);

        $this->says($thing, ['sensors' => ['dht_temp' => 26, 'dht_humidity' => 55]]);
        $tests = $this->mcpAnswer($user, GetThingTests::class, ['ref_id' => $thing->ref_id]);
        $this->assertSame('passed', $tests['last']['dht']['state']);
        $this->assertTrue($tests['plans']['pump']['water']);

        // Moving one asks first
        UserServer::actingAs($user)->tool(RunThingTest::class, ['ref_id' => $thing->ref_id, 'part' => 'relay'])
            ->assertHasErrors(['Testing "relay" moves it']);
    }
}
