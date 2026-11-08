<?php

namespace Tests\Feature;

use App\Events\ListChanged;
use App\Mcp\Servers\UserServer;
use App\Mcp\Tools\Things\ListThings;
use App\Mcp\Tools\Things\TellThing;
use App\Models\Project;
use App\Models\Thing\Thing;
use App\Models\User;
use App\Models\Workflow\Workflow;
use App\Models\Workflow\WorkflowRun;
use App\Models\Workflow\WorkflowVersion;
use App\Support\Things\Broker;
use App\Support\Workflow\Engine;
use App\Support\Workflow\Listeners;
use App\Support\Workflow\RunStatus;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\Client\Request;
use Illuminate\Support\Facades\Event;
use Illuminate\Support\Facades\Http;
use Illuminate\Testing\TestResponse;
use Inertia\Testing\AssertableInertia as Assert;
use Tests\TestCase;

/**
 * Things (#147): real boards on the app's MQTT broker. Made and seen in
 * one's own space or a project; the broker asks the app who may log in and
 * passes on what things say, which starts workflows; the app tells things
 * what to do through the broker -- faked here, as is every call out.
 */
class ThingsTest extends TestCase
{
    use RefreshDatabase;

    private const KEY = 'broker-key-for-tests';

    protected function setUp(): void
    {
        parent::setUp();
        // The page's front end may not be built yet: the test is about what it is sent
        $this->withoutVite();

        config([
            'queue.default' => 'database',
            'things.broker_url' => 'http://mqtt:8083',
            'things.broker_key' => self::KEY,
            'things.mqtt_host' => '192.168.1.20',
        ]);
        Http::preventStrayRequests();
        Http::fake(['mqtt:8083/publish' => Http::response(['ok' => true, 'on' => true])]);
    }

    private function thing(User|Project $owner, string $name = 'Arm'): Thing
    {
        $thing = (new Thing(['name' => $name]))->ownedBy($owner, $owner instanceof User ? $owner : $owner->members()->first());
        $thing->save();

        return $thing;
    }

    /** What the broker would ask, with its key. */
    private function broker(string $path, array $body): TestResponse
    {
        return $this->withHeader('X-Things-Key', self::KEY)->postJson("/internal/things/{$path}", $body);
    }

    /**
     * @return list<array<string, mixed>>
     */
    private function published(): array
    {
        return Http::recorded(fn (Request $request) => str_ends_with($request->url(), '/publish'))
            ->map(fn (array $pair) => json_decode($pair[0]->body(), true))
            ->values()->all();
    }

    // --- the pages ---

    public function test_a_thing_is_made_listed_renamed_and_deleted_and_its_secret_kept_from_the_list()
    {
        $user = User::factory()->create();

        $this->actingAs($user)->post(route('things.store'), ['name' => 'Robot arm'])->assertRedirect();
        $thing = Thing::query()->of($user)->sole();
        $this->assertSame(24, strlen($thing->secret));
        // Kept encrypted
        $this->assertNotSame($thing->secret, $thing->getRawOriginal('secret'));

        $this->actingAs($user)->get(route('things.index'))
            ->assertOk()
            ->assertDontSee($thing->secret)
            ->assertInertia(fn (Assert $page) => $page->component('things/Index')
                ->where('things.0.ref_id', $thing->ref_id)
                ->where('things.0.name', 'Robot arm')
                ->where('can.manage', true));

        // A robot's panel asks for the list as JSON, to pick one to drive
        $this->actingAs($user)->getJson(route('things.index'))
            ->assertOk()
            ->assertExactJson(['things' => [[
                'ref_id' => $thing->ref_id, 'name' => 'Robot arm', 'online' => false,
                'last_message' => null, 'last_seen_at' => null,
                // What is wired to it (#168): nothing yet, on an ESP32
                'settings' => ['board' => 'esp32', 'most_on_cap' => 10], 'parts' => [],
                'checks' => ['problems' => [], 'cautions' => []],
            ]]]);

        $shown = $this->actingAs($user)->getJson(route('things.secret', $thing))->assertOk();
        $this->assertSame($thing->secret, $shown['secret']);
        $this->assertStringContainsString("THING_SECRET = \"{$thing->secret}\"", $shown['sketch']);
        // Its program (#169), made from its parts, with its secret in it to go onto the board
        $this->assertStringContainsString('THING_HOST = "192.168.1.20"', $shown['sketch']);
        $this->assertStringContainsString("THING_REF = \"{$thing->ref_id}\"", $shown['sketch']);

        // A new secret, and the old one logs in no more
        $old = $thing->secret;
        $this->actingAs($user)->postJson(route('things.renew', $thing))->assertOk();
        $this->assertNotSame($old, $thing->fresh()->secret);
        $this->broker('auth', ['username' => $thing->ref_id, 'password' => $old])->assertJson(['ok' => false]);

        $this->actingAs($user)->patch(route('things.update', $thing), ['name' => 'Arm'])->assertRedirect();
        $this->assertSame('Arm', $thing->fresh()->name);

        $this->actingAs($user)->delete(route('things.destroy', $thing))->assertRedirect();
        $this->assertSame(0, Thing::query()->count());
    }

    public function test_a_projects_things_are_seen_by_its_members_and_told_and_shown_by_its_editors_alone()
    {
        [$owner, $viewer, $stranger] = User::factory()->count(3)->create()->all();
        $project = Project::factory()->withMember($owner)->create();
        $project->members()->attach($viewer, ['role' => Project::VIEWER]);

        $this->actingAs($owner)->post(route('projects.things.store', $project), ['name' => 'Rover'])->assertRedirect();
        $thing = Thing::query()->of($project)->sole();
        // Not one's own
        $this->assertSame(0, Thing::query()->of($owner)->count());

        $this->actingAs($viewer)->get(route('projects.things.index', $project))
            ->assertInertia(fn (Assert $page) => $page->where('things.0.name', 'Rover')->where('can.manage', false));
        $this->actingAs($viewer)->post(route('projects.things.store', $project), ['name' => 'Mine'])->assertForbidden();
        $this->actingAs($viewer)->getJson(route('things.secret', $thing))->assertForbidden();
        $this->actingAs($viewer)->delete(route('things.destroy', $thing))->assertForbidden();
        $this->actingAs($stranger)->postJson(route('things.token', $thing))->assertForbidden();
        $this->actingAs($stranger)->get(route('projects.things.index', $project))->assertForbidden();

        // Its own page (#178): seen by its members, managed by its editors, back to the project's list
        $this->actingAs($viewer)->get(route('things.show', $thing))
            ->assertInertia(fn (Assert $page) => $page->component('things/Show')
                ->where('thing.name', 'Rover')
                ->where('thing.settings.board', 'esp32')
                ->where('can.manage', false)
                ->where('urls.list', fn (string $url) => str_ends_with($url, route('projects.things.index', $project, false)))
                ->has('catalogue.kinds.servo'));
        $this->actingAs($owner)->get(route('things.show', $thing))
            ->assertInertia(fn (Assert $page) => $page->where('can.manage', true));
        $this->actingAs($stranger)->get(route('things.show', $thing))->assertForbidden();

        // A viewer hears it; only an editor may tell it what to do
        $heard = $this->actingAs($viewer)->postJson(route('things.token', $thing))->assertOk()->json();
        $this->assertSame(Broker::BROWSER, $heard['username']);
        $this->assertSame('/mqtt', $heard['path']);
        $this->broker('auth', ['username' => $heard['username'], 'password' => $heard['password']])
            ->assertExactJson(['ok' => true, 'who' => 'browser', 'ref' => $thing->ref_id, 'publish' => [], 'subscribe' => ["things/{$thing->ref_id}/out"]]);

        $told = $this->actingAs($owner)->postJson(route('things.token', $thing))->json();
        $this->broker('auth', ['username' => Broker::BROWSER, 'password' => $told['password']])
            ->assertJson(['ok' => true, 'publish' => ["things/{$thing->ref_id}/in"]]);

        // Taken off the project, the token logs in no more
        $project->members()->detach($viewer);
        $this->broker('auth', ['username' => Broker::BROWSER, 'password' => $heard['password']])->assertExactJson(['ok' => false]);
    }

    // --- the broker asking ---

    public function test_the_broker_is_answered_for_a_thing_a_token_and_nothing_else()
    {
        $user = User::factory()->create();
        $thing = $this->thing($user);

        // Without the key, nothing
        $this->postJson('/internal/things/auth', ['username' => $thing->ref_id, 'password' => $thing->secret])->assertForbidden();
        $this->withHeader('X-Things-Key', 'wrong')->postJson('/internal/things/auth', ['username' => $thing->ref_id, 'password' => $thing->secret])->assertForbidden();

        $this->broker('auth', ['username' => $thing->ref_id, 'password' => $thing->secret])
            ->assertExactJson(['ok' => true, 'who' => 'thing', 'ref' => $thing->ref_id, 'publish' => ["things/{$thing->ref_id}/out"], 'subscribe' => ["things/{$thing->ref_id}/in"]]);
        $this->broker('auth', ['username' => $thing->ref_id, 'password' => 'not-its-secret'])->assertExactJson(['ok' => false]);
        $this->broker('auth', ['username' => 'nobody', 'password' => $thing->secret])->assertExactJson(['ok' => false]);
        $this->broker('auth', ['username' => Broker::BROWSER, 'password' => 'not-a-token'])->assertExactJson(['ok' => false]);

        // A token runs out
        $token = $this->actingAs($user)->postJson(route('things.token', $thing))->json('password');
        $this->travel(config('things.token_seconds') + 1)->seconds();
        $this->broker('auth', ['username' => Broker::BROWSER, 'password' => $token])->assertExactJson(['ok' => false]);
    }

    public function test_what_a_thing_says_is_kept_and_starts_the_workflows_listening_for_it()
    {
        $user = User::factory()->create();
        $thing = $this->thing($user);
        $other = $this->thing(User::factory()->create(), 'Someone else\'s');
        $workflow = $this->listening($user, ['thing' => $thing->ref_id, 'has' => 'sensors.light', 'on' => 'changed', 'gap' => 0]);
        // Pointing at someone else's thing, it hears nothing
        $stranger = $this->listening($other->user, ['thing' => $thing->ref_id, 'gap' => 0]);

        $this->broker('seen', ['ref' => $thing->ref_id, 'online' => true])->assertOk();
        $this->assertTrue($thing->fresh()->online);

        $this->broker('heard', ['ref' => $thing->ref_id, 'message' => ['joints' => ['arm' => 90], 'sensors' => ['light' => 0.4]]])->assertOk();
        $this->work();
        $this->assertSame(['joints' => ['arm' => 90], 'sensors' => ['light' => 0.4]], $thing->fresh()->last_message);
        $this->assertNotNull($thing->fresh()->last_seen_at);

        $run = $workflow->runs()->sole();
        $this->assertSame(RunStatus::Succeeded, $run->status);
        $this->assertSame(0.4, $run->trigger_data['message']['sensors']['light']);
        $this->assertSame(['ref_id' => $thing->ref_id, 'name' => 'Arm'], $run->trigger_data['thing']);
        $this->assertSame(0, $stranger->runs()->count());

        // The same reading again, or a message without it, starts nothing
        $this->broker('heard', ['ref' => $thing->ref_id, 'message' => ['joints' => ['arm' => 45], 'sensors' => ['light' => 0.4]]])->assertOk();
        $this->broker('heard', ['ref' => $thing->ref_id, 'message' => ['event' => 'button']])->assertOk();
        $this->work();
        $this->assertSame(1, $workflow->runs()->count());
        $this->assertSame(['event' => 'button'], $thing->fresh()->last_message);

        $this->broker('heard', ['ref' => $thing->ref_id, 'message' => ['sensors' => ['light' => 0.9]]])->assertOk();
        $this->work();
        $this->assertSame(2, $workflow->runs()->count());

        // Gone off
        $this->broker('seen', ['ref' => $thing->ref_id, 'online' => false])->assertOk();
        $this->assertFalse($thing->fresh()->online);
        // Nothing is said of a thing that isn't there
        $this->broker('heard', ['ref' => 'nosuchthing', 'message' => ['a' => 1]])->assertNotFound();
    }

    public function test_a_thing_saying_things_quickly_starts_one_run_a_gap()
    {
        $user = User::factory()->create();
        $thing = $this->thing($user);
        $workflow = $this->listening($user, ['thing' => $thing->ref_id, 'on' => 'each']);

        foreach ([1, 2, 3] as $n) {
            $this->broker('heard', ['ref' => $thing->ref_id, 'message' => ['sensors' => ['n' => $n]]])->assertOk();
        }

        $this->work();
        $this->assertSame(1, $workflow->runs()->count());

        $this->travel(6)->seconds();
        $this->broker('heard', ['ref' => $thing->ref_id, 'message' => ['sensors' => ['n' => 4]]])->assertOk();
        $this->work();
        $this->assertSame(2, $workflow->runs()->count());
    }

    // --- telling a thing ---

    public function test_tell_a_thing_publishes_through_the_broker_to_the_workflows_own_thing()
    {
        $user = User::factory()->create();
        $thing = $this->thing($user);
        $theirs = $this->thing(User::factory()->create(), 'Theirs');

        $run = $this->runChain($user, [
            ['id' => 'tell', 'key' => 'tell', 'type' => 'thing.tell', 'position' => ['x' => 0, 'y' => 0], 'config' => ['thing' => $thing->ref_id, 'message' => '{"set": {"arm": {{ trigger.angle }}}}']],
        ], ['angle' => 45]);

        $this->assertSame(RunStatus::Succeeded, $run->status);
        $this->assertSame([['topic' => "things/{$thing->ref_id}/in", 'message' => ['set' => ['arm' => 45]]]], $this->published());
        Http::assertSent(fn (Request $request) => $request->hasHeader('X-Things-Key', self::KEY));

        // Not its own: nothing is sent
        $run = $this->runChain($user, [
            ['id' => 'tell', 'key' => 'tell', 'type' => 'thing.tell', 'position' => ['x' => 0, 'y' => 0], 'config' => ['thing' => $theirs->ref_id, 'message' => '{"set": {"arm": 1}}']],
        ]);
        $this->assertSame(RunStatus::Failed, $run->status);

        // Not a JSON object: nothing is sent
        $run = $this->runChain($user, [
            ['id' => 'tell', 'key' => 'tell', 'type' => 'thing.tell', 'position' => ['x' => 0, 'y' => 0], 'config' => ['thing' => $thing->ref_id, 'message' => 'arm up']],
        ]);
        $this->assertSame(RunStatus::Failed, $run->status);
        $this->assertCount(1, $this->published());
    }

    // --- MCP ---

    public function test_things_are_listed_without_their_secrets_and_told_over_mcp()
    {
        $user = User::factory()->create();
        $thing = $this->thing($user);
        $thing->forceFill(['last_message' => ['sensors' => ['light' => 0.7]]])->save();

        UserServer::actingAs($user)->tool(ListThings::class)
            ->assertOk()
            ->assertSee($thing->ref_id)
            ->assertSee('0.7')
            ->assertDontSee($thing->secret);

        UserServer::actingAs($user)->tool(TellThing::class, ['ref_id' => $thing->ref_id, 'message' => ['set' => ['claw' => 20]]])->assertOk();
        $this->assertSame([['topic' => "things/{$thing->ref_id}/in", 'message' => ['set' => ['claw' => 20]]]], $this->published());

        UserServer::actingAs(User::factory()->create())->tool(TellThing::class, ['ref_id' => $thing->ref_id, 'message' => ['set' => ['claw' => 0]]])->assertHasErrors();
        $this->assertCount(1, $this->published());
    }

    // --- helpers ---

    /**
     * A published, switched-on workflow starting when a thing says something.
     *
     * @param  array<string, mixed>  $config
     */
    private function listening(User $user, array $config): Workflow
    {
        $nodes = [
            ['id' => 'start', 'key' => 'start', 'type' => 'trigger.thing', 'position' => ['x' => 0, 'y' => 0], 'config' => $config],
            ['id' => 'log', 'key' => 'log', 'type' => 'data.set', 'position' => ['x' => 0, 'y' => 0], 'config' => ['fields' => [['name' => 'light', 'value' => '{{ trigger.message.sensors.light }}']]]],
        ];
        $edges = [['id' => 'e1', 'source' => 'start', 'sourceHandle' => 'out', 'target' => 'log', 'targetHandle' => 'in']];

        $workflow = Workflow::factory()->for($user)->steps($nodes, $edges)->create();
        $version = $workflow->freeze(WorkflowVersion::PUBLISHED, $user);
        $workflow->forceFill(['published_version_id' => $version->id, 'enabled' => true])->save();
        Listeners::rebuild($workflow->fresh());

        return $workflow->fresh();
    }

    /**
     * Start, then these steps in turn, run by hand and worked off.
     *
     * @param  list<array<string, mixed>>  $steps
     * @param  array<string, mixed>  $payload
     */
    private function runChain(User $user, array $steps, array $payload = ['n' => 1]): WorkflowRun
    {
        $nodes = [['id' => 'start', 'key' => 'start', 'type' => 'trigger.manual', 'position' => ['x' => 0, 'y' => 0], 'config' => ['payload' => json_encode($payload)]], ...$steps];
        $edges = [];

        foreach (array_slice($nodes, 1) as $at => $node) {
            $edges[] = ['id' => "e{$at}", 'source' => $nodes[$at]['id'], 'sourceHandle' => 'out', 'target' => $node['id'], 'targetHandle' => 'in'];
        }

        $workflow = Workflow::factory()->for($user)->steps($nodes, $edges)->create();
        $run = Engine::start($workflow, $workflow->freeze(WorkflowVersion::TEST, $user), $user);
        $this->work();

        return $run->fresh();
    }

    public function test_its_list_hears_at_once_when_it_comes_on_but_not_of_each_message(): void
    {
        $user = User::factory()->create();
        $thing = (new Thing(['name' => 'Bench']))->ownedBy($user, $user);
        $thing->save();
        Event::fake([ListChanged::class]);

        // On: its list and its page ask again at once, not at their next 15 s look
        $this->broker('seen', ['ref' => $thing->ref_id, 'online' => true])->assertOk();
        Event::assertDispatched(ListChanged::class, fn (ListChanged $told) => $told->broadcastOn()->name === "private-App.Models.User.{$user->id}"
            && $told->broadcastWith()['kind'] === 'things');

        // What it says, a few times a second, isn't news to its list
        Event::fake([ListChanged::class]);
        $this->broker('heard', ['ref' => $thing->ref_id, 'message' => ['sensors' => ['soil' => 41]]])->assertOk();
        Event::assertNotDispatched(ListChanged::class);
    }
}
