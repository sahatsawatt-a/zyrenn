<?php

namespace Tests\Feature;

use App\Mcp\Servers\UserServer;
use App\Mcp\Tools\Things\GetThing;
use App\Mcp\Tools\Things\MoveThing;
use App\Mcp\Tools\Things\StopThing;
use App\Models\Thing\Thing;
use App\Models\User;
use App\Support\Things\ThingParts;
use App\Support\Things\ThingSetup;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\Client\Request;
use Illuminate\Support\Facades\Http;
use Tests\TestCase;

/**
 * A thing's controls and readings (#172): each output moved for 1, 3, 5 or
 * 10 s within what it can be and never past its own longest, then back to
 * rest; Stop all; readings named by their parts, in their units, a raw
 * reading made real by its two-point calibration on a straight line, held
 * at its ends; from the page and over MCP.
 */
class ThingControlsTest extends TestCase
{
    use RefreshDatabase;

    /** The owner's ESP32 bench, as wired on 2026-11-07; the soil sensor as they calibrated it. */
    private const BENCH = [
        ['name' => 'knob', 'kind' => 'analog', 'pins' => ['signal' => '35']],
        ['name' => 'soil', 'kind' => 'soil', 'pins' => ['signal' => 'GPIO34'], 'settings' => ['calibration' => [['raw' => 2900, 'value' => 0], ['raw' => 1100, 'value' => 100]]]],
        ['name' => 'dht', 'kind' => 'dht22', 'pins' => ['data' => 4], 'settings' => ['module' => true]],
        ['name' => 'a', 'kind' => 'servo', 'pins' => ['signal' => 13]],
        ['name' => 'b', 'kind' => 'servo', 'pins' => ['signal' => 14], 'settings' => ['turn' => '360']],
        ['name' => 'relay', 'kind' => 'relay', 'pins' => ['signal' => 26], 'settings' => ['most_on' => 2]],
    ];

    protected function setUp(): void
    {
        parent::setUp();

        config(['things.broker_url' => 'http://mqtt:8083', 'things.broker_key' => 'k']);
        Http::fake(['mqtt:8083/*' => Http::response(['ok' => true])]);
    }

    private function thing(User $user): Thing
    {
        $thing = (new Thing(['name' => 'Bench']))->ownedBy($user, $user);
        $thing->save();
        ThingSetup::save($thing, self::BENCH);

        return $thing->refresh();
    }

    /** @return list<array<mixed>> what the thing was told, in order */
    private function told(): array
    {
        return array_values(Http::recorded(fn (Request $request) => str_ends_with($request->url(), '/publish'))
            ->map(fn (array $sent): array => (array) json_decode($sent[0]->body(), true)['message'])->all());
    }

    public function test_a_raw_reading_is_made_real_on_a_straight_line_held_at_its_ends(): void
    {
        $soil = [['raw' => 2900, 'value' => 0], ['raw' => 1100, 'value' => 100]];

        $this->assertSame(0.0, ThingParts::calibrated(2900, $soil), 'dry');
        $this->assertSame(100.0, ThingParts::calibrated(1100, $soil), 'in water');
        $this->assertSame(50.0, ThingParts::calibrated(2000, $soil), 'halfway');
        $this->assertSame(0.0, ThingParts::calibrated(3400, $soil), 'drier than dry: held at 0');
        $this->assertSame(100.0, ThingParts::calibrated(600, $soil), 'wetter than wet: held at 100');
        $this->assertSame(1234.0, ThingParts::calibrated(1234, []), 'none: as read');
    }

    public function test_readings_are_named_by_their_parts_in_their_units_and_calibrated(): void
    {
        $user = User::factory()->create();
        $thing = $this->thing($user);

        $this->assertSame([
            ['path' => 'sensors.knob', 'part' => 'knob', 'label' => 'knob', 'unit' => '', 'value' => 2048.0, 'raw' => 2048.0],
            ['path' => 'sensors.soil', 'part' => 'soil', 'label' => 'soil', 'unit' => '%', 'value' => 25.0, 'raw' => 2450.0],
            ['path' => 'sensors.dht_temp', 'part' => 'dht', 'label' => 'dht temperature', 'unit' => '°C', 'value' => 27.3, 'raw' => 27.3],
            ['path' => 'sensors.dht_humidity', 'part' => 'dht', 'label' => 'dht humidity', 'unit' => '%', 'value' => 58.4, 'raw' => 58.4],
            ['path' => 'joints.a', 'part' => 'a', 'label' => 'a', 'unit' => '', 'value' => 90.0, 'raw' => 90.0],
        ], ThingParts::readingsOf($thing->partsOf(), ['sensors' => ['knob' => 2048, 'soil' => 2450, 'dht_temp' => 27.3, 'dht_humidity' => 58.4, 'stray' => 4], 'joints' => ['a' => 90]]));

        // Said flat by a sketch of its own: found by name
        $this->assertSame([['path' => 'sensors.soil', 'part' => 'soil', 'label' => 'soil', 'unit' => '%', 'value' => 25.0, 'raw' => 2450.0]], ThingParts::readingsOf($thing->partsOf(), ['soil' => 2450]));

        // Over MCP, what it said last
        $thing->forceFill(['last_message' => ['sensors' => ['soil' => 1100]]])->save();
        $readings = $this->mcpAnswer($user, GetThing::class, ['ref_id' => $thing->ref_id])['readings'];
        $this->assertSame([['path' => 'sensors.soil', 'part' => 'soil', 'label' => 'soil', 'unit' => '%', 'value' => 100, 'raw' => 1100]], $readings);
    }

    public function test_each_output_is_moved_within_what_it_can_be_for_a_time_then_rests(): void
    {
        $user = User::factory()->create();
        $thing = $this->thing($user);
        $move = fn (array $body) => $this->actingAs($user)->postJson(route('things.move', $thing), $body);

        $move(['part' => 'a', 'value' => 135])->assertOk()->assertExactJson(['part' => 'a', 'value' => 135, 'for' => 3]);
        $move(['part' => 'b', 'value' => -0.5, 'for' => 1])->assertOk();
        // A relay is on or off; never past its own longest, 2 s
        $move(['part' => 'relay', 'value' => 0.8, 'for' => 10])->assertOk()->assertExactJson(['part' => 'relay', 'value' => 1, 'for' => 2]);

        $this->assertSame([
            ['set' => ['a' => 135], 'for' => 3],
            ['set' => ['b' => -0.5], 'for' => 1],
            ['set' => ['relay' => 1], 'for' => 2],
        ], $this->told());

        foreach ([
            [['part' => 'a', 'value' => 200], '"a" goes from 0 to 180.'],
            [['part' => 'b', 'value' => 2], '"b" goes from -1 to 1.'],
            [['part' => 'a', 'value' => 90, 'for' => 30], '"for" is 1, 3, 5, 10 seconds.'],
            [['part' => 'knob', 'value' => 1], 'It has no output called "knob": its outputs are a, b, relay.'],
        ] as [$body, $said]) {
            $move($body)->assertStatus(422)->assertJsonPath('message', $said);
        }

        $this->assertCount(3, $this->told(), 'nothing out of range sent');

        // Only those who may tell it what to do
        $this->actingAs(User::factory()->create())->postJson(route('things.move', $thing), ['part' => 'a', 'value' => 90])->assertForbidden();
    }

    public function test_stop_all_rests_everything_from_the_page_and_over_mcp(): void
    {
        $user = User::factory()->create();
        $thing = $this->thing($user);

        $this->actingAs($user)->postJson(route('things.stop', $thing))->assertOk()->assertExactJson(['stopped' => true]);
        $this->assertSame(['ref_id' => $thing->ref_id, 'stopped' => true], $this->mcpAnswer($user, StopThing::class, ['ref_id' => $thing->ref_id]));

        $sent = $this->mcpAnswer($user, MoveThing::class, ['ref_id' => $thing->ref_id, 'part' => 'a', 'value' => 45, 'for' => 5]);
        $this->assertSame(['part' => 'a', 'value' => 45, 'for' => 3], $sent['sent'], 'its own longest, 3 s, before the 5 asked');
        UserServer::actingAs($user)->tool(MoveThing::class, ['ref_id' => $thing->ref_id, 'part' => 'a', 'value' => 999])->assertHasErrors(['"a" goes from 0 to 180.']);

        $this->assertSame([['stop' => true], ['stop' => true], ['set' => ['a' => 45], 'for' => 3]], $this->told());
    }
}
