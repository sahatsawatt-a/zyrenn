<?php

namespace Tests\Feature;

use App\Mcp\Servers\UserServer;
use App\Mcp\Tools\Boards\CreateCircuit;
use App\Mcp\Tools\Things\GetThing;
use App\Mcp\Tools\Things\UpdateThing;
use App\Models\Board\Board;
use App\Models\Thing\Thing;
use App\Models\User;
use App\Support\Things\ThingParts;
use App\Support\Things\ThingProblem;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

/**
 * What is wired to a thing (#168): its parts by kind, on its pins, with
 * every setting its kind takes, defaults filled in and limits held; what is
 * wired so it won't work said, as the circuit bench says it, not refused;
 * read off a Circuits drawing; kept from the page and over MCP alike.
 */
class ThingPartsTest extends TestCase
{
    use RefreshDatabase;

    private const ESP32 = ['board' => 'esp32', 'most_on_cap' => 10];

    /** The owner's ESP32 bench, as wired on 2026-11-07. */
    private const BENCH = [
        ['name' => 'knob', 'kind' => 'analog', 'pins' => ['signal' => '35']],
        ['name' => 'soil', 'kind' => 'soil', 'pins' => ['signal' => 'GPIO34'], 'settings' => ['calibration' => [['raw' => 2900, 'value' => 0], ['raw' => 1100, 'value' => 100]]]],
        ['name' => 'dht', 'kind' => 'dht22', 'pins' => ['data' => 4], 'settings' => ['module' => true]],
        ['name' => 'distance', 'kind' => 'hcsr04', 'pins' => ['trig' => 5, 'echo' => 18], 'settings' => ['echo_divided' => true]],
        ['name' => 'a', 'kind' => 'servo', 'pins' => ['signal' => 13]],
        ['name' => 'b', 'kind' => 'servo', 'pins' => ['signal' => 14], 'settings' => ['turn' => '360']],
        ['name' => 'relay', 'kind' => 'relay', 'pins' => ['signal' => 26]],
    ];

    /**
     * @param  array<array-key, mixed>  $parts
     * @param  array{board: string, most_on_cap: int|float}  $settings
     * @return list<array{name: string, kind: string, pins: array<string, string>, settings: array<string, mixed>}>
     */
    private function clean(array $parts, array $settings = self::ESP32): array
    {
        return ThingParts::clean($parts, $settings, fn (string $problem) => throw new ThingProblem($problem));
    }

    public function test_each_part_keeps_every_setting_its_kind_takes_its_defaults_filled_in(): void
    {
        $parts = collect($this->clean(self::BENCH))->keyBy('name');

        $this->assertSame(['signal' => 'GPIO35'], $parts['knob']['pins']);
        $this->assertSame(['resolution' => 12, 'attenuation' => '11db', 'interval_ms' => 500, 'smoothing' => 1, 'unit' => '', 'decimals' => 0, 'calibration' => []], $parts['knob']['settings']);
        $this->assertSame('%', $parts['soil']['settings']['unit']);
        $this->assertSame(2000, $parts['dht']['settings']['interval_ms'], 'a DHT22 reads every 2 s');
        $this->assertSame(['turn' => '180', 'min_us' => 500, 'max_us' => 2400, 'frequency' => 50, 'rest' => 90, 'most_on' => 3], $parts['a']['settings']);
        $this->assertSame(0, $parts['b']['settings']['rest'], 'a 360° servo rests stopped');
        $this->assertSame('low', $parts['relay']['settings']['active'], 'a relay module is active-low unless said');

        $this->assertSame([], ThingParts::check(array_values($parts->all()), self::ESP32)['problems']);
    }

    public function test_what_cant_be_is_refused_by_what_it_is(): void
    {
        foreach ([
            [['name' => 'x', 'kind' => 'laser', 'pins' => []], '"kind" is one of'],
            [['name' => '2fast', 'kind' => 'led', 'pins' => ['signal' => 2]], '"name" is what its readings'],
            [['name' => 'led', 'kind' => 'led', 'pins' => ['signal' => 40]], 'its "signal" pin is none of the ESP32'],
            [['name' => 'soil', 'kind' => 'soil', 'pins' => ['out' => 34]], 'has no "out" pin: its pins are signal'],
            [['name' => 'soil', 'kind' => 'soil', 'pins' => []], 'its "signal" pin is missing'],
            [['name' => 'a', 'kind' => 'servo', 'pins' => ['signal' => 13], 'settings' => ['max_us' => 5000]], '"max_us" is a number from 1800 to 2800'],
            [['name' => 'a', 'kind' => 'servo', 'pins' => ['signal' => 13], 'settings' => ['most_on' => 30]], 'over this thing’s cap of 10 s'],
            [['name' => 'r', 'kind' => 'relay', 'pins' => ['signal' => 26], 'settings' => ['volume' => 3]], 'has no setting "volume"'],
            [['name' => 'd', 'kind' => 'dht22', 'pins' => ['data' => 4], 'settings' => ['interval_ms' => 500]], 'every 2 s at the most'],
            [['name' => 's', 'kind' => 'soil', 'pins' => ['signal' => 34], 'settings' => ['calibration' => [['raw' => 5, 'value' => 0], ['raw' => 5, 'value' => 9]]]], 'at different raw readings'],
        ] as [$part, $said]) {
            try {
                $this->clean([$part]);
                $this->fail('kept: '.json_encode($part));
            } catch (ThingProblem $problem) {
                $this->assertStringContainsString($said, $problem->getMessage());
            }
        }

        // Raised by an expert, the cap lets an output stay on longer
        $long = $this->clean([['name' => 'a', 'kind' => 'servo', 'pins' => ['signal' => 13], 'settings' => ['most_on' => 30]]], ['board' => 'esp32', 'most_on_cap' => 60]);
        $this->assertSame(30, $long[0]['settings']['most_on']);
    }

    public function test_a_board_wired_so_it_wont_work_is_said_not_refused(): void
    {
        $checks = ThingParts::check($this->clean([
            ['name' => 'led', 'kind' => 'led', 'pins' => ['signal' => 34]],
            ['name' => 'knob', 'kind' => 'analog', 'pins' => ['signal' => 25]],
            ['name' => 'soil', 'kind' => 'soil', 'pins' => ['signal' => 13]],
            ['name' => 'relay', 'kind' => 'relay', 'pins' => ['signal' => 13]],
            ['name' => 'distance', 'kind' => 'hcsr04', 'pins' => ['trig' => 12, 'echo' => 18]],
            ['name' => 'dht', 'kind' => 'dht22', 'pins' => ['data' => 4]],
            ['name' => 'oled', 'kind' => 'i2c', 'pins' => ['sda' => 21, 'scl' => 22]],
            ['name' => 'imu', 'kind' => 'i2c', 'pins' => ['sda' => 21, 'scl' => 22], 'settings' => ['address' => '0x68']],
        ]), self::ESP32);

        $this->assertEqualsCanonicalizing([
            'led (signal) on GPIO34: GPIO34 only reads. It can\'t drive anything: use another pin.',
            'knob (signal) on GPIO25: GPIO25 is on ADC2, which can\'t read while Wi-Fi is on. Use GPIO 32 to 39.',
            'soil (signal) on GPIO13: GPIO13 is on ADC2, which can\'t read while Wi-Fi is on. Use GPIO 32 to 39.',
            'relay (signal) on GPIO13: soil is on GPIO13 too. One part to a pin.',
            'distance (echo) on GPIO18: ECHO answers at 5 V, more than an ESP32 pin takes (3.6 V). Bring it down with 1 kΩ from ECHO to the pin and 2 kΩ from the pin to GND, then tick “ECHO divided”.',
        ], $checks['problems'], 'two I²C devices share their bus');
        $this->assertContains('distance (trig) on GPIO12: held HIGH as the board starts, GPIO12 sets its flash to 1.8 V and it won\'t boot. Another pin is safer.', $checks['cautions']);
        $this->assertContains('dht (data) on GPIO4: a bare DHT22 needs a 10 kΩ pull-up from DATA to VCC. A 3-pin module has it on its board: tick “module”.', $checks['cautions']);

        // An Uno: its pins by its names, speed only on its PWM pins
        $uno = ['board' => 'uno', 'most_on_cap' => 10];
        $this->assertSame(
            ['motor (enable) on D7: an Uno sets speed only on D3, D5, D6, D9, D10 and D11.'],
            ThingParts::check($this->clean([['name' => 'motor', 'kind' => 'motor', 'pins' => ['in1' => 'd8', 'in2' => 4, 'enable' => 7]]], $uno), $uno)['problems'],
        );
    }

    public function test_calibration_makes_raw_readings_real_on_a_line_held_at_its_ends(): void
    {
        $soil = [['raw' => 2900, 'value' => 0], ['raw' => 1100, 'value' => 100]];

        $this->assertEqualsWithDelta(50.0, ThingParts::calibrated(2000, $soil), 1e-9);
        $this->assertSame(0.0, ThingParts::calibrated(3500, $soil), 'drier than dry is 0%');
        $this->assertSame(100.0, ThingParts::calibrated(800, $soil), 'wetter than wet is 100%');
        $this->assertSame(1234.0, ThingParts::calibrated(1234, []), 'none: as read');
    }

    public function test_its_parts_are_kept_from_the_page_and_read_off_a_circuit_to_look_at_first(): void
    {
        $user = User::factory()->create();
        $thing = (new Thing(['name' => 'Bench']))->ownedBy($user, $user);
        $thing->save();

        $this->actingAs($user)->putJson(route('things.parts', $thing), ['parts' => self::BENCH])
            ->assertOk()
            ->assertJsonPath('thing.parts.0.name', 'knob')
            ->assertJsonPath('thing.parts.4.settings.rest', 90)
            ->assertJsonPath('thing.checks.problems', []);

        $this->actingAs($user)->putJson(route('things.parts', $thing), ['parts' => [['name' => 'x', 'kind' => 'laser']]])
            ->assertStatus(422)
            ->assertJsonPath('message', fn (string $said) => str_contains($said, '"kind" is one of'));
        $this->assertCount(7, $thing->refresh()->partsOf(), 'refused, it keeps what it had');

        // Someone else's thing is not theirs to wire
        $this->actingAs(User::factory()->create())->putJson(route('things.parts', $thing), ['parts' => []])->assertForbidden();

        UserServer::actingAs($user)->tool(CreateCircuit::class, ['title' => 'Step 3', 'circuit' => "U1: esp32\nS1: dht22 module\nU1.3V3 -- S1.VCC\nS1.DATA -- U1.GPIO4\nS1.GND -- U1.GND"])->assertOk();
        $circuit = Board::query()->where('title', 'Step 3')->firstOrFail();

        $this->actingAs($user)->getJson(route('things.from-circuit', ['thing' => $thing, 'circuit' => $circuit->ref_id]))
            ->assertOk()
            ->assertJsonPath('settings.board', 'esp32')
            ->assertJsonPath('parts.0.name', 'dht')
            ->assertJsonPath('parts.0.pins.data', 'GPIO4')
            ->assertJsonPath('parts.0.settings.module', true)
            ->assertJsonPath('parts.0.from', 'S1')
            ->assertJsonPath('left', []);
        $this->assertCount(7, $thing->refresh()->partsOf(), 'only read: nothing kept yet');
    }

    public function test_its_parts_are_read_and_changed_over_mcp(): void
    {
        $user = User::factory()->create();
        $thing = (new Thing(['name' => 'Bench']))->ownedBy($user, $user);
        $thing->save();

        $made = $this->mcpAnswer($user, UpdateThing::class, ['ref_id' => $thing->ref_id, 'add' => self::BENCH]);
        $this->assertCount(7, $made['parts']);

        $changed = $this->mcpAnswer($user, UpdateThing::class, [
            'ref_id' => $thing->ref_id,
            'remove' => ['knob'],
            'change' => [['name' => 'b', 'rename' => 'wheel', 'settings' => ['most_on' => 5]]],
            'add' => [['name' => 'led', 'kind' => 'led', 'pins' => ['signal' => 34]]],
        ]);
        /** @var list<array<string, mixed>> $list */
        $list = $changed['parts'];
        $parts = collect($list)->keyBy('name');
        $this->assertFalse($parts->has('knob'));
        $this->assertSame(5, $parts['wheel']['settings']['most_on']);
        $this->assertSame('360', $parts['wheel']['settings']['turn'], 'what was not said stays');
        $this->assertContains('led (signal) on GPIO34: GPIO34 only reads. It can\'t drive anything: use another pin.', $changed['checks']['problems']);

        $got = $this->mcpAnswer($user, GetThing::class, ['ref_id' => $thing->ref_id]);
        $this->assertSame(['board' => 'esp32', 'most_on_cap' => 10], $got['settings']);
        $this->assertArrayNotHasKey('secret', $got);

        UserServer::actingAs($user)->tool(UpdateThing::class, ['ref_id' => $thing->ref_id, 'remove' => ['nothing']])->assertHasErrors();
        UserServer::actingAs(User::factory()->create())->tool(GetThing::class, ['ref_id' => $thing->ref_id])->assertHasErrors();

        // Read off a drawing, replacing what it had
        UserServer::actingAs($user)->tool(CreateCircuit::class, ['title' => 'Relay step', 'circuit' => "U1: esp32\nK1: relay_module\nU1.VIN -- K1.VCC\nK1.GND -- U1.GND\nU1.GPIO26 -- K1.IN"])->assertOk();
        $circuit = Board::query()->where('title', 'Relay step')->firstOrFail();
        $read = $this->mcpAnswer($user, UpdateThing::class, ['ref_id' => $thing->ref_id, 'from_circuit' => $circuit->ref_id]);
        $this->assertSame(['relay'], array_column($read['parts'], 'name'));
        $this->assertSame([], $read['left_out']);
    }
}
