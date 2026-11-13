<?php

namespace Tests\Feature;

use App\Models\User;
use App\Models\Workflow\Workflow;
use App\Models\Workflow\WorkflowNodeRun;
use App\Models\Workflow\WorkflowRun;
use App\Models\Workflow\WorkflowVersion;
use App\Support\Workflow\Definition;
use App\Support\Workflow\Engine;
use App\Support\Workflow\NodeStatus;
use App\Support\Workflow\NodeTypes;
use App\Support\Workflow\RunLimits;
use App\Support\Workflow\RunStatus;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\Client\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Http;
use Tests\TestCase;

/**
 * Steps a run may run at once (#163): a ready step past that many waits its
 * turn -- held, not failed -- and goes when one of those going is done. A
 * step trying again later, or waiting, holds no place. Calls are faked and
 * counted; the queue is worked a job at a time, as several workers would
 * take them.
 */
class WorkflowStepsAtOnceTest extends TestCase
{
    use RefreshDatabase;

    /** @var array<string, int> */
    private array $calls = [];

    /** How /flaky answers. */
    private int $flaky = 200;

    protected function setUp(): void
    {
        parent::setUp();

        config(['queue.default' => 'database']);

        Http::fake(function (Request $request) {
            $path = (string) parse_url($request->url(), PHP_URL_PATH);
            $this->calls[$path] = ($this->calls[$path] ?? 0) + 1;

            return Http::response(['ok' => $path], $path === '/flaky' ? $this->flaky : 200);
        });
    }

    private function node(string $key, string $type, array $config = [], array $more = []): array
    {
        return ['id' => $key, 'key' => $key, 'type' => $type, 'position' => ['x' => 0, 'y' => 0], 'config' => $config, ...$more];
    }

    private function asking(string $key, array $more = ['retries' => 0]): array
    {
        return $this->node($key, 'http.request', ['method' => 'POST', 'url' => "https://93.184.215.14/{$key}"], $more);
    }

    private function edge(string $from, string $to, string $handle = 'out'): array
    {
        return ['id' => "{$from}.{$handle}.{$to}", 'source' => $from, 'sourceHandle' => $handle, 'target' => $to];
    }

    /** start → each of $calls at once, each then → its own log; with these limits */
    private function fanOut(array $calls, array $limits, array $more = []): WorkflowRun
    {
        $user = User::factory()->create();
        $nodes = [$this->node('start', 'trigger.manual', ['payload' => '{}'])];
        $edges = [];

        foreach ($calls as $key => $call) {
            $nodes[] = $call;
            $edges[] = $this->edge('start', $key);
        }

        $workflow = Workflow::factory()->for($user)->create(['definition' => Definition::normalize([
            'nodes' => [...$nodes, ...$more['nodes'] ?? []],
            'edges' => [...$edges, ...$more['edges'] ?? []],
            'settings' => $limits === [] ? [] : ['limits' => $limits],
        ])]);

        return Engine::start($workflow, $workflow->freeze(WorkflowVersion::TEST, $user), $user);
    }

    /** The run's steps queued or running now. */
    private function going(WorkflowRun $run): int
    {
        return $run->steps()->whereIn('status', [NodeStatus::Queued->value, NodeStatus::Running->value])->count();
    }

    /** One job off the queue, as one worker would take it. */
    private function workOne(): void
    {
        $this->artisan('queue:work', ['--once' => true, '--sleep' => 0, '--memory' => 4096])->assertSuccessful();
    }

    private function step(WorkflowRun $run, string $key): WorkflowNodeRun
    {
        return $run->steps()->where('node_key', $key)->sole();
    }

    public function test_a_ready_step_past_the_most_waits_its_turn_and_goes_when_one_is_done()
    {
        $run = $this->fanOut(['a' => $this->asking('a'), 'b' => $this->asking('b'), 'c' => $this->asking('c'), 'd' => $this->asking('d')], ['at_once' => 2]);

        // The trigger, then two of the four go; the other two wait their turn, not failed
        $this->workOne();
        $this->assertSame(2, $this->going($run));
        $held = $run->steps()->where('status', NodeStatus::Pending->value)->pluck('waiting_for', 'node_key')->all();
        $this->assertSame(['turn', 'turn'], array_values($held));
        $this->assertSame(2, DB::table('jobs')->count(), 'only those going have a job');

        // Each worker's job done lets one more go, never more than two at once
        while (DB::table('jobs')->count() > 0) {
            $this->workOne();
            $this->assertLessThanOrEqual(2, $this->going($run));
        }

        $run->refresh();
        $this->assertSame(RunStatus::Succeeded, $run->status);
        $this->assertSame(['/a' => 1, '/b' => 1, '/c' => 1, '/d' => 1], collect($this->calls)->sortKeys()->all());
        // Gone, a step no longer says it waited its turn
        $this->assertSame(0, $run->steps()->whereNotNull('waiting_for')->count());
    }

    public function test_none_set_lets_every_ready_step_go_at_once_as_before()
    {
        $this->assertNull(RunLimits::of(['settings' => []])['at_once']);
        $run = $this->fanOut(['a' => $this->asking('a'), 'b' => $this->asking('b'), 'c' => $this->asking('c')], []);

        $this->workOne();
        $this->assertSame(3, $this->going($run));
        $this->assertSame(0, $run->steps()->whereNotNull('waiting_for')->count());
    }

    public function test_a_step_trying_again_holds_no_place_and_its_error_path_still_runs()
    {
        $this->flaky = 503;
        // One at a time: flaky tries twice then takes its error path to "told"; b and c wait their turn meanwhile
        $run = $this->fanOut(
            ['flaky' => $this->asking('flaky', ['retries' => 1, 'retryWait' => 30, 'onError' => 'branch']), 'b' => $this->asking('b'), 'c' => $this->asking('c')],
            ['at_once' => 1],
            [
                'nodes' => [$this->node('told', 'output.log', ['message' => 'flaky failed: {{ input.message }}'])],
                'edges' => [$this->edge('flaky', 'told', NodeTypes::ERROR)],
            ],
        );

        // The trigger, then one goes
        $this->workOne();
        $this->assertSame(1, $this->going($run));

        // Worked as far as the jobs go: flaky waits to try again, holding no place, so b and c have gone
        while (DB::table('jobs')->where('available_at', '<=', now()->getTimestamp())->count() > 0) {
            $this->workOne();
            $this->assertLessThanOrEqual(1, $this->going($run));
        }

        $this->assertSame(NodeStatus::RetryWait, $this->step($run, 'flaky')->status);
        $this->assertSame(NodeStatus::Succeeded, $this->step($run, 'b')->status);
        $this->assertSame(NodeStatus::Succeeded, $this->step($run, 'c')->status);

        // Its second try fails too: down its error path, which goes in its turn
        $this->travel(31)->seconds();
        $this->work();

        $run->refresh();
        $this->assertSame(RunStatus::Succeeded, $run->status);
        $this->assertSame(2, $this->calls['/flaky']);
        $this->assertSame(NodeTypes::ERROR, $this->step($run, 'flaky')->handle);
        $this->assertSame(NodeStatus::Succeeded, $this->step($run, 'told')->status);
    }

    public function test_a_failing_step_ends_the_run_and_what_waited_its_turn_with_it()
    {
        $this->flaky = 400;
        $run = $this->fanOut(['flaky' => $this->asking('flaky'), 'b' => $this->asking('b')], ['at_once' => 1]);

        $this->work();

        $run->refresh();
        $this->assertSame(RunStatus::Failed, $run->status);
        $this->assertSame('node_failed', $run->reason);
        // Whichever went first, nothing is left waiting for a turn that won't come
        $this->assertSame(0, $run->steps()->whereIn('status', [NodeStatus::Pending->value, NodeStatus::Queued->value])->count());
    }

    public function test_the_run_panel_is_told_how_many_go_at_once()
    {
        $run = $this->fanOut(['a' => $this->asking('a'), 'b' => $this->asking('b')], ['at_once' => 1]);
        $this->workOne();

        $this->actingAs($run->workflow->owner())->getJson(route('workflow-runs.show', $run))
            ->assertOk()
            ->assertJsonPath('run.at_once', 1)
            ->assertJsonFragment(['waiting_for' => 'turn', 'status' => 'pending']);
    }
}
