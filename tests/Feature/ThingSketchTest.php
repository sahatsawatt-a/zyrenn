<?php

namespace Tests\Feature;

use App\Mcp\Servers\UserServer;
use App\Mcp\Tools\Things\CompileThing;
use App\Mcp\Tools\Things\GetThingSketch;
use App\Mcp\Tools\Things\UpdateThingSketch;
use App\Models\Thing\Thing;
use App\Models\User;
use App\Support\Things\Network;
use App\Support\Things\ThingSetup;
use App\Support\Things\ThingSketch;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\Client\Request;
use Illuminate\Support\Facades\Http;
use Tests\TestCase;

/**
 * A thing's program (#169): made from its parts -- each read, each output
 * moved for its time then back to rest, the link the app talks over --
 * with an expert's own code kept in its places when it is made again, or a
 * sketch of their own; never shown with its secret; compiled on the server
 * for its board; from the page and over MCP alike.
 */
class ThingSketchTest extends TestCase
{
    use RefreshDatabase;

    /** The owner's ESP32 bench, as wired on 2026-11-07. */
    private const BENCH = [
        ['name' => 'knob', 'kind' => 'analog', 'pins' => ['signal' => '35'], 'settings' => ['smoothing' => 4]],
        ['name' => 'soil', 'kind' => 'soil', 'pins' => ['signal' => 'GPIO34']],
        ['name' => 'dht', 'kind' => 'dht22', 'pins' => ['data' => 4], 'settings' => ['module' => true]],
        ['name' => 'distance', 'kind' => 'hcsr04', 'pins' => ['trig' => 5, 'echo' => 18], 'settings' => ['echo_divided' => true]],
        ['name' => 'a', 'kind' => 'servo', 'pins' => ['signal' => 13]],
        ['name' => 'b', 'kind' => 'servo', 'pins' => ['signal' => 14], 'settings' => ['turn' => '360']],
        ['name' => 'relay', 'kind' => 'relay', 'pins' => ['signal' => 26], 'settings' => ['most_on' => 2]],
    ];

    protected function setUp(): void
    {
        parent::setUp();

        config([
            'things.mqtt_name' => 'bench-pc.local',
            'things.mqtt_host' => '192.168.1.20',
            'things.mqtt_port' => 1883,
            'services.arduino.url' => 'http://arduino:3000',
        ]);
    }

    /** @param  array<int, array<string, mixed>>  $parts */
    private function thing(User $user, array $parts = self::BENCH, string $board = 'esp32'): Thing
    {
        $thing = (new Thing(['name' => 'Bench']))->ownedBy($user, $user);
        $thing->save();
        ThingSetup::save($thing, $parts, ['board' => $board, 'most_on_cap' => 10]);

        return $thing->refresh();
    }

    public function test_an_esp32s_program_is_made_from_its_parts(): void
    {
        $user = User::factory()->create();
        $thing = $this->thing($user);

        $shown = $this->actingAs($user)->getJson(route('things.sketch', $thing))->assertOk()->json();
        $sketch = $shown['sketch'];

        $this->assertTrue($shown['made']);
        $this->assertSame('esp32', $shown['board']);
        $this->assertSame('bench-pc.local, else 192.168.1.20, port 1883', $shown['network']);
        $this->assertSame(['includes', 'globals', 'setup', 'loop', 'told'], $shown['places']);

        // Its link: logs in as its ref, finds the server by name, else its address; never its secret shown
        $this->assertStringContainsString("THING_REF = \"{$thing->ref_id}\"", $sketch);
        $this->assertStringContainsString('THING_SECRET = "<its secret>"', $sketch);
        $this->assertStringNotContainsString($thing->secret, $sketch);
        $this->assertStringContainsString('THING_MDNS = "bench-pc"', $sketch);
        $this->assertStringContainsString('THING_HOST = "192.168.1.20"', $sketch);
        $this->assertStringContainsString('#include <ESP32Servo.h>', $sketch);
        $this->assertStringContainsString('#include <DHT.h>', $sketch);

        // Each part read and said by its name; each output's longest on, and back to rest
        $this->assertStringContainsString('s["knob"]', $sketch);
        $this->assertStringContainsString('for (int i = 0; i < 4; i++) sum += analogRead(PIN_knob);', $sketch);
        $this->assertStringContainsString('s["dht_temp"]', $sketch);
        $this->assertStringContainsString('r_distance = echoCm(TRIG_distance, ECHO_distance, 400);', $sketch);
        $this->assertStringContainsString('const unsigned long MOST_relay = 2000;', $sketch);
        $this->assertStringContainsString('const unsigned long MOST_a = 3000;', $sketch);
        $this->assertStringContainsString('digitalWrite(PIN_relay, v_relay ? LOW : HIGH);', $sketch, 'a relay module is active-low');
        $this->assertStringContainsString('s_b.write(90 + (int)(v_b * 90));', $sketch, 'a 360° servo is a speed');
        $this->assertStringContainsString('s_a.attach(PIN_a, 500, 2400);', $sketch);
        $this->assertStringContainsString('void rest_relay()', $sketch);
        $this->assertStringContainsString('if (strcmp(part, "relay") == 0)', $sketch, 'and tested one at a time');

        // On the board, its secret filled in
        $this->assertStringContainsString("THING_SECRET = \"{$thing->secret}\"", $this->actingAs($user)->getJson(route('things.secret', $thing))->json('sketch'));
    }

    public function test_an_unos_program_talks_over_usb(): void
    {
        $user = User::factory()->create();
        $sketch = ThingSketch::for($this->thing($user, [
            ['name' => 'arm', 'kind' => 'servo', 'pins' => ['signal' => 9]],
            ['name' => 'knob', 'kind' => 'analog', 'pins' => ['signal' => 'A0']],
        ], 'uno'), Network::here());

        $this->assertStringContainsString('#include <Servo.h>', $sketch);
        $this->assertStringNotContainsString('WiFi', $sketch);
        $this->assertStringContainsString('serializeJson(said, Serial);', $sketch);
        $this->assertStringContainsString('analogRead(PIN_knob)', $sketch);
        $this->assertStringContainsString('const int PIN_arm = 9;', $sketch);
    }

    public function test_an_experts_own_code_is_kept_in_its_places_when_it_is_made_again(): void
    {
        $user = User::factory()->create();
        $thing = $this->thing($user);
        $sketch = $this->actingAs($user)->getJson(route('things.sketch', $thing))->json('sketch');

        // Edited between its marks, in the sketch as shown
        $edited = str_replace("// ---- your own: loop ----\n", "// ---- your own: loop ----\n  if (r_knob > 3000) put_relay(1);\n", $sketch);
        $kept = $this->actingAs($user)->putJson(route('things.sketch.update', $thing), ['sketch' => $edited])->assertOk()->json();

        $this->assertSame(['loop' => "  if (r_knob > 3000) put_relay(1);\n"], $kept['own']);
        $this->assertSame($edited, $kept['sketch']);

        // A part added: made again, its own code where it was
        ThingSetup::save($thing->refresh(), [...self::BENCH, ['name' => 'lamp', 'kind' => 'led', 'pins' => ['signal' => 2]]]);
        $again = $this->actingAs($user)->getJson(route('things.sketch', $thing))->json('sketch');
        $this->assertStringContainsString('void put_lamp(float value)', $again);
        $this->assertStringContainsString("// ---- your own: loop ----\n  if (r_knob > 3000) put_relay(1);\n// ---- end of your own: loop ----", $again);

        // Changed outside its places: refused, by line
        $outside = str_replace('const unsigned long MOST_relay = 2000;', 'const unsigned long MOST_relay = 60000;', $again);
        $line = substr_count(substr($again, 0, (int) strpos($again, 'const unsigned long MOST_relay')), "\n") + 1;
        $this->actingAs($user)->putJson(route('things.sketch.update', $thing), ['sketch' => $outside])
            ->assertStatus(422)
            ->assertJsonPath('message', fn (string $said) => str_starts_with($said, "Line {$line} was changed outside your own places"));

        // ...unless kept as a sketch of their own: its secret asked for where it was hidden
        $mine = $this->actingAs($user)->putJson(route('things.sketch.update', $thing), ['sketch' => $outside, 'as_own' => true])->assertOk()->json();
        $this->assertFalse($mine['made']);
        $this->assertSame($outside, $mine['sketch']);
        $this->assertStringContainsString('THING_SECRET = "{{THING_SECRET}}"', ThingSketch::mineOf($thing->refresh())['whole']);
        $this->assertStringContainsString("THING_SECRET = \"{$thing->secret}\"", ThingSketch::for($thing, Network::here(), secret: true));

        // Its own, kept as it is through a change of parts; then back to the made one
        ThingSetup::save($thing->refresh(), self::BENCH);
        $this->assertStringContainsString('MOST_relay = 60000', $this->actingAs($user)->getJson(route('things.sketch', $thing))->json('sketch'));
        $back = $this->actingAs($user)->putJson(route('things.sketch.update', $thing), ['whole' => null])->assertOk()->json();
        $this->assertTrue($back['made']);
        $this->assertSame(['loop' => "  if (r_knob > 3000) put_relay(1);\n"], $back['own'], 'its own code in the made one stays');
    }

    public function test_what_an_expert_keeps_is_held_to_its_limits(): void
    {
        $user = User::factory()->create();
        $thing = $this->thing($user);

        $this->actingAs($user)->putJson(route('things.sketch.update', $thing), ['own' => ['setup' => "// ---- sneaky\n"]])
            ->assertStatus(422)->assertJsonPath('message', fn (string $said) => str_contains($said, 'can\'t hold a "// ---- " mark'));
        $this->actingAs($user)->putJson(route('things.sketch.update', $thing), ['own' => ['loop' => str_repeat('x', 33_000)]])
            ->assertStatus(422)->assertJsonPath('message', 'your own code is 32 KB at the most, all of it.');

        // Only those who may tell it what to do change or compile it
        $other = User::factory()->create();
        $this->actingAs($other)->getJson(route('things.sketch', $thing))->assertForbidden();
        $this->actingAs($other)->putJson(route('things.sketch.update', $thing), ['own' => []])->assertForbidden();
        $this->actingAs($other)->postJson(route('things.compile', $thing))->assertForbidden();
    }

    public function test_it_is_compiled_on_the_server_for_its_board(): void
    {
        $user = User::factory()->create();
        $thing = $this->thing($user);
        Http::fake(['arduino:3000/compile' => Http::sequence()
            ->push(['flash' => 1004095, 'ram' => 51324, 'warnings' => [['line' => 40, 'message' => "unused variable 'x' [-Wunused-variable]"]], 'ms' => 24000])
            ->push(['errors' => [['line' => 12, 'message' => "'put_lamp' was not declared in this scope"]], 'warnings' => [], 'ms' => 9000]),
        ]);

        $this->actingAs($user)->postJson(route('things.compile', $thing))
            ->assertOk()
            ->assertExactJson(['board' => 'esp32', 'ok' => true, 'flash' => 1004095, 'ram' => 51324,
                // Its warnings by line too
                'warnings' => [['line' => 40, 'message' => "unused variable 'x' [-Wunused-variable]"]]]);
        Http::assertSent(fn (Request $request) => $request['board'] === 'esp32' && $request['files'] === false && $request['warnings'] === true
            && ! isset($request['libraries']) && str_contains($request['sketch'], 'void put_relay(float value)'));

        // One to try before keeping it
        $this->actingAs($user)->postJson(route('things.compile', $thing), ['sketch' => "void setup() { put_lamp(1); }\nvoid loop() {}\n"])
            ->assertOk()
            ->assertExactJson(['board' => 'esp32', 'ok' => false, 'errors' => [['line' => 12, 'message' => "'put_lamp' was not declared in this scope"]], 'warnings' => []]);

        // No compiler on this machine: said
        config(['services.arduino.url' => null]);
        $this->actingAs($user)->postJson(route('things.compile', $thing))
            ->assertStatus(503)->assertJsonPath('message', 'Compiling Arduino sketches is not set up on this machine');
    }

    public function test_over_mcp_too(): void
    {
        $user = User::factory()->create();
        $thing = $this->thing($user);
        Http::fake(['arduino:3000/compile' => Http::response(['flash' => 1004095, 'ram' => 51324])]);

        $shown = $this->mcpAnswer($user, GetThingSketch::class, ['ref_id' => $thing->ref_id]);
        $this->assertTrue($shown['made']);
        $this->assertStringContainsString('THING_SECRET = "<its secret>"', $shown['sketch']);

        $kept = $this->mcpAnswer($user, UpdateThingSketch::class, ['ref_id' => $thing->ref_id, 'own' => ['setup' => "  Serial.println(\"mine\");\n"]]);
        $this->assertSame(['setup' => "  Serial.println(\"mine\");\n"], $kept['own']);

        // Places left out stay as they are
        $kept = $this->mcpAnswer($user, UpdateThingSketch::class, ['ref_id' => $thing->ref_id, 'own' => ['loop' => "  delay(1);\n"]]);
        $this->assertSame(['setup', 'loop'], array_keys($kept['own']));
        $this->assertStringContainsString("// ---- your own: setup ----\n  Serial.println(\"mine\");\n", $kept['sketch']);

        $this->assertSame(['ref_id' => $thing->ref_id, 'board' => 'esp32', 'ok' => true, 'flash' => 1004095, 'ram' => 51324, 'warnings' => []], $this->mcpAnswer($user, CompileThing::class, ['ref_id' => $thing->ref_id]));

        UserServer::actingAs($user)->tool(UpdateThingSketch::class, ['ref_id' => $thing->ref_id, 'sketch' => 'void setup() {}'])
            ->assertHasErrors(['Line 1 was changed outside your own places']);
    }

    public function test_it_uses_libraries_from_the_arduino_library_list(): void
    {
        $user = User::factory()->create();
        $thing = $this->thing($user);
        Http::fake([
            'arduino:3000/libraries*' => Http::response(['libraries' => [['name' => 'Adafruit SSD1306', 'version' => '2.5.17', 'sentence' => 'SSD1306 oled driver']]]),
            'arduino:3000/compile' => Http::response(['flash' => 1100000, 'ram' => 52000, 'warnings' => []]),
        ]);

        // Found by words
        $this->actingAs($user)->getJson(route('arduino.libraries', ['q' => 'ssd1306']))
            ->assertOk()
            ->assertExactJson(['libraries' => [['name' => 'Adafruit SSD1306', 'version' => '2.5.17', 'sentence' => 'SSD1306 oled driver']]]);

        // Kept on it, its own code left as it was
        $this->actingAs($user)->putJson(route('things.sketch.update', $thing), ['own' => ['includes' => "#include <Adafruit_SSD1306.h>\n"]])->assertOk();
        $kept = $this->actingAs($user)->putJson(route('things.sketch.update', $thing), ['libraries' => ['Adafruit SSD1306', 'Adafruit GFX Library@1.12.1']])->assertOk()->json();
        $this->assertSame(['Adafruit SSD1306', 'Adafruit GFX Library@1.12.1'], $kept['libraries']);
        $this->assertSame(['includes' => "#include <Adafruit_SSD1306.h>\n"], $kept['own']);

        // Asked for when it compiles
        $this->actingAs($user)->postJson(route('things.compile', $thing))->assertOk()->assertJsonPath('ok', true);
        Http::assertSent(fn (Request $request) => str_ends_with($request->url(), '/compile') && $request['libraries'] === ['Adafruit SSD1306', 'Adafruit GFX Library@1.12.1']);

        // A name the list couldn't have, refused
        $this->actingAs($user)->putJson(route('things.sketch.update', $thing), ['libraries' => ['rm -rf /; x']])
            ->assertStatus(422)->assertJsonPath('message', fn (string $said) => str_contains($said, "isn't a library's name"));

        // Over MCP: looked for, and kept
        $this->assertSame('Adafruit SSD1306', $this->mcpAnswer($user, GetThingSketch::class, ['ref_id' => $thing->ref_id, 'find_library' => 'ssd1306'])['found_libraries'][0]['name']);
        $this->assertSame([], $this->mcpAnswer($user, UpdateThingSketch::class, ['ref_id' => $thing->ref_id, 'libraries' => []])['libraries']);
    }

    public function test_what_goes_onto_its_board_is_compiled_with_its_secret_in(): void
    {
        $user = User::factory()->create();
        $thing = $this->thing($user);
        $files = [['offset' => 4096, 'name' => 'sketch.ino.bootloader.bin', 'data' => base64_encode('boot')], ['offset' => 65536, 'name' => 'sketch.ino.bin', 'data' => base64_encode('program')]];
        Http::fake(['arduino:3000/compile' => fn (Request $request) => ($request['board'] ?? 'uno') === 'esp32'
            ? Http::response(['flash' => 1004095, 'ram' => 51324, 'files' => $files])
            : Http::response(['hex' => ":00000001FF\n", 'flash' => 3000, 'ram' => 200])]);

        // An ESP32's files at their offsets, for the browser to write (#170)
        $this->actingAs($user)->postJson(route('things.firmware', $thing))
            ->assertOk()
            ->assertExactJson(['board' => 'esp32', 'ok' => true, 'files' => $files]);
        Http::assertSent(fn (Request $request) => $request['files'] === true
            && str_contains($request['sketch'], "THING_SECRET = \"{$thing->secret}\""));

        // Only for those who may tell it what to do: its secret is in it
        $this->actingAs(User::factory()->create())->postJson(route('things.firmware', $thing))->assertForbidden();

        // An Uno's program as Intel HEX
        $uno = $this->thing($user, [['name' => 'arm', 'kind' => 'servo', 'pins' => ['signal' => 9]]], 'uno');
        $this->actingAs($user)->postJson(route('things.firmware', $uno))
            ->assertOk()
            ->assertExactJson(['board' => 'uno', 'ok' => true, 'hex' => ":00000001FF\n"]);
    }
}
