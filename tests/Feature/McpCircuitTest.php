<?php

namespace Tests\Feature;

use App\Mcp\Scopes;
use App\Mcp\Servers\UserServer;
use App\Mcp\Tools\Boards\CircuitAsDiagram;
use App\Mcp\Tools\Boards\CreateCircuit;
use App\Mcp\Tools\Boards\GetCircuitBench;
use App\Mcp\Tools\Boards\UpdateBoard;
use App\Models\Board\Board;
use App\Models\Project;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Process;
use Illuminate\Testing\Fluent\AssertableJson;
use Tests\TestCase;

/**
 * Circuits through MCP (#106): built from circuit text, run on the bench and
 * read back as text by the browser's own code, run by Node (collab/
 * breadboard.mjs), so a circuit comes out as it does in the app.
 */
class McpCircuitTest extends TestCase
{
    use RefreshDatabase;

    private const BLINK = "U1: arduino uno\nR1: 220\nD1: led red\nU1.D9 -- R1 -- D1.a\nD1.k -- U1.GND";

    private function blink(User $user): Board
    {
        UserServer::actingAs($user)->tool(CreateCircuit::class, ['title' => 'Blink', 'circuit' => self::BLINK])->assertOk();

        return $user->circuits()->sole();
    }

    /** The structured answer of a tool call. */
    private function answer(User $user, string $tool, array $arguments): array
    {
        $answer = null;

        UserServer::actingAs($user)->tool($tool, $arguments)->assertOk()
            ->assertStructuredContent(function (AssertableJson $json) use (&$answer) {
                $answer = $json->toArray();
                $json->etc();
            });

        return $answer;
    }

    public function test_a_circuit_written_as_text_is_built_on_a_breadboard_run_and_read_back()
    {
        $user = User::factory()->create();

        $made = $this->answer($user, CreateCircuit::class, ['title' => 'Blink', 'circuit' => self::BLINK]);
        $board = $user->circuits()->sole();

        $this->assertSame([Board::CIRCUIT, 'circuit', route('circuits.show', $board)], [$board->kind, $made['kind'], $made['url']]);
        // Each part as it looks on a breadboard, on a bench, wired by jumpers
        $this->assertSame(['bench', 'bb_half', 'bb_uno', 'bb_resistor', 'bb_led'], array_map(fn (array $part) => $part['symbol'] ?? 'bench', $made['parts']));
        $this->assertSame(3, $made['wires']);
        $this->assertArrayNotHasKey('left', $made);

        // D9 high: the LED glows, nothing is harmed
        $high = $this->answer($user, GetCircuitBench::class, ['ref_id' => $board->ref_id, 'pins' => ['U1.D9' => 'high']]);
        $led = collect($high['parts'])->firstWhere('name', 'D1');
        $this->assertGreaterThan(0.5, $led['glow']);
        $this->assertSame([], $high['warnings']);
        $this->assertSame(['U1', 'D9', 5], [$high['pins'][0]['part'], $high['pins'][0]['pin'], $high['pins'][0]['volts']]);

        // Half the time on (PWM): about half as bright. Left out, an input: dark
        $half = $this->answer($user, GetCircuitBench::class, ['ref_id' => $board->ref_id, 'pins' => ['U1.D9' => 2.5]]);
        $this->assertEqualsWithDelta($led['glow'] / 2, collect($half['parts'])->firstWhere('name', 'D1')['glow'], 0.05);
        $off = $this->answer($user, GetCircuitBench::class, ['ref_id' => $board->ref_id]);
        $this->assertEquals(0, collect($off['parts'])->firstWhere('name', 'D1')['glow']);

        // Read back: the same circuit, as a diagram's symbols
        $read = $this->answer($user, CircuitAsDiagram::class, ['ref_id' => $board->ref_id]);
        $this->assertStringContainsString('R1: resistor 220 Ω', $read['circuit']);
        $this->assertStringContainsString('R1.1 -- U1.D9', $read['circuit']);
    }

    public function test_an_esp32_is_built_and_run_at_its_own_3_3_volts()
    {
        $user = User::factory()->create();
        $made = $this->answer($user, CreateCircuit::class, ['circuit' => "U1: esp32\nR1: 220\nD1: led red\nU1.GPIO4 -- R1 -- D1.a\nD1.k -- U1.GND"]);
        $board = $user->circuits()->sole();

        $this->assertContains('bb_esp32', array_column($made['parts'], 'symbol'));

        // "high" is its 3.3 V, and a pin answers to its number too
        $high = $this->answer($user, GetCircuitBench::class, ['ref_id' => $board->ref_id, 'pins' => ['U1.4' => 'high']]);
        $this->assertSame(['GPIO4', 3.3], [$high['pins'][0]['pin'], $high['pins'][0]['volts']]);
        $this->assertEqualsWithDelta(1.5 / 240, collect($high['parts'])->firstWhere('name', 'D1')['current'], 0.0005);
        $this->assertSame([], $high['warnings']);

        $read = $this->answer($user, CircuitAsDiagram::class, ['ref_id' => $board->ref_id]);
        $this->assertStringContainsString('U1.GPIO4', $read['circuit']);
    }

    public function test_a_rectifier_runs_on_ac_and_is_read_as_a_meter_reads_it()
    {
        $user = User::factory()->create();
        $made = $this->answer($user, CreateCircuit::class, ['circuit' => "V1: ac 9V\nD1: rectifier 1N4001\nC1: electrolytic 1000u\nR1: 1k\nV1.l -- D1.a\nD1.k -- C1.+\nD1.k -- R1.1\nC1.- -- V1.n\nR1.2 -- V1.n"]);
        $board = $user->circuits()->sole();

        // A drawn AC source is built as the adapter, at its safe low voltage
        $this->assertContains('bb_ac', array_column($made['parts'], 'symbol'));

        $bench = $this->answer($user, GetCircuitBench::class, ['ref_id' => $board->ref_id]);
        $store = collect($bench['parts'])->firstWhere('name', 'C1');

        // Smoothed to near its peak, its ripple as I ÷ (f × C)
        $this->assertGreaterThan(11, $store['ac']['mean']);
        $this->assertEqualsWithDelta($store['ac']['mean'] / 1000 / (50 * 0.001), $store['ac']['ripple'], 0.03);
        $this->assertEqualsWithDelta(9, collect($bench['parts'])->firstWhere('name', 'V1')['ac']['rms'], 0.1);
        $this->assertSame([], $bench['warnings']);

        // A tenth of a second in, still charging
        $early = $this->answer($user, GetCircuitBench::class, ['ref_id' => $board->ref_id, 'after' => 0.02]);
        $this->assertLessThan($store['ac']['mean'], collect($early['parts'])->firstWhere('name', 'C1')['ac']['mean'] + 0.5);
    }

    public function test_an_led_without_its_resistor_is_in_trouble()
    {
        $user = User::factory()->create();
        UserServer::actingAs($user)->tool(CreateCircuit::class, ['circuit' => "U1: arduino uno\nD1: led red\nU1.D9 -- D1.a\nD1.k -- U1.GND"])->assertOk();

        $bench = $this->answer($user, GetCircuitBench::class, ['ref_id' => $user->circuits()->sole()->ref_id, 'pins' => ['U1.D9' => 'high']]);

        $this->assertNotEmpty($bench['warnings']);
        $this->assertNotEmpty(collect($bench['parts'])->firstWhere('name', 'D1')['trouble'] ?? []);
    }

    public function test_the_bench_says_how_to_fix_it_and_the_change_it_says_fixes_it()
    {
        $user = User::factory()->create();
        UserServer::actingAs($user)->tool(CreateCircuit::class, ['circuit' => str_replace('R1: 220', 'R1: 22', self::BLINK)])->assertOk();
        $board = $user->circuits()->sole();

        // (5 - 1.8) / 15 mA is 213 Ω: the next made is 220
        $bench = $this->answer($user, GetCircuitBench::class, ['ref_id' => $board->ref_id, 'pins' => ['U1.D9' => 'high']]);
        $fix = collect($bench['fixes'])->firstWhere('change');
        $this->assertSame('Make R1 220 Ω', $fix['change']['label']);
        $this->assertContains($fix['problem'], $bench['warnings']);

        // Sent as it is to update-board: nothing left to say
        UserServer::actingAs($user)->tool(UpdateBoard::class, [
            'ref_id' => $board->ref_id,
            'update_items' => array_map(fn (array $edit) => ['id' => $edit['item'], ...$edit['patch']], $fix['change']['edits']),
        ])->assertOk();
        $after = $this->answer($user, GetCircuitBench::class, ['ref_id' => $board->ref_id, 'pins' => ['U1.D9' => 'high']]);
        $this->assertSame([], $after['warnings']);
        $this->assertSame([], $after['fixes']);
    }

    public function test_what_breaks_is_said_kept_on_the_part_and_replaced()
    {
        $user = User::factory()->create();
        UserServer::actingAs($user)->tool(CreateCircuit::class, ['circuit' => "U1: arduino uno\nD1: led red\nU1.D9 -- D1.a\nD1.k -- U1.GND"])->assertOk();
        $board = $user->circuits()->sole();
        $d1 = collect($board->content['items'])->first(fn (array $item) => str_starts_with($item['text'] ?? '', "D1\n"));

        // Straight on a pin: the LED and the pin, past what they survive
        $bench = $this->answer($user, GetCircuitBench::class, ['ref_id' => $board->ref_id, 'pins' => ['U1.D9' => 'high']]);
        $this->assertEqualsCanonicalizing([['part' => 'D1'], ['part' => 'U1', 'pin' => 'D9']], $bench['breaks']);

        // Kept broken, as the page keeps it: dark, said so, read back
        UserServer::actingAs($user)->tool(UpdateBoard::class, ['ref_id' => $board->ref_id, 'update_items' => [['id' => $d1['id'], 'broken' => ['part']]]])->assertOk();
        $this->assertSame(['part'], collect($board->fresh()->content['items'])->firstWhere('id', $d1['id'])['broken']);
        $burnt = $this->answer($user, GetCircuitBench::class, ['ref_id' => $board->ref_id]);
        $this->assertStringStartsWith('D1 has burnt out', $burnt['warnings'][0]);
        $this->assertEquals(0, collect($burnt['parts'])->firstWhere('name', 'D1')['current']);
        $replace = collect($burnt['fixes'])->first(fn (array $fix) => ($fix['change']['label'] ?? '') === 'Replace D1');

        // Its Replace, sent as it is: a new one in its place
        UserServer::actingAs($user)->tool(UpdateBoard::class, [
            'ref_id' => $board->ref_id,
            'update_items' => array_map(fn (array $edit) => ['id' => $edit['item'], ...$edit['patch']], $replace['change']['edits']),
        ])->assertOk();
        $this->assertArrayNotHasKey('broken', collect($board->fresh()->content['items'])->firstWhere('id', $d1['id']));
    }

    public function test_a_start_makes_the_app_s_own_and_a_project_s_viewer_cannot_make_one()
    {
        $user = User::factory()->create();

        $made = $this->answer($user, CreateCircuit::class, ['start' => 'breadboard']);
        $this->assertSame('Untitled circuit', $made['title']);
        $this->assertSame(['bench', 'bb'], array_column($made['parts'], 'id'));

        UserServer::actingAs($user)->tool(CreateCircuit::class, ['start' => 'uno', 'circuit' => self::BLINK])->assertHasErrors();

        $project = Project::factory()->create();
        $project->members()->attach($user, ['role' => Project::VIEWER]);
        UserServer::actingAs($user)->tool(CreateCircuit::class, ['project' => $project->ref_id])->assertHasErrors();
        $this->assertSame(0, $project->circuits()->count());
    }

    public function test_what_cannot_be_read_or_run_is_said_and_nothing_is_kept()
    {
        $user = User::factory()->create();

        Process::fake(['*' => Process::result(json_encode(['ok' => false, 'error' => 'Line 2: Q7 is not a part.']))]);
        UserServer::actingAs($user)->tool(CreateCircuit::class, ['circuit' => "R1: 10k\nR1 -- Q7.b"])
            ->assertHasErrors(['The circuit cannot be built on a breadboard. Line 2: Q7 is not a part.']);
        $this->assertSame(0, $user->circuits()->count());

        // Node not there, or failing: said plainly, the rest is reported
        Process::fake(['*' => Process::result('', 'node: not found', 127)]);
        UserServer::actingAs($user)->tool(CreateCircuit::class, ['circuit' => self::BLINK])
            ->assertHasErrors(['Circuits cannot be worked out here just now.']);

        $board = Board::factory()->for($user)->create();
        UserServer::actingAs($user)->tool(GetCircuitBench::class, ['ref_id' => $board->ref_id, 'pins' => ['U1.D9' => 'bright']])
            ->assertHasErrors(['A pin is "high", "low", "input", "pullup", or volts from 0 to 5.']);
        UserServer::actingAs($user)->tool(GetCircuitBench::class, ['ref_id' => 'nothere123'])->assertHasErrors();
    }

    public function test_a_board_with_no_breadboard_on_it_has_nothing_to_run_or_read()
    {
        $user = User::factory()->create();
        UserServer::actingAs($user)->tool(CreateCircuit::class, ['start' => 'empty'])->assertOk();
        $board = $user->circuits()->sole();

        UserServer::actingAs($user)->tool(GetCircuitBench::class, ['ref_id' => $board->ref_id])
            ->assertHasErrors(['The circuit cannot be run. There is nothing on it to run: no breadboard parts.']);
        UserServer::actingAs($user)->tool(CircuitAsDiagram::class, ['ref_id' => $board->ref_id])
            ->assertHasErrors(['There is no circuit on it to read: no breadboard parts.']);
    }

    public function test_they_are_board_tools_and_reading_ones_read_only()
    {
        $this->assertSame(['part' => 'boards', 'changes' => true], Scopes::of(CreateCircuit::class));
        $this->assertSame(['part' => 'boards', 'changes' => false], Scopes::of(GetCircuitBench::class));
        $this->assertSame(['part' => 'boards', 'changes' => false], Scopes::of(CircuitAsDiagram::class));
    }
}
