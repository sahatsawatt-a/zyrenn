<?php

namespace Tests\Feature;

use App\Models\User;
use App\Models\Workflow\Workflow;
use App\Models\Workflow\WorkflowRun;
use App\Models\Workflow\WorkflowRunLog;
use App\Models\Workflow\WorkflowVersion;
use App\Support\Workflow\Engine;
use App\Support\Workflow\NodeStatus;
use App\Support\Workflow\RunStatus;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\Client\Request;
use Illuminate\Support\Facades\Http;
use Tests\TestCase;

/**
 * One step run alone (#159), on what the steps before it gave in a run
 * chosen in its Test data: only it runs, nothing before it is done again and
 * nothing after it runs; one that sends something outside asks first. Every
 * call to the outside is faked and counted.
 */
class WorkflowStepRunTest extends TestCase
{
    use RefreshDatabase;

    /** @var array<string, int> each address called, how often */
    private array $calls = [];

    protected function setUp(): void
    {
        parent::setUp();

        config(['queue.default' => 'database']);

        Http::fake(function (Request $request) {
            $path = (string) parse_url($request->url(), PHP_URL_PATH);
            $this->calls[$path] = ($this->calls[$path] ?? 0) + 1;

            return Http::response(['ok' => "{$path} {$this->calls[$path]}"]);
        });
    }

    private function node(string $key, string $type, array $config = [], array $more = []): array
    {
        return ['id' => $key, 'key' => $key, 'label' => ucfirst($key), 'type' => $type, 'position' => ['x' => 0, 'y' => 0], 'config' => $config, ...$more];
    }

    private function edge(string $from, string $to): array
    {
        return ['id' => "{$from}.out.{$to}", 'source' => $from, 'sourceHandle' => 'out', 'target' => $to];
    }

    /**
     * start → send (goes out) → done (reads what send gave) → after (goes out).
     *
     * @return array{Workflow, User, WorkflowRun}
     */
    private function ranOnce(): array
    {
        $user = User::factory()->create();
        $workflow = Workflow::factory()->for($user)->steps([
            $this->node('start', 'trigger.manual', ['payload' => '{"name": "Ada"}']),
            $this->node('send', 'http.request', ['method' => 'POST', 'url' => 'https://93.184.215.14/send'], ['retries' => 0]),
            $this->node('done', 'output.log', ['message' => '{{ trigger.name }} got {{ node("send").body.ok }}']),
            $this->node('after', 'http.request', ['method' => 'POST', 'url' => 'https://93.184.215.14/after'], ['retries' => 0]),
        ], [$this->edge('start', 'send'), $this->edge('send', 'done'), $this->edge('done', 'after')])->create();

        $run = Engine::start($workflow, $workflow->freeze(WorkflowVersion::TEST, $user), $user);
        $this->work();
        $this->assertSame(RunStatus::Succeeded, $run->fresh()->status);
        $this->assertSame(['/send' => 1, '/after' => 1], $this->calls);

        return [$workflow->fresh(), $user, $run->fresh()];
    }

    private function runStep(User $user, Workflow $workflow, WorkflowRun $from, string $node, bool $confirmed = false)
    {
        return $this->actingAs($user)->postJson(route('workflows.runs.step', $workflow), [
            'revision' => $workflow->revision,
            'node' => $node,
            'from' => $from->ref_id,
            'confirmed' => $confirmed,
        ]);
    }

    public function test_a_step_runs_alone_on_what_the_steps_before_it_gave()
    {
        [$workflow, $user, $from] = $this->ranOnce();

        $ref = $this->runStep($user, $workflow, $from, 'done')->assertCreated()->json('run.ref_id');
        $this->work();

        $run = WorkflowRun::where('ref_id', $ref)->sole();
        $steps = $run->steps()->get()->keyBy('node_key');

        $this->assertSame(RunStatus::Succeeded, $run->status);
        $this->assertSame(Engine::ALONE, $run->trigger);
        $this->assertSame($from->id, $run->origin_run_id);
        $this->assertSame(WorkflowVersion::TEST, $run->version->kind);

        // It read what send gave the first time; send wasn't done again, nor what follows
        $this->assertSame(NodeStatus::Succeeded, $steps['done']->status);
        $this->assertTrue(WorkflowRunLog::where('workflow_run_id', $run->id)->where('message', 'like', '%Ada got /send 1%')->exists());
        $this->assertSame(NodeStatus::Succeeded, $steps['send']->status);
        $this->assertEquals($from->steps()->where('node_key', 'send')->value('output'), $steps['send']->output);
        $this->assertSame(NodeStatus::Skipped, $steps['after']->status);
        $this->assertSame(['/send' => 1, '/after' => 1], $this->calls);

        // The run panel says which steps came from the run it read from
        $kept = collect($this->actingAs($user)->getJson(route('workflow-runs.show', $run))->json('run.steps'))->pluck('kept', 'node_key');
        $this->assertTrue($kept['send']);
        $this->assertFalse($kept['done']);
    }

    public function test_a_step_that_sends_something_out_asks_first_and_then_runs_once_and_nothing_after_it()
    {
        [$workflow, $user, $from] = $this->ranOnce();

        $this->runStep($user, $workflow, $from, 'send')
            ->assertStatus(409)
            ->assertJsonPath('confirm', true)
            ->assertJsonPath('message', '"Send" sends or changes something outside Zyrenn, for real. Run it?');
        $this->assertSame(1, WorkflowRun::count());

        $this->runStep($user, $workflow, $from, 'send', confirmed: true)->assertCreated();
        $this->work();

        // Sent once more, and the steps after it never ran
        $this->assertSame(['/send' => 2, '/after' => 1], $this->calls);
        $run = WorkflowRun::latest('id')->first();
        $this->assertSame(RunStatus::Succeeded, $run->status);
        $this->assertSame(NodeStatus::Skipped, $run->steps()->where('node_key', 'done')->value('status'));
    }

    public function test_what_can_not_be_run_alone_says_why()
    {
        [$workflow, $user, $from] = $this->ranOnce();

        $this->runStep($user, $workflow, $from, 'start')->assertStatus(422)->assertJsonPath('message', 'A trigger starts a run: run the workflow to try it.');
        $this->runStep($user, $workflow, $from, 'nowhere')->assertStatus(422);
        $this->actingAs($user)->postJson(route('workflows.runs.step', $workflow), [
            'revision' => $workflow->revision, 'node' => 'done', 'from' => 'zzzzzzzzzz',
        ])->assertStatus(422)->assertJsonPath('message', 'That run is no longer kept: pick another in Test data.');
        $this->actingAs($user)->postJson(route('workflows.runs.step', $workflow), [
            'revision' => $workflow->revision + 1, 'node' => 'done', 'from' => $from->ref_id,
        ])->assertStatus(409);

        // Only someone who may change the workflow
        $this->runStep(User::factory()->create(), $workflow, $from, 'done')->assertForbidden();
        $this->assertSame(1, WorkflowRun::count());
    }
}
