<?php

namespace Tests\Feature;

use App\Mcp\Servers\UserServer;
use App\Mcp\Tools\Things\GetThingHistory;
use App\Mcp\Tools\Things\ListThingAlerts;
use App\Mcp\Tools\Things\SaveThingAlert;
use App\Models\Chat\ChatRoom;
use App\Models\Connection;
use App\Models\Thing\Thing;
use App\Models\User;
use App\Models\Workflow\Workflow;
use App\Support\Things\ThingAlerts;
use App\Support\Things\ThingHistory;
use App\Support\Things\ThingSetup;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\Client\Request;
use Illuminate\Http\JsonResponse;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\Http;
use Illuminate\Testing\TestResponse;
use Tests\TestCase;

/**
 * A thing's readings kept for days and its simple alerts (#173): one point
 * a minute for each reading -- average, low, high, as calibrated -- read
 * back over an hour, day or week, given as CSV, let go after its days;
 * alerts told once as their rule has held its minutes, then quiet, back to
 * normal when asked, in Zyrenn Chat or through a connection; one made into
 * a workflow; over MCP too.
 */
class ThingHistoryAlertsTest extends TestCase
{
    use RefreshDatabase;

    private const KEY = 'test-broker-key';

    /** The owner's soil sensor, dry 2900 = 0 % and in water 1100 = 100 %. */
    private const PARTS = [
        ['name' => 'soil', 'kind' => 'soil', 'pins' => ['signal' => 'GPIO34'], 'settings' => ['calibration' => [['raw' => 2900, 'value' => 0], ['raw' => 1100, 'value' => 100]]]],
        ['name' => 'knob', 'kind' => 'analog', 'pins' => ['signal' => '35']],
    ];

    protected function setUp(): void
    {
        parent::setUp();

        ThingHistory::forget();
        config(['things.broker_url' => 'http://mqtt:8083', 'things.broker_key' => self::KEY]);
        Http::fake(['mqtt:8083/*' => Http::response(['ok' => true]), 'api.telegram.org/*' => Http::response(['ok' => true])]);
        $this->travelTo(Carbon::parse('2026-11-08 09:00:00'));
    }

    private function thing(User $user): Thing
    {
        $thing = (new Thing(['name' => 'Bench']))->ownedBy($user, $user);
        $thing->save();
        ThingSetup::save($thing, self::PARTS);

        return $thing->refresh();
    }

    /**
     * @param  array<string, mixed>  $message
     * @return TestResponse<JsonResponse>
     */
    private function says(Thing $thing, array $message): TestResponse
    {
        return $this->withHeader('X-Things-Key', self::KEY)->postJson('/internal/things/heard', ['ref' => $thing->ref_id, 'message' => $message])->assertOk();
    }

    /** @return list<string> what the "Thing alerts" chat of this person was told */
    private function chat(User $user): array
    {
        $room = ChatRoom::query()->where('user_id', $user->id)->where('external_key', ThingAlerts::ROOM_KEY)->first();

        return $room === null ? [] : $room->messages()->orderBy('id')->pluck('content')->map(fn (mixed $words) => (string) $words)->all();
    }

    public function test_its_readings_are_kept_a_point_a_minute_as_calibrated(): void
    {
        $user = User::factory()->create();
        $thing = $this->thing($user);

        // Three in one minute, one in the next
        foreach ([2900, 2000, 1100] as $raw) {
            $this->says($thing, ['sensors' => ['soil' => $raw, 'knob' => 10]]);
        }
        $this->travel(1)->minutes();
        $this->says($thing, ['sensors' => ['soil' => 2000]]);
        $this->says($thing, ['event' => 'tested', 'part' => 'soil']);

        $hour = $this->actingAs($user)->getJson(route('things.history', [$thing, 'span' => 'hour']))->assertOk()->json();
        $this->assertSame(60, $hour['step']);
        $this->assertSame(['sensors.knob', 'sensors.soil'], array_column($hour['readings'], 'path'));
        $soil = collect($hour['readings'])->firstWhere('path', 'sensors.soil');
        $this->assertSame('%', $soil['unit']);
        $this->assertSame([[50, 0, 100], [50, 50, 50]], array_map(fn (array $point) => [$point['avg'], $point['low'], $point['high']], $soil['points']), '0, 50 and 100 % in the first minute; 50 in the next');

        // A day, in quarter hours: the four readings in one, weighed by how many each minute had
        $day = $this->actingAs($user)->getJson(route('things.history', [$thing, 'span' => 'day']))->assertOk()->json();
        $this->assertSame([[50, 0, 100]], array_map(fn (array $point) => [$point['avg'], $point['low'], $point['high']], collect($day['readings'])->firstWhere('path', 'sensors.soil')['points']));

        // As CSV
        $csv = $this->actingAs($user)->get(route('things.history.csv', $thing))->assertOk()->streamedContent();
        $this->assertStringStartsWith("minute,reading,average,low,high,readings\n", $csv);
        $this->assertStringContainsString(',sensors.soil,50,0,100,3', $csv);

        // Over MCP
        $this->assertSame(['sensors.knob', 'sensors.soil'], $this->mcpAnswer($user, GetThingHistory::class, ['ref_id' => $thing->ref_id])['readings']);
        $this->assertCount(2, $this->mcpAnswer($user, GetThingHistory::class, ['ref_id' => $thing->ref_id, 'reading' => 'sensors.soil', 'span' => 'hour'])['points']);
    }

    public function test_old_points_go_after_its_days(): void
    {
        $user = User::factory()->create();
        $thing = $this->thing($user);
        $this->says($thing, ['sensors' => ['soil' => 2000]]);

        $this->actingAs($user)->putJson(route('things.history.days', $thing), ['days' => 2])->assertOk()->assertExactJson(['days' => 2]);
        $this->travel(1)->days();
        $this->artisan('things:prune-history')->assertSuccessful();
        $this->assertDatabaseCount('thing_readings', 1);

        $this->travel(2)->days();
        $this->artisan('things:prune-history')->assertSuccessful();
        $this->assertDatabaseCount('thing_readings', 0);
    }

    public function test_an_alert_is_told_once_its_rule_has_held_its_minutes_then_quiet_then_back_to_normal(): void
    {
        $user = User::factory()->create();
        $thing = $this->thing($user);
        $this->actingAs($user)->putJson(route('things.alerts.update', $thing), ['alerts' => [
            ['reading' => 'sensors.soil', 'below' => 30, 'for_minutes' => 10, 'back_to_normal' => true],
        ]])->assertOk();

        // 2600 raw is 16.67 %, under 30: not yet for 10 minutes
        $this->says($thing, ['sensors' => ['soil' => 2600]]);
        $this->travel(9)->minutes();
        $this->artisan('things:alerts')->assertSuccessful();
        $this->assertSame([], $this->chat($user));

        $this->travel(1)->minutes();
        $this->artisan('things:alerts')->assertSuccessful();
        $this->assertSame(['Bench: soil is 17%, below 30% for 10 min.'], $this->chat($user));

        // Told once while it lasts
        $this->says($thing, ['sensors' => ['soil' => 2650]]);
        $this->artisan('things:alerts')->assertSuccessful();
        $this->assertCount(1, $this->chat($user));

        // Watered: back to normal, said
        $this->says($thing, ['sensors' => ['soil' => 1500]]);
        $this->assertSame('Bench: soil is back to normal (78%).', $this->chat($user)[1]);

        // Dry again within its quiet hour: held, but not told
        $this->says($thing, ['sensors' => ['soil' => 2700]]);
        $this->travel(10)->minutes();
        $this->artisan('things:alerts')->assertSuccessful();
        $this->assertCount(2, $this->chat($user));
        $this->assertTrue(ThingAlerts::of($thing->refresh())[0]['state']['firing']);
    }

    public function test_offline_for_minutes_and_through_a_telegram_bot(): void
    {
        $user = User::factory()->create();
        $thing = $this->thing($user);
        $bot = Connection::factory()->telegram()->for($user)->create();
        $this->actingAs($user)->putJson(route('things.alerts.update', $thing), ['alerts' => [
            ['reading' => 'offline', 'for_minutes' => 5, 'to' => $bot->ref_id, 'chat' => '777', 'back_to_normal' => true, 'name' => 'Bench down'],
        ]])->assertOk();

        $seen = fn (bool $online) => $this->withHeader('X-Things-Key', self::KEY)->postJson('/internal/things/seen', ['ref' => $thing->ref_id, 'online' => $online])->assertOk();
        $seen(true);
        $seen(false);
        $this->travel(5)->minutes();
        $this->artisan('things:alerts')->assertSuccessful();
        $seen(true);

        $sent = Http::recorded(fn (Request $request) => str_contains($request->url(), 'api.telegram.org'))->map(fn (array $call) => [$call[0]['chat_id'], $call[0]['text']])->values()->all();
        $this->assertSame([
            ['777', 'Bench down -- Bench has been offline for 5 min.'],
            ['777', 'Bench down -- Bench is back online.'],
        ], $sent);
        $this->assertSame([], $this->chat($user));
    }

    public function test_what_an_alert_can_be_is_checked(): void
    {
        $user = User::factory()->create();
        $thing = $this->thing($user);
        $save = fn (array $alert) => $this->actingAs($user)->putJson(route('things.alerts.update', $thing), ['alerts' => [$alert]]);

        $save(['reading' => 'sensors.nope', 'below' => 1])->assertStatus(422)->assertJsonPath('message', 'Alert 1: "reading" is one of its readings (sensors.soil, sensors.knob) or "offline".');
        $save(['reading' => 'sensors.soil'])->assertStatus(422)->assertJsonPath('message', 'Alert 1: say when, "below" a number, "above" one, or both.');
        $save(['reading' => 'sensors.soil', 'below' => 30, 'to' => 'zzzz'])->assertStatus(422)
            ->assertJsonPath('message', fn (string $said) => str_starts_with($said, 'Alert 1: "to" is "chat"'));
        $this->actingAs(User::factory()->create())->putJson(route('things.alerts.update', $thing), ['alerts' => []])->assertForbidden();
    }

    public function test_an_alert_made_into_a_workflow(): void
    {
        $user = User::factory()->create();
        $thing = $this->thing($user);
        $this->actingAs($user)->putJson(route('things.alerts.update', $thing), ['alerts' => [['reading' => 'sensors.soil', 'below' => 30]]])->assertOk();
        $id = ThingAlerts::of($thing->refresh())[0]['id'];

        $made = $this->actingAs($user)->postJson(route('things.alerts.workflow', [$thing, $id]))->assertOk()->json();
        $workflow = Workflow::query()->where('ref_id', $made['workflow'])->firstOrFail();

        $this->assertSame('When Bench\'s soil', $workflow->title);
        $nodes = collect($workflow->definition['nodes'])->keyBy('key');
        $this->assertSame(['thing' => $thing->ref_id, 'has' => 'sensors.soil', 'on' => 'changed', 'gap' => 60], $nodes['heard']['config']);
        $this->assertSame('((trigger.message.sensors.soil - 2900) * 100 / -1800 + 0) < 30', $nodes['when']['config']['condition']);
        $this->assertSame('chat.send', $nodes['tell']['type']);
        $this->assertSame(ThingAlerts::roomFor($user)->ref_id, $nodes['tell']['config']['room']);
    }

    public function test_over_mcp(): void
    {
        $user = User::factory()->create();
        $thing = $this->thing($user);

        $saved = $this->mcpAnswer($user, SaveThingAlert::class, ['ref_id' => $thing->ref_id, 'alert' => ['reading' => 'sensors.knob', 'above' => 3000, 'name' => 'Turned up']]);
        $this->assertSame('Turned up', $saved['alerts'][0]['name']);
        $this->assertSame(['sensors.soil', 'sensors.knob'], array_column($saved['readable'], 'path'));

        $id = $saved['alerts'][0]['id'];
        $this->mcpAnswer($user, SaveThingAlert::class, ['ref_id' => $thing->ref_id, 'alert' => ['id' => $id, 'above' => 3500]]);
        $this->assertSame(3500, $this->mcpAnswer($user, ListThingAlerts::class, ['ref_id' => $thing->ref_id])['alerts'][0]['above']);

        $this->assertSame([], $this->mcpAnswer($user, SaveThingAlert::class, ['ref_id' => $thing->ref_id, 'remove' => $id])['alerts']);
        UserServer::actingAs($user)->tool(SaveThingAlert::class, ['ref_id' => $thing->ref_id, 'alert' => ['id' => 'nope']])->assertHasErrors(['It has no alert "nope".']);
    }
}
