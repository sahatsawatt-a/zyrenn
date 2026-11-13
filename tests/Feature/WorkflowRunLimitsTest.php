<?php

namespace Tests\Feature;

use App\Mcp\Servers\UserServer;
use App\Mcp\Tools\Workflows\GetWorkflow;
use App\Mcp\Tools\Workflows\UpdateWorkflow;
use App\Models\AppSetting;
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
use Illuminate\Testing\Fluent\AssertableJson;
use Tests\TestCase;

/**
 * A run's limits (#161): a workflow sets its own (settings.limits), within
 * the most an admin allows everyone; one that sets none runs exactly as runs
 * always have. A run that reaches one ends as budget_exceeded, saying which.
 */
class WorkflowRunLimitsTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();

        config(['queue.default' => 'database']);
    }

    private function node(string $key, string $type, array $config = []): array
    {
        return ['id' => $key, 'key' => $key, 'type' => $type, 'position' => ['x' => 0, 'y' => 0], 'config' => $config];
    }

    /** start → then, each its own config, with these limits */
    private function workflow(User $user, array $limits, array $then, string $payload = '{}'): Workflow
    {
        return Workflow::factory()->for($user)->create(['definition' => Definition::normalize([
            'nodes' => [$this->node('start', 'trigger.manual', ['payload' => $payload]), $then],
            'edges' => [['id' => 'start.out.then', 'source' => 'start', 'sourceHandle' => 'out', 'target' => $then['id']]],
            'settings' => $limits === [] ? [] : ['limits' => $limits],
        ])]);
    }

    private function startRun(Workflow $workflow, User $user): WorkflowRun
    {
        return Engine::start($workflow, $workflow->freeze(WorkflowVersion::TEST, $user), $user);
    }

    public function test_a_workflow_that_sets_none_runs_as_runs_always_have()
    {
        $user = User::factory()->create();
        $workflow = $this->workflow($user, [], $this->node('then', 'output.log', ['message' => 'hi']));

        // No settings at all are kept for it, as before
        $this->assertSame([], $workflow->definition['settings']);
        $this->assertSame(['steps' => 1000, 'minutes' => null, 'kb' => 256, 'depth' => 5, 'tokens' => null, 'at_once' => null], RunLimits::of($workflow->definition));

        $run = $this->startRun($workflow, $user);
        $this->work();

        $this->assertSame(1000, $run->fresh()->max_executed_steps);
        $this->assertSame(RunStatus::Succeeded, $run->fresh()->status);
    }

    public function test_its_own_limits_are_kept_whole_and_within_the_ceilings_and_the_admins_most()
    {
        $kept = Definition::normalize([
            'nodes' => [$this->node('start', 'trigger.manual')],
            'edges' => [],
            'settings' => ['limits' => ['steps' => '50', 'minutes' => 999999, 'kb' => 0, 'depth' => 'deep', 'other' => 3]],
        ]);

        // Numbers only, the floor and the ceiling held; what isn't a limit dropped
        $this->assertSame(['steps' => 50, 'minutes' => RunLimits::CEILING['minutes'], 'kb' => 1], $kept['settings']['limits']);

        // Above the most allowed everyone: the most; an admin lowering it lowers it
        $this->assertSame(10080, RunLimits::of($kept)['minutes']);
        RunLimits::setMost(['steps' => 20, 'minutes' => 30, 'kb' => 256, 'depth' => 5]);
        $this->assertSame(['steps' => 20, 'minutes' => 30, 'kb' => 1, 'depth' => 5, 'tokens' => null, 'at_once' => null], RunLimits::of($kept));

        // An admin's minutes are given to workflows that set none, too
        $this->assertSame(30, RunLimits::of(['settings' => []])['minutes']);
    }

    public function test_a_run_stops_at_its_workflows_steps_and_says_which_limit()
    {
        $user = User::factory()->create();
        $workflow = $this->workflow($user, ['steps' => 1], $this->node('then', 'output.log', ['message' => 'never']));

        $run = $this->startRun($workflow, $user);
        $this->work();

        $run->refresh();
        $this->assertSame(1, $run->max_executed_steps);
        $this->assertSame(RunStatus::Failed, $run->status);
        $this->assertSame('budget_exceeded', $run->reason);
        $this->assertSame("The run began 1 step, the most it may: raise it under the workflow's Limits.", $run->error);
        $this->assertSame(0, $run->logs()->count());
    }

    public function test_a_step_giving_out_more_than_its_workflow_allows_fails()
    {
        $user = User::factory()->create();
        // Its trigger hands on its payload: two KB of it
        $workflow = $this->workflow($user, ['kb' => 1], $this->node('then', 'output.log', ['message' => 'big']), json_encode(['text' => str_repeat('a', 2048)]));

        $run = $this->startRun($workflow, $user);
        $this->work();

        $step = $run->steps()->where('node_key', 'start')->sole();
        $this->assertSame(NodeStatus::Failed, $step->status);
        $this->assertStringContainsString('a step of this workflow can give out at most 1 KB (its Limits)', json_encode($step->error));
        $this->assertSame(RunStatus::Failed, $run->fresh()->status);
    }

    public function test_a_run_that_goes_on_past_its_minutes_stops_even_while_it_waits()
    {
        $user = User::factory()->create();
        $workflow = $this->workflow($user, ['minutes' => 2], $this->node('then', 'logic.delay', ['amount' => '10', 'unit' => 'minutes']));

        $run = $this->startRun($workflow, $user);
        $this->work();
        $this->assertSame(RunStatus::Waiting, $run->fresh()->status);

        // Not yet
        $this->travel(1)->minutes();
        $this->assertSame(0, Engine::recover()['overtime']);

        $this->travel(2)->minutes();
        $this->assertSame(1, Engine::recover()['overtime']);

        $run->refresh();
        $this->assertSame(RunStatus::Failed, $run->status);
        $this->assertSame('budget_exceeded', $run->reason);
        $this->assertSame("The run went on longer than 2 minutes, the most it may: raise it under the workflow's Limits.", $run->error);
        $this->assertSame(NodeStatus::Cancelled, $run->steps()->where('node_key', 'then')->sole()->status);
    }

    public function test_a_step_begun_after_its_runs_minutes_ends_the_run()
    {
        $user = User::factory()->create();
        $workflow = $this->workflow($user, ['minutes' => 60], $this->node('then', 'output.log', ['message' => 'late']));

        $run = $this->startRun($workflow, $user);
        // Begun two hours ago, as if the workers had been gone since
        $run->forceFill(['started_at' => now()->subHours(2)])->save();
        $this->work();

        $run->refresh();
        $this->assertSame('budget_exceeded', $run->reason);
        $this->assertSame("The run went on longer than 1 hour, the most it may: raise it under the workflow's Limits.", $run->error);
    }

    public function test_admins_set_the_most_and_no_one_else_can()
    {
        $user = User::factory()->create();
        $admin = User::factory()->create();
        $admin->forceFill(['is_admin' => true])->save();
        $most = ['steps' => 3000, 'minutes' => null, 'kb' => 512, 'depth' => 3, 'tokens' => null, 'at_once' => null];

        $this->actingAs($user)->patch(route('admin.code.limits'), $most)->assertForbidden();
        $this->actingAs($admin)->patch(route('admin.code.limits'), [...$most, 'kb' => 99999])->assertSessionHasErrors('kb');
        $this->actingAs($admin)->patch(route('admin.code.limits'), $most)->assertSessionHasNoErrors();

        $this->assertSame($most, RunLimits::most());
        $this->assertSame($most, AppSetting::read('workflows.limits'));

        $this->actingAs($admin)->get(route('admin.code.page'))
            ->assertInertia(fn ($page) => $page->where('runLimits.most', $most)->where('runLimits.ceiling', RunLimits::CEILING));

        // The editor is told what a run is given and the most it may set
        $workflow = Workflow::factory()->for($user)->create();
        $this->actingAs($user)->get(route('workflows.show', $workflow))
            ->assertInertia(fn ($page) => $page->where('runLimits.default.steps', 1000)->where('runLimits.most.kb', 512));
    }

    public function test_an_assistant_sets_limits_whole_reads_what_runs_are_given_and_keeps_the_values()
    {
        $user = User::factory()->create();
        $workflow = Workflow::factory()->for($user)->create(['definition' => Definition::normalize([
            'nodes' => [$this->node('start', 'trigger.manual')],
            'edges' => [],
            'settings' => ['env' => [['name' => 'api', 'test' => '', 'live' => 'x']]],
        ])]);
        RunLimits::setMost(['steps' => 5000, 'minutes' => null, 'kb' => 256, 'depth' => 5]);

        UserServer::actingAs($user)->tool(UpdateWorkflow::class, ['ref_id' => $workflow->ref_id, 'limits' => ['steps' => 50, 'kb' => 999, 'minutes' => null]])->assertOk();
        $settings = $workflow->fresh()->draft()['settings'];
        $this->assertSame(['steps' => 50, 'kb' => 999], $settings['limits']);
        $this->assertSame('api', $settings['env'][0]['name']);

        // What runs are given: the KB held to the most allowed
        UserServer::actingAs($user)->tool(GetWorkflow::class, ['ref_id' => $workflow->ref_id])
            ->assertOk()
            ->assertStructuredContent(fn (AssertableJson $json) => $json->where('limits.steps', 50)->where('runs_given.kb', 256)->where('runs_given.minutes', null)->etc());

        // Values set alone leave the limits; limits null takes them away and leaves the values
        UserServer::actingAs($user)->tool(UpdateWorkflow::class, ['ref_id' => $workflow->ref_id, 'env' => [['name' => 'team', 'live' => 'Sales']]])->assertOk();
        $this->assertSame(50, $workflow->fresh()->draft()['settings']['limits']['steps']);
        UserServer::actingAs($user)->tool(UpdateWorkflow::class, ['ref_id' => $workflow->ref_id, 'limits' => null])->assertOk();
        $this->assertSame(['env' => [['name' => 'team', 'test' => '', 'live' => 'Sales']]], $workflow->fresh()->draft()['settings']);
    }
}
