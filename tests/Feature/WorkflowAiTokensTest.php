<?php

namespace Tests\Feature;

use App\Models\Agent\Agent;
use App\Models\Connection;
use App\Models\Project;
use App\Models\User;
use App\Models\Workflow\Workflow;
use App\Models\Workflow\WorkflowRun;
use App\Models\Workflow\WorkflowVersion;
use App\Support\Workflow\Definition;
use App\Support\Workflow\Engine;
use App\Support\Workflow\NodeStatus;
use App\Support\Workflow\RunLimits;
use App\Support\Workflow\RunStatus;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\Client\Request;
use Illuminate\Support\Facades\Http;
use Tests\TestCase;

/**
 * AI tokens (#162): each AI step keeps what its answer used, as its host
 * told it -- never guessed at -- the run panel shows it a step at a time and
 * in all, and a workflow may stop its runs at so many. Hosts faked.
 */
class WorkflowAiTokensTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();

        config(['queue.default' => 'database']);
        Http::preventStrayRequests();
    }

    /** A streamed answer, its last line what it used when $usage is given, as OpenAI-style hosts send it. */
    private static function streamed(string $text, ?array $usage = null): string
    {
        return 'data: '.json_encode(['choices' => [['delta' => ['content' => $text]]]])."\n\n"
            .($usage === null ? '' : 'data: '.json_encode(['choices' => [], 'usage' => $usage])."\n\n")
            ."data: [DONE]\n\n";
    }

    private function host(string $service, string $base): Connection
    {
        return Connection::factory()->for(User::factory())->create([
            'service' => $service, 'settings' => ['base_url' => $base, 'default_model' => 'm'],
        ]);
    }

    /** start → each step after the one before, in the order given */
    private function chain(User $user, array $steps, array $limits = []): Workflow
    {
        $nodes = [['id' => 'start', 'key' => 'start', 'type' => 'trigger.manual', 'position' => ['x' => 0, 'y' => 0], 'config' => ['payload' => '{}']]];
        $edges = [];
        $before = 'start';

        foreach ($steps as $key => [$type, $config]) {
            $nodes[] = ['id' => $key, 'key' => $key, 'type' => $type, 'position' => ['x' => 0, 'y' => 0], 'config' => $config];
            $edges[] = ['id' => "{$before}.out.{$key}", 'source' => $before, 'sourceHandle' => 'out', 'target' => $key];
            $before = $key;
        }

        return Workflow::factory()->for($user)->create(['definition' => Definition::normalize([
            'nodes' => $nodes, 'edges' => $edges, 'settings' => $limits === [] ? [] : ['limits' => $limits],
        ])]);
    }

    private function go(Workflow $workflow, User $user): WorkflowRun
    {
        $run = Engine::start($workflow, $workflow->freeze(WorkflowVersion::TEST, $user), $user);
        $this->work();

        return $run->fresh();
    }

    public function test_an_ai_step_keeps_what_its_answer_used_asking_only_hosts_known_to_take_the_asking()
    {
        Http::fake([
            'ollama.test/*' => fn () => Http::response(self::streamed('Hi', ['prompt_tokens' => 45, 'completion_tokens' => 8, 'total_tokens' => 53]), 200, ['Content-Type' => 'text/event-stream']),
            'openrouter.test/*' => fn () => Http::response(self::streamed('Hey', ['prompt_tokens' => 30, 'completion_tokens' => 2]), 200, ['Content-Type' => 'text/event-stream']),
            'custom.test/*' => fn () => Http::response(self::streamed('Hello'), 200, ['Content-Type' => 'text/event-stream']),
        ]);
        $user = User::factory()->create();
        $ollama = Connection::factory()->for($user)->create(['service' => 'ollama', 'settings' => ['base_url' => 'http://ollama.test', 'default_model' => 'm']]);
        $router = Connection::factory()->for($user)->create(['service' => 'openrouter', 'settings' => ['base_url' => 'https://openrouter.test/api/v1', 'default_model' => 'm'], 'secrets' => ['api_key' => 'k']]);
        $custom = Connection::factory()->for($user)->create(['service' => 'custom', 'settings' => ['base_url' => 'https://custom.test/v1', 'default_model' => 'm']]);

        $run = $this->go($this->chain($user, [
            'local' => ['ai.chat', ['connection' => $ollama->ref_id, 'prompt' => 'Hi?']],
            'router' => ['ai.chat', ['connection' => $router->ref_id, 'prompt' => 'Hi?']],
            'other' => ['ai.chat', ['connection' => $custom->ref_id, 'prompt' => 'Hi?']],
        ]), $user);

        $this->assertSame(RunStatus::Succeeded, $run->status, (string) $run->error);
        $tokens = fn (string $key) => $run->steps()->where('node_key', $key)->sole()->output['tokens'];
        $this->assertSame(['input' => 45, 'output' => 8], $tokens('local'));
        $this->assertSame(['input' => 30, 'output' => 2], $tokens('router'));
        // Its host said nothing: nothing is made up
        $this->assertNull($tokens('other'));

        // Asked of Ollama alone; OpenRouter tells anyway, a host of one's own isn't sent what it may not know
        Http::assertSent(fn (Request $request) => str_contains($request->url(), 'ollama.test') && json_decode($request->body(), true)['stream_options'] === ['include_usage' => true]);
        Http::assertSent(fn (Request $request) => str_contains($request->url(), 'openrouter.test') && ! array_key_exists('stream_options', json_decode($request->body(), true)));
        Http::assertSent(fn (Request $request) => str_contains($request->url(), 'custom.test') && ! array_key_exists('stream_options', json_decode($request->body(), true)));

        // The run's together, and how many told nothing
        $this->assertSame(['input' => 75, 'output' => 10, 'total' => 85, 'steps' => 3, 'unreported' => 1], RunLimits::tokensUsed($run));
        $this->actingAs($user)->getJson(route('workflow-runs.show', $run))
            ->assertOk()
            ->assertJsonPath('run.tokens.total', 85)
            ->assertJsonPath('run.tokens.unreported', 1);
    }

    public function test_an_agent_step_keeps_what_its_answer_used()
    {
        Http::fake(['ollama:11434/*' => fn () => Http::response(self::streamed('We open at 9.', ['prompt_tokens' => 120, 'completion_tokens' => 6]), 200, ['Content-Type' => 'text/event-stream'])]);
        $owner = User::factory()->create();
        $project = Project::factory()->withMember($owner)->create();
        Connection::factory()->forProject($project, $owner)->create(['name' => 'Local', 'service' => 'ollama', 'settings' => ['base_url' => 'http://ollama:11434', 'default_model' => 'qwen2.5:7b']]);
        $this->actingAs($owner)->post(route('projects.agents.store', $project), ['preset' => 'helper'])->assertRedirect();

        $workflow = Workflow::factory()->forProject($project, $owner)->create(['definition' => Definition::normalize([
            'nodes' => [
                ['id' => 'start', 'key' => 'start', 'type' => 'trigger.manual', 'position' => ['x' => 0, 'y' => 0], 'config' => ['payload' => '{"text": "When?"}']],
                ['id' => 'ask', 'key' => 'ask', 'type' => 'ai.agent', 'position' => ['x' => 0, 'y' => 0], 'config' => ['agent' => Agent::query()->of($project)->sole()->ref_id, 'message' => '{{ trigger.text }}', 'answer' => 'text']],
            ],
            'edges' => [['id' => 'e', 'source' => 'start', 'sourceHandle' => 'out', 'target' => 'ask']],
        ])]);
        $run = $this->go($workflow, $owner);

        $this->assertSame(RunStatus::Succeeded, $run->status, (string) $run->error);
        $this->assertSame(['input' => 120, 'output' => 6], $run->steps()->where('node_key', 'ask')->sole()->output['tokens']);
    }

    public function test_a_run_stops_once_its_ai_steps_have_used_the_tokens_it_may()
    {
        Http::fake(['ollama.test/*' => fn () => Http::response(self::streamed('Hi', ['prompt_tokens' => 45, 'completion_tokens' => 8]), 200, ['Content-Type' => 'text/event-stream'])]);
        $user = User::factory()->create();
        $ollama = Connection::factory()->for($user)->create(['service' => 'ollama', 'settings' => ['base_url' => 'http://ollama.test', 'default_model' => 'm']]);
        $ask = ['ai.chat', ['connection' => $ollama->ref_id, 'prompt' => 'Hi?']];

        // Unlimited unless set: both ask
        $free = $this->go($this->chain($user, ['first' => $ask, 'second' => $ask]), $user);
        $this->assertSame(RunStatus::Succeeded, $free->status);
        $this->assertSame(106, RunLimits::tokensUsed($free)['total']);

        // At most 60: the first uses 53, the second may begin; it uses 53 more, and nothing begins after
        $run = $this->go($this->chain($user, ['first' => $ask, 'second' => $ask, 'third' => $ask], ['tokens' => 60]), $user);

        $this->assertSame(RunStatus::Failed, $run->status);
        $this->assertSame('budget_exceeded', $run->reason);
        $this->assertSame("Its AI steps used 106 tokens; the run may use 60: raise it under the workflow's Limits.", $run->error);
        $this->assertSame(NodeStatus::Succeeded, $run->steps()->where('node_key', 'second')->sole()->status);
        $this->assertSame(NodeStatus::Cancelled, $run->steps()->where('node_key', 'third')->sole()->status);
        Http::assertSentCount(4);
    }

    public function test_an_admins_most_tokens_holds_and_none_set_is_no_limit()
    {
        $this->assertNull(RunLimits::of(['settings' => []])['tokens']);
        $this->assertSame(5000, RunLimits::of(['settings' => ['limits' => ['tokens' => 5000]]])['tokens']);

        $admin = User::factory()->create();
        $admin->forceFill(['is_admin' => true])->save();
        $this->actingAs($admin)->patch(route('admin.code.limits'), ['steps' => 5000, 'minutes' => null, 'kb' => 256, 'depth' => 5, 'tokens' => 2000])->assertSessionHasNoErrors();

        // Lower than the workflow's own, and given to one that sets none
        $this->assertSame(2000, RunLimits::of(['settings' => ['limits' => ['tokens' => 5000]]])['tokens']);
        $this->assertSame(2000, RunLimits::of(['settings' => []])['tokens']);

        $this->actingAs($admin)->patch(route('admin.code.limits'), ['steps' => 5000, 'minutes' => null, 'kb' => 256, 'depth' => 5, 'tokens' => null])->assertSessionHasNoErrors();
        $this->assertNull(RunLimits::most()['tokens']);
    }
}
