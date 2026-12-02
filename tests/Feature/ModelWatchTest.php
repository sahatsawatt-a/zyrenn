<?php

namespace Tests\Feature;

use App\Models\Agent\Agent;
use App\Models\Chat\ChatRoom;
use App\Models\Connection;
use App\Models\Project;
use App\Models\User;
use App\Support\Ai\ModelWatch;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Http;
use Inertia\Testing\AssertableInertia as Assert;
use Tests\TestCase;

/**
 * A model a host stops offering -- a free one OpenRouter took away -- told
 * of once to whoever looks after what uses it, and shown where it is chosen.
 */
class ModelWatchTest extends TestCase
{
    use RefreshDatabase;

    private const FREE_PRICE = ['prompt' => '0', 'completion' => '0'];

    private User $owner;

    private Project $project;

    private Connection $router;

    /** @var list<array<string, mixed>>|null what the host lists; null while it is down */
    private ?array $offered = [];

    protected function setUp(): void
    {
        parent::setUp();

        $this->owner = User::factory()->create();
        $this->project = Project::factory()->withMember($this->owner)->create();
        $this->router = Connection::factory()->openrouter()->forProject($this->project, $this->owner)->create([
            'name' => 'Router', 'settings' => ['base_url' => 'https://openrouter.ai/api/v1', 'default_model' => 'maker/big:free'],
        ]);
        Http::preventStrayRequests();
        // What the host offers at each look: offers() changes it
        Http::fake(['openrouter.ai/api/v1/models' => fn () => $this->offered === null ? Http::response('down', 503) : Http::response(['data' => $this->offered])]);
    }

    /** @param  list<string>  $free */
    private function offers(array $free, array $paid = []): void
    {
        $models = [
            ...array_map(fn (string $id) => ['id' => $id, 'pricing' => self::FREE_PRICE], $free),
            ...array_map(fn (string $id) => ['id' => $id, 'pricing' => ['prompt' => '0.000001', 'completion' => '0.000002']], $paid),
        ];

        $this->offered = $models;
    }

    private function agent(string $model, ?User $by = null): Agent
    {
        $by ??= $this->owner;
        $agent = new Agent(['name' => 'Writer']);
        $agent->ownedBy($this->project, $by)->save();
        $agent->change(['connection_id' => $this->router->id, 'model' => $model], $by);

        return $agent;
    }

    /** @return list<string> */
    private function alerts(User $user): array
    {
        $room = ChatRoom::query()->where('user_id', $user->id)->where('external_key', ModelWatch::ROOM_KEY)->first();

        return $room === null ? [] : $room->messages()->orderBy('id')->pluck('content')->all();
    }

    public function test_an_agent_whose_free_model_is_gone_is_told_of_once_with_free_ones_instead()
    {
        $this->agent('maker/small:free');
        $this->offers(['maker/big:free', 'other/one:free', 'maker/new:free'], ['maker/small']);

        $this->assertSame(1, ModelWatch::run());

        $alerts = $this->alerts($this->owner);
        $this->assertCount(1, $alerts);
        $this->assertStringContainsString('The agent “Writer” asks “Router” for maker/small:free, which it no longer offers', $alerts[0]);
        $this->assertStringContainsString('/agents', $alerts[0]);
        // The same maker's free ones first
        $this->assertStringContainsString('Free ones it has now: maker/big:free, maker/new:free, other/one:free.', $alerts[0]);

        // Told once: the next hour says nothing more
        $this->assertSame(0, ModelWatch::run());
        $this->assertCount(1, $this->alerts($this->owner));

        // Its page says so, from what was learnt, without asking the host
        $this->actingAs($this->owner)->get(route('projects.agents.index', $this->project))
            ->assertInertia(fn (Assert $page) => $page->where('agents.0.model_gone', true));
        Http::assertSentCount(2);
    }

    public function test_a_model_that_comes_back_and_goes_again_is_news_again()
    {
        $this->agent('maker/small:free');
        $this->offers(['maker/big:free']);
        ModelWatch::run();

        $this->offers(['maker/big:free', 'maker/small:free']);
        $this->assertSame(0, ModelWatch::run());
        $this->assertFalse(ModelWatch::gone($this->router, 'maker/small:free'));

        $this->offers(['maker/big:free']);
        $this->assertSame(1, ModelWatch::run());
        $this->assertCount(2, $this->alerts($this->owner));
    }

    public function test_the_connections_own_usual_model_is_told_of_too_and_a_paid_one_names_nothing_instead()
    {
        $this->router->forceFill(['settings' => [...$this->router->settings, 'default_model' => 'maker/gone']])->save();
        $this->offers(['maker/big:free'], ['maker/other']);

        ModelWatch::run();

        $alerts = $this->alerts($this->owner);
        $this->assertCount(1, $alerts);
        $this->assertStringContainsString('The connection “Router”, for its usual model, asks “Router” for maker/gone', $alerts[0]);
        $this->assertStringNotContainsString('Free ones', $alerts[0]);
    }

    public function test_a_host_that_cannot_be_asked_says_nothing_is_gone()
    {
        $this->agent('maker/small:free');
        $this->offered = null;

        $this->assertSame(0, ModelWatch::run());
        $this->assertSame([], $this->alerts($this->owner));
        $this->assertNull(ModelWatch::gone($this->router, 'maker/small:free'));
    }

    public function test_in_a_project_its_maker_hears_while_in_it_else_an_owner()
    {
        $maker = User::factory()->create();
        $this->project->members()->attach($maker, ['role' => 'editor']);
        $this->router->forceFill(['settings' => [...$this->router->settings, 'default_model' => 'maker/big:free']])->save();
        $this->agent('maker/small:free', $maker);
        $this->offers(['maker/big:free']);

        ModelWatch::run();
        $this->assertCount(1, $this->alerts($maker));
        $this->assertSame([], $this->alerts($this->owner));

        // Gone from the project: an owner hears of the next one
        $this->project->members()->detach($maker);
        $this->agent('maker/tiny:free', $maker);
        ModelWatch::run();
        $this->assertCount(1, $this->alerts($maker));
        $this->assertCount(1, $this->alerts($this->owner));
    }
}
