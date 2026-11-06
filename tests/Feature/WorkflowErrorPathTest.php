<?php

namespace Tests\Feature;

use App\Mcp\Servers\UserServer;
use App\Mcp\Tools\Workflows\GetWorkflow;
use App\Mcp\Tools\Workflows\GetWorkflowRun;
use App\Mcp\Tools\Workflows\UpdateWorkflow;
use App\Models\Chat\ChatMessage;
use App\Models\User;
use App\Models\Workflow\Workflow;
use App\Models\Workflow\WorkflowNodeRun;
use App\Models\Workflow\WorkflowRun;
use App\Models\Workflow\WorkflowVersion;
use App\Support\Workflow\Alerts;
use App\Support\Workflow\Definition;
use App\Support\Workflow\DefinitionInvalid;
use App\Support\Workflow\Engine;
use App\Support\Workflow\Layout;
use App\Support\Workflow\NodeStatus;
use App\Support\Workflow\NodeTypes;
use App\Support\Workflow\RunStatus;
use Illuminate\Database\Eloquent\Collection;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\Client\Request;
use Illuminate\Support\Facades\Http;
use Illuminate\Testing\Fluent\AssertableJson;
use Tests\TestCase;

/**
 * A step's error path: taken only when the step has failed for good, after its
 * tries; what follows can read why; a failure along it ends the run; and a step
 * with no such path does exactly what it did. Every call is faked and counted.
 */
class WorkflowErrorPathTest extends TestCase
{
    use RefreshDatabase;

    /** @var array<string, int> */
    private array $calls = [];

    /** How /call answers. */
    private int $answer = 200;

    protected function setUp(): void
    {
        parent::setUp();

        config(['queue.default' => 'database']);

        Http::fake(function (Request $request) {
            $path = (string) parse_url($request->url(), PHP_URL_PATH);
            $this->calls[$path] = ($this->calls[$path] ?? 0) + 1;

            return $path === '/call' ? Http::response(['ok' => true], $this->answer) : Http::response(['ok' => $path]);
        });
    }

    private function node(string $key, string $type, array $config = [], array $more = []): array
    {
        return ['id' => $key, 'key' => $key, 'type' => $type, 'position' => ['x' => 0, 'y' => 0], 'config' => $config, ...$more];
    }

    private function edge(string $from, string $to, string $handle = 'out'): array
    {
        return ['id' => "{$from}.{$handle}.{$to}", 'source' => $from, 'sourceHandle' => $handle, 'target' => $to];
    }

    private function asking(string $key = 'call', array $more = ['onError' => 'branch', 'retries' => 0], string $path = 'call'): array
    {
        return $this->node($key, 'http.request', ['method' => 'POST', 'url' => "https://93.184.215.14/{$path}"], $more);
    }

    private function start(): array
    {
        return $this->node('start', 'trigger.manual', ['payload' => '{"name": "Ada"}']);
    }

    private function runOf(array $nodes, array $edges, ?User $user = null, bool $work = true): WorkflowRun
    {
        $user ??= User::factory()->create();
        $workflow = Workflow::factory()->for($user)->steps($nodes, $edges)->create();
        $run = Engine::start($workflow, $workflow->freeze(WorkflowVersion::PUBLISHED, $user), $user);

        if ($work) {
            $this->work();
        }

        return $run->fresh();
    }

    private function step(WorkflowRun $run, string $key): WorkflowNodeRun
    {
        return $run->steps()->where('node_key', $key)->sole();
    }

    /**
     * start → call → next, with call's error path → told
     */
    private function branching(?User $user = null, array $call = ['onError' => 'branch', 'retries' => 0]): WorkflowRun
    {
        return $this->runOf([
            $this->start(),
            $this->asking('call', $call),
            $this->node('next', 'output.log', ['message' => 'went on']),
            $this->node('told', 'output.log', ['message' => '{{ input.step }} ({{ input.key }}) try {{ input.attempt }}: {{ input.message }} / {{ node("call").error }}']),
        ], [
            $this->edge('start', 'call'),
            $this->edge('call', 'next'),
            $this->edge('call', 'told', NodeTypes::ERROR),
        ], $user);
    }

    public function test_a_failure_goes_down_the_error_path_and_what_follows_reads_why()
    {
        $this->answer = 400;
        $run = $this->branching();

        $this->assertSame(RunStatus::Succeeded, $run->status);
        $this->assertNull($run->error);

        $step = $this->step($run, 'call');
        $this->assertSame(NodeStatus::Succeeded, $step->status);
        $this->assertSame(NodeTypes::ERROR, $step->handle);
        $this->assertSame('HTTP request', $step->output['step']);
        $this->assertSame('call', $step->output['key']);
        $this->assertSame(1, $step->output['attempt']);
        $this->assertStringContainsString('answered 400', $step->output['message']);
        $this->assertSame($step->output['message'], $step->output['error'], 'as a step set to carry on gives it');
        $this->assertStringContainsString('answered 400', $step->error['message']);

        $this->assertSame(NodeStatus::Skipped, $this->step($run, 'next')->status);
        $this->assertSame(NodeStatus::Succeeded, $this->step($run, 'told')->status);

        $logs = $run->logs()->orderBy('id')->pluck('message');
        $this->assertStringContainsString('HTTP request failed, so the run took its error path', $logs[0]);
        $this->assertStringStartsWith('HTTP request (call) try 1: 93.184.215.14 answered 400', $logs[1]);
        $this->assertStringEndsWith($step->output['message'], $logs[1]);
    }

    public function test_it_is_not_taken_when_the_step_works()
    {
        $run = $this->branching();

        $this->assertSame(RunStatus::Succeeded, $run->status);
        $this->assertSame('out', $this->step($run, 'call')->handle);
        $this->assertNull($this->step($run, 'call')->error);
        $this->assertSame(NodeStatus::Succeeded, $this->step($run, 'next')->status);
        $this->assertSame(NodeStatus::Skipped, $this->step($run, 'told')->status);
        $this->assertSame(1, $run->logs()->count());
    }

    public function test_it_is_taken_only_after_the_tries_the_step_has()
    {
        $this->answer = 503;
        $run = $this->branching(call: ['onError' => 'branch', 'retries' => 2, 'retryWait' => 30]);

        // A moment's trouble: not yet down the path
        $this->assertSame(RunStatus::Waiting, $run->status);
        $this->assertSame(NodeStatus::RetryWait, $this->step($run, 'call')->status);
        $this->assertSame(NodeStatus::Pending, $this->step($run, 'told')->status);
        $this->assertSame(1, $this->calls['/call']);

        $this->travel(31)->seconds();
        $this->work();
        $this->assertSame(NodeStatus::RetryWait, $this->step($run, 'call')->status);
        $this->assertSame(NodeStatus::Pending, $this->step($run, 'told')->status);
        $this->assertSame(2, $this->calls['/call']);

        $this->travel(31)->seconds();
        $this->work();
        $this->assertSame(3, $this->calls['/call'], 'no more than its tries');

        $step = $this->step($run, 'call');
        $this->assertSame(NodeTypes::ERROR, $step->handle);
        $this->assertSame(3, $step->output['attempt']);
        $this->assertSame(NodeStatus::Succeeded, $this->step($run, 'told')->status);
        $this->assertSame(RunStatus::Succeeded, $run->fresh()->status);
    }

    public function test_a_try_that_works_before_they_run_out_stays_off_the_path()
    {
        $this->answer = 503;
        $run = $this->branching(call: ['onError' => 'branch', 'retries' => 2, 'retryWait' => 30]);

        $this->answer = 200;
        $this->travel(31)->seconds();
        $this->work();

        $this->assertSame('out', $this->step($run, 'call')->handle);
        $this->assertSame(NodeStatus::Skipped, $this->step($run, 'told')->status);
        $this->assertSame(RunStatus::Succeeded, $run->fresh()->status);
    }

    public function test_a_step_with_no_error_path_stops_the_run_as_it_did()
    {
        $this->answer = 400;
        $run = $this->runOf([
            $this->start(),
            $this->asking('call', ['retries' => 0]),
            $this->node('next', 'output.log', ['message' => 'went on']),
        ], [$this->edge('start', 'call'), $this->edge('call', 'next')]);

        $this->assertSame(RunStatus::Failed, $run->status);
        $this->assertSame('node_failed', $run->reason);
        $this->assertSame(NodeStatus::Failed, $this->step($run, 'call')->status);
        $this->assertNull($this->step($run, 'call')->handle);
        $this->assertNull($this->step($run, 'call')->output);
        $this->assertSame(NodeStatus::Cancelled, $this->step($run, 'next')->status);
        $this->assertSame(0, $run->logs()->count());
    }

    public function test_a_step_set_to_carry_on_does_what_it_did()
    {
        $this->answer = 400;
        $run = $this->runOf([
            $this->start(),
            $this->asking('call', ['onError' => 'continue', 'retries' => 0]),
            $this->node('next', 'output.log', ['message' => 'saw {{ input.error }}']),
        ], [$this->edge('start', 'call'), $this->edge('call', 'next')]);

        $this->assertSame(RunStatus::Succeeded, $run->status);
        $step = $this->step($run, 'call');
        $this->assertSame('out', $step->handle);
        $this->assertSame(['error'], array_keys($step->output), 'nothing more than it gave');
        $this->assertSame(1, $run->logs()->count());
    }

    public function test_a_run_of_a_version_kept_before_there_were_paths_is_what_it_was()
    {
        $user = User::factory()->create();
        $workflow = Workflow::factory()->for($user)->create();
        // As it was frozen long ago: raw, no retries, no new field anywhere
        $version = $workflow->versions()->create([
            'number' => 1,
            'kind' => WorkflowVersion::PUBLISHED,
            'revision' => 0,
            'schema_version' => 1,
            'definition' => ['schemaVersion' => 1, 'nodes' => [
                ['id' => 'start', 'key' => 'start', 'type' => 'trigger.manual', 'nodeVersion' => 1, 'label' => 'Start', 'position' => ['x' => 0, 'y' => 0], 'config' => [], 'onError' => 'stop'],
                ['id' => 'call', 'key' => 'call', 'type' => 'http.request', 'nodeVersion' => 1, 'label' => 'Call', 'position' => ['x' => 0, 'y' => 0], 'config' => ['method' => 'GET', 'url' => 'https://93.184.215.14/call'], 'onError' => 'stop'],
            ], 'edges' => [['id' => 'e', 'source' => 'start', 'sourceHandle' => 'out', 'target' => 'call', 'targetHandle' => 'in']], 'settings' => []],
            'created_by' => $user->id,
        ]);
        $this->answer = 400;

        $run = Engine::start($workflow, $version, $user);
        $this->work();

        $this->assertSame(RunStatus::Failed, $run->fresh()->status);
        $this->assertSame(1, $this->calls['/call']);
    }

    public function test_a_failure_on_the_error_path_ends_the_run_failed_and_does_not_go_round()
    {
        $this->answer = 400;
        $run = $this->runOf([
            $this->start(),
            $this->asking('first'),
            $this->asking('rescue', ['retries' => 0]),
            $this->node('after', 'output.log', ['message' => 'after']),
        ], [
            $this->edge('start', 'first'),
            $this->edge('first', 'rescue', NodeTypes::ERROR),
            $this->edge('rescue', 'after'),
        ]);

        $this->assertSame(RunStatus::Failed, $run->status);
        $this->assertSame('node_failed', $run->reason);
        $this->assertSame(NodeTypes::ERROR, $this->step($run, 'first')->handle);
        $this->assertSame(NodeStatus::Failed, $this->step($run, 'rescue')->status);
        $this->assertSame(NodeStatus::Cancelled, $this->step($run, 'after')->status);
        $this->assertSame(2, $this->calls['/call'], 'each once, and no more');
        $this->assertSame(3, $run->executed_steps);
    }

    public function test_a_step_given_up_on_while_it_was_queued_takes_its_path()
    {
        $this->answer = 200;
        $user = User::factory()->create();
        $workflow = Workflow::factory()->for($user)->steps([
            $this->start(),
            $this->asking('call', ['onError' => 'branch']),
            $this->node('told', 'output.log', ['message' => 'told: {{ input.message }}']),
        ], [$this->edge('start', 'call'), $this->edge('call', 'told', NodeTypes::ERROR)])->create();
        $run = Engine::start($workflow, $workflow->freeze(WorkflowVersion::PUBLISHED, $user), $user);

        // Only the trigger: its step is then queued, and its job gives up before it is taken
        $this->artisan('queue:work', ['--once' => true, '--sleep' => 0])->assertSuccessful();
        $step = $this->step($run, 'call');
        $this->assertSame(NodeStatus::Queued, $step->status);

        Engine::abandon($step->id, 'It ran out of time (150 seconds).');
        $this->work();

        $step = $step->fresh();
        $this->assertSame(NodeTypes::ERROR, $step->handle);
        $this->assertSame(1, $step->output['attempt']);
        $this->assertSame('It ran out of time (150 seconds).', $step->output['message']);
        $this->assertSame(RunStatus::Succeeded, $run->fresh()->status);
        $this->assertArrayNotHasKey('/call', $this->calls);
    }

    public function test_a_way_round_through_an_error_path_is_refused_as_any_circle_is()
    {
        $definition = Definition::normalize([
            'nodes' => [$this->start(), $this->asking('one'), $this->asking('two', ['retries' => 0])],
            'edges' => [$this->edge('start', 'one'), $this->edge('one', 'two', NodeTypes::ERROR), $this->edge('two', 'one')],
        ]);

        $this->assertStringContainsString('go round in a circle', implode(' ', array_column(Definition::problems($definition), 'message')));
    }

    public function test_an_error_path_may_have_one_of_its_own()
    {
        $this->answer = 400;
        $run = $this->runOf([
            $this->start(),
            $this->asking('first'),
            $this->asking('rescue'),
            $this->node('last', 'output.log', ['message' => 'last: {{ input.key }}']),
        ], [
            $this->edge('start', 'first'),
            $this->edge('first', 'rescue', NodeTypes::ERROR),
            $this->edge('rescue', 'last', NodeTypes::ERROR),
        ]);

        $this->assertSame(RunStatus::Succeeded, $run->status);
        $this->assertSame('last: rescue', $run->logs()->orderByDesc('id')->value('message'));
    }

    public function test_where_the_two_ways_meet_the_step_runs_once()
    {
        $this->answer = 400;
        $run = $this->runOf([
            $this->start(),
            $this->asking('call'),
            $this->node('told', 'output.log', ['message' => 'told']),
            $this->node('after', 'output.log', ['message' => 'after']),
        ], [
            $this->edge('start', 'call'),
            $this->edge('call', 'after'),
            $this->edge('call', 'told', NodeTypes::ERROR),
            $this->edge('told', 'after'),
        ]);

        $this->assertSame(RunStatus::Succeeded, $run->status);
        $this->assertSame(NodeStatus::Succeeded, $this->step($run, 'after')->status);
        $this->assertSame(1, $run->logs()->where('message', 'after')->count());
    }

    public function test_retrying_a_run_that_failed_on_the_path_starts_there_and_keeps_the_way_it_went()
    {
        $user = User::factory()->create();
        $this->answer = 400;
        $run = $this->runOf([
            $this->start(),
            $this->asking('first'),
            $this->asking('rescue', ['retries' => 0]),
        ], [$this->edge('start', 'first'), $this->edge('first', 'rescue', NodeTypes::ERROR)], $user);
        $this->assertSame(RunStatus::Failed, $run->status);
        $this->assertSame(2, $this->calls['/call']);

        $this->answer = 200;
        $new = Engine::again($run, $user, true);
        $this->work();
        $new = $new->fresh();

        $this->assertSame(RunStatus::Succeeded, $new->status);
        $this->assertSame(3, $this->calls['/call'], 'only the step that failed went again');
        $this->assertSame(NodeTypes::ERROR, $this->step($new, 'first')->handle);
        $this->assertSame('out', $this->step($new, 'rescue')->handle);
    }

    public function test_a_way_of_that_name_is_only_for_a_step_set_so_and_never_on_what_starts_a_run()
    {
        $refused = function (array $nodes, array $edges, string $saying) {
            try {
                Definition::normalize(['nodes' => $nodes, 'edges' => $edges]);
                $this->fail("It should be refused: {$saying}");
            } catch (DefinitionInvalid $e) {
                $this->assertStringContainsString($saying, implode(' ', $e->errors));
            }
        };
        $log = $this->node('log', 'output.log', ['message' => 'hi']);

        $refused([$this->start(), $this->asking('call', ['onError' => 'stop']), $log], [$this->edge('call', 'log', NodeTypes::ERROR)], 'no way out called "on-error"');
        $refused([$this->start(), $this->asking('call', ['onError' => 'continue']), $log], [$this->edge('call', 'log', NodeTypes::ERROR)], 'no way out called "on-error"');
        $refused([$this->node('start', 'trigger.manual', [], ['onError' => 'branch']), $log], [$this->edge('start', 'log', NodeTypes::ERROR)], 'no way out called "on-error"');

        $kept = Definition::normalize(['nodes' => [$this->node('start', 'trigger.manual', [], ['onError' => 'branch'])], 'edges' => []]);
        $this->assertSame('stop', $kept['nodes'][0]['onError']);
        $this->assertSame('stop', Definition::normalize(['nodes' => [$this->asking('call', ['onError' => 'nonsense'])], 'edges' => []])['nodes'][0]['onError']);

        // A step has its usual way by default, its error path only when named
        $one = Definition::normalize(['nodes' => [$this->asking(), $log], 'edges' => [['id' => 'e', 'source' => 'call', 'target' => 'log']]]);
        $this->assertSame('out', $one['edges'][0]['sourceHandle']);
    }

    public function test_a_step_set_to_take_a_path_with_nothing_on_it_is_a_problem_and_fails_as_usual()
    {
        $definition = Definition::normalize(['nodes' => [$this->start(), $this->asking()], 'edges' => [$this->edge('start', 'call')]]);
        $problems = Definition::problems($definition);

        $this->assertSame('call', $problems[0]['node']);
        $this->assertStringContainsString('nothing is joined to it', $problems[0]['message']);

        $this->answer = 400;
        $run = $this->runOf([$this->start(), $this->asking()], [$this->edge('start', 'call')]);
        $this->assertSame(RunStatus::Failed, $run->status);
    }

    public function test_no_step_can_choose_it_as_its_way()
    {
        $this->assertNotContains(NodeTypes::ERROR, NodeTypes::outputsOf($this->asking()));
        $this->assertContains(NodeTypes::ERROR, NodeTypes::waysOutOf($this->asking()));
        $this->assertNotContains(NodeTypes::ERROR, NodeTypes::waysOutOf($this->asking('call', [])));
    }

    public function test_a_step_with_a_path_is_laid_out_as_tall_as_the_page_draws_it()
    {
        $plain = $this->asking('plain', ['onError' => 'stop']);
        $branch = $this->asking('branch');

        $this->assertSame(54.0, Layout::heightOf($plain));
        // Two ways out: 30 each and 16, as StepNode.vue makes room for them
        $this->assertSame(76.0, Layout::heightOf($branch));
    }

    public function test_an_assistant_sets_a_path_joins_it_and_lets_it_go()
    {
        $user = User::factory()->create();
        $workflow = Workflow::factory()->for($user)->steps([$this->start(), $this->asking('call', ['retries' => 0])], [$this->edge('start', 'call')])->create();

        UserServer::actingAs($user)->tool(UpdateWorkflow::class, [
            'ref_id' => $workflow->ref_id,
            'change' => [['key' => 'call', 'on_error' => 'branch']],
            'add' => [
                ['type' => 'output.log', 'key' => 'told', 'after' => 'call', 'way' => 'on-error', 'settings' => ['message' => '{{ input.message }}']],
                ['type' => 'output.log', 'key' => 'next', 'settings' => ['message' => 'on']],
            ],
            // No way named: its usual one
            'join' => [['from' => 'call', 'to' => 'next']],
        ])->assertOk();

        UserServer::actingAs($user)->tool(GetWorkflow::class, ['ref_id' => $workflow->ref_id])
            ->assertOk()
            ->assertStructuredContent(fn (AssertableJson $json) => $json
                ->where('steps.1.on_error', 'branch')
                ->where('joins', fn ($joins) => collect($joins)->contains(['from' => 'call', 'way' => 'on-error', 'to' => 'told'])
                    && collect($joins)->contains(['from' => 'call', 'way' => 'out', 'to' => 'next']))
                ->where('problems', [])
                ->etc());

        // A way a step doesn't have is refused, naming the ones it does
        UserServer::actingAs($user)->tool(UpdateWorkflow::class, [
            'ref_id' => $workflow->ref_id,
            'change' => [['key' => 'next', 'on_error' => 'continue']],
            'join' => [['from' => 'next', 'way' => 'on-error', 'to' => 'told']],
        ])->assertHasErrors(['no way out called "on-error"']);

        // Set back: what was joined to it is let go, as a Switch's way
        UserServer::actingAs($user)->tool(UpdateWorkflow::class, [
            'ref_id' => $workflow->ref_id,
            'change' => [['key' => 'call', 'on_error' => 'stop']],
        ])->assertOk();

        $handles = array_column($workflow->fresh()->draft()['edges'], 'sourceHandle');
        $this->assertNotContains(NodeTypes::ERROR, $handles);
        $this->assertSame('stop', collect($workflow->fresh()->draft()['nodes'])->firstWhere('key', 'call')['onError']);
    }

    public function test_the_published_run_says_which_way_it_went_to_the_page_and_an_assistant()
    {
        $user = User::factory()->create();
        $this->answer = 400;
        $run = $this->branching($user);

        $seen = $this->actingAs($user)->getJson(route('workflow-runs.show', $run))->assertOk()->json('run');
        $step = collect($seen['steps'])->firstWhere('node_key', 'call');

        $this->assertSame('published', $seen['version']['kind']);
        $this->assertSame('on-error', $step['handle']);
        $this->assertStringContainsString('answered 400', $step['error']['message']);
        $this->assertSame('skipped', collect($seen['steps'])->firstWhere('node_key', 'next')['status']);
        $this->assertSame('warning', $seen['logs'][0]['level']);

        UserServer::actingAs($user)->tool(GetWorkflowRun::class, ['run' => $run->ref_id])
            ->assertOk()
            ->assertStructuredContent(fn (AssertableJson $json) => $json
                ->where('status', 'succeeded')
                ->where('version', 1)
                ->where('steps.1.key', 'call')
                ->where('steps.1.way', 'on-error')
                ->where('steps.1.error', fn ($error) => str_contains($error, 'answered 400'))
                ->where('steps.2.status', 'skipped')
                ->etc());
    }

    // --- telling of it ---

    /**
     * hook → call → next, with call's error path → told: published, and
     * started by its webhook, so no one is watching it.
     *
     * @param  array<string, mixed>  $call
     */
    private function byItself(User $user, array $call): WorkflowRun
    {
        $workflow = Workflow::factory()->for($user)->steps([
            $this->node('hook', 'trigger.webhook', ['token' => str_repeat('a', 32)]),
            $this->asking('call', $call),
            $this->node('next', 'output.log', ['message' => 'went on']),
            $this->node('told', 'output.log', ['message' => 'told']),
        ], [
            $this->edge('hook', 'call'),
            $this->edge('call', 'next'),
            $this->edge('call', 'told', NodeTypes::ERROR),
        ])->create();

        return $this->fire($workflow, $workflow->freeze(WorkflowVersion::PUBLISHED, $user));
    }

    private function fire(Workflow $workflow, WorkflowVersion $version): WorkflowRun
    {
        $run = Engine::start($workflow, $version, null, 'webhook', 'hook', ['service' => 'webhook', 'body' => []]);
        $this->work();

        return $run->fresh();
    }

    /**
     * @return Collection<int, ChatMessage>
     */
    private function alertsOf(User $user): Collection
    {
        return ChatMessage::whereIn('chat_room_id', $user->chatRooms()->where('external_key', Alerts::ROOM_KEY)->select('id'))->get();
    }

    public function test_taking_the_path_tells_no_one_unless_the_step_says_to()
    {
        $user = User::factory()->create();
        $this->answer = 400;
        $run = $this->byItself($user, ['onError' => 'branch', 'retries' => 0]);

        $this->assertSame(RunStatus::Succeeded, $run->status);
        $this->assertSame(NodeTypes::ERROR, $this->step($run, 'call')->handle);
        $this->assertCount(0, $this->alertsOf($user));
        $this->assertNull($run->alerted_at);
    }

    public function test_a_step_set_to_tell_sends_the_owner_one_alert_as_a_failed_run_does()
    {
        $user = User::factory()->create();
        $this->answer = 400;
        $run = $this->byItself($user, ['onError' => 'branch', 'retries' => 0, 'errorAlert' => true]);

        $this->assertSame(RunStatus::Succeeded, $run->status, 'the run still counts as succeeded');
        $this->assertNull($run->error);
        $this->assertSame(NodeStatus::Skipped, $this->step($run, 'next')->status);
        $this->assertSame(NodeStatus::Succeeded, $this->step($run, 'told')->status);

        $said = $this->alertsOf($user);
        $this->assertCount(1, $said);
        $this->assertSame('Workflow alerts', $said[0]->room->title);
        $this->assertSame(ChatMessage::WORKFLOW, $said[0]->role);
        $this->assertStringStartsWith("“{$run->workflow->title}”: “HTTP request” failed, so the run took its error path: ", $said[0]->content);
        $this->assertStringContainsString('answered 400', $said[0]->content);
        $this->assertSame(['workflow' => $run->workflow->ref_id, 'name' => 'Workflow alerts', 'run' => $run->ref_id, 'alert' => 'error_path'], $said[0]->meta);
        // Not marked as told of: were it to fail later on, that is told too
        $this->assertNull($run->alerted_at);
    }

    public function test_a_step_set_to_tell_says_nothing_when_it_works()
    {
        $user = User::factory()->create();
        $run = $this->byItself($user, ['onError' => 'branch', 'retries' => 0, 'errorAlert' => true]);

        $this->assertSame(RunStatus::Succeeded, $run->status);
        $this->assertSame('out', $this->step($run, 'call')->handle);
        $this->assertCount(0, $this->alertsOf($user));
    }

    public function test_it_is_told_as_a_failed_run_is_not_of_a_run_by_hand_nor_again_and_again()
    {
        $user = User::factory()->create();
        $this->answer = 400;

        // Run by hand: the one who pressed Run is watching
        $this->branching($user, ['onError' => 'branch', 'retries' => 0, 'errorAlert' => true]);
        $this->assertCount(0, $this->alertsOf($user));

        // The same step taking its path again within the half hour is told once
        $first = $this->byItself($user, ['onError' => 'branch', 'retries' => 0, 'errorAlert' => true]);
        $this->fire($first->workflow, $first->version);
        $this->assertCount(1, $this->alertsOf($user));
    }

    public function test_a_run_of_a_version_kept_before_the_choice_takes_its_path_and_tells_no_one()
    {
        $user = User::factory()->create();
        $workflow = Workflow::factory()->for($user)->create();
        // As frozen before there was the choice: raw, no errorAlert anywhere
        $version = $workflow->versions()->create([
            'number' => 1,
            'kind' => WorkflowVersion::PUBLISHED,
            'revision' => 0,
            'schema_version' => 1,
            'definition' => ['schemaVersion' => 1, 'nodes' => [
                ['id' => 'hook', 'key' => 'hook', 'type' => 'trigger.webhook', 'nodeVersion' => 1, 'label' => 'Hook', 'position' => ['x' => 0, 'y' => 0], 'config' => ['token' => str_repeat('a', 32)], 'onError' => 'stop'],
                ['id' => 'call', 'key' => 'call', 'type' => 'http.request', 'nodeVersion' => 1, 'label' => 'Call', 'position' => ['x' => 0, 'y' => 0], 'config' => ['method' => 'GET', 'url' => 'https://93.184.215.14/call'], 'onError' => 'branch', 'retries' => 0],
                ['id' => 'told', 'key' => 'told', 'type' => 'output.log', 'nodeVersion' => 1, 'label' => 'Told', 'position' => ['x' => 0, 'y' => 0], 'config' => ['message' => 'told'], 'onError' => 'stop'],
            ], 'edges' => [
                ['id' => 'e1', 'source' => 'hook', 'sourceHandle' => 'out', 'target' => 'call', 'targetHandle' => 'in'],
                ['id' => 'e2', 'source' => 'call', 'sourceHandle' => NodeTypes::ERROR, 'target' => 'told', 'targetHandle' => 'in'],
            ], 'settings' => []],
            'created_by' => $user->id,
        ]);
        $this->answer = 400;

        $run = $this->fire($workflow, $version);

        $this->assertSame(RunStatus::Succeeded, $run->status);
        $this->assertSame(NodeTypes::ERROR, $this->step($run, 'call')->handle);
        $this->assertSame(NodeStatus::Succeeded, $this->step($run, 'told')->status);
        $this->assertCount(0, $this->alertsOf($user));
    }

    public function test_the_choice_is_kept_only_on_a_step_with_a_path_and_goes_into_what_is_published()
    {
        $kept = fn (array $more) => Definition::normalize(['nodes' => [$this->asking('call', $more)], 'edges' => []])['nodes'][0];

        $this->assertTrue($kept(['onError' => 'branch', 'errorAlert' => true])['errorAlert']);
        $this->assertArrayNotHasKey('errorAlert', $kept(['onError' => 'branch']));
        $this->assertArrayNotHasKey('errorAlert', $kept(['onError' => 'branch', 'errorAlert' => false]));
        $this->assertArrayNotHasKey('errorAlert', $kept(['onError' => 'branch', 'errorAlert' => 'yes']));
        $this->assertArrayNotHasKey('errorAlert', $kept(['onError' => 'continue', 'errorAlert' => true]));
        $this->assertArrayNotHasKey('errorAlert', $kept(['onError' => 'stop', 'errorAlert' => true]));

        $user = User::factory()->create();
        $workflow = Workflow::factory()->for($user)->steps([
            $this->start(),
            $this->asking('call', ['onError' => 'branch', 'errorAlert' => true]),
            $this->node('told', 'output.log', ['message' => 'told']),
        ], [$this->edge('start', 'call'), $this->edge('call', 'told', NodeTypes::ERROR)])->create();

        $published = $workflow->freeze(WorkflowVersion::PUBLISHED, $user)->fresh();
        $this->assertTrue(collect($published->definition['nodes'])->firstWhere('key', 'call')['errorAlert']);
    }

    public function test_an_assistant_turns_the_alert_on_reads_it_and_loses_it_with_the_path()
    {
        $user = User::factory()->create();
        $workflow = Workflow::factory()->for($user)->steps([$this->start(), $this->asking('call', ['retries' => 0])], [$this->edge('start', 'call')])->create();
        $call = fn () => collect($workflow->fresh()->draft()['nodes'])->firstWhere('key', 'call');

        UserServer::actingAs($user)->tool(UpdateWorkflow::class, [
            'ref_id' => $workflow->ref_id,
            'change' => [['key' => 'call', 'on_error' => 'branch', 'error_alert' => true]],
            'add' => [['type' => 'output.log', 'key' => 'told', 'after' => 'call', 'way' => 'on-error', 'on_error' => 'branch', 'error_alert' => true, 'settings' => ['message' => 'told']]],
        ])->assertOk();

        $this->assertTrue($call()['errorAlert']);
        $this->assertTrue(collect($workflow->fresh()->draft()['nodes'])->firstWhere('key', 'told')['errorAlert'], 'as a step is added');

        UserServer::actingAs($user)->tool(GetWorkflow::class, ['ref_id' => $workflow->ref_id])
            ->assertOk()
            ->assertStructuredContent(fn (AssertableJson $json) => $json
                ->where('steps.1.on_error', 'branch')
                ->where('steps.1.error_alert', true)
                ->missing('steps.0.error_alert')
                ->etc());

        // Off again
        UserServer::actingAs($user)->tool(UpdateWorkflow::class, [
            'ref_id' => $workflow->ref_id,
            'change' => [['key' => 'call', 'error_alert' => false]],
        ])->assertOk();
        $this->assertArrayNotHasKey('errorAlert', $call());
        $this->assertSame('branch', $call()['onError']);

        // Away from "branch", it goes with the path
        UserServer::actingAs($user)->tool(UpdateWorkflow::class, [
            'ref_id' => $workflow->ref_id,
            'change' => [['key' => 'call', 'error_alert' => true]],
        ])->assertOk();
        UserServer::actingAs($user)->tool(UpdateWorkflow::class, [
            'ref_id' => $workflow->ref_id,
            'change' => [['key' => 'call', 'on_error' => 'stop']],
        ])->assertOk();
        $this->assertArrayNotHasKey('errorAlert', $call());
    }
}
