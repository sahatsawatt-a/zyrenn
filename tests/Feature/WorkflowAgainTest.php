<?php

namespace Tests\Feature;

use App\Mcp\Servers\UserServer;
use App\Mcp\Tools\Workflows\RunWorkflowAgain;
use App\Models\Connection;
use App\Models\Project;
use App\Models\User;
use App\Models\Workflow\InboundEvent;
use App\Models\Workflow\Workflow;
use App\Models\Workflow\WorkflowNodeRun;
use App\Models\Workflow\WorkflowRun;
use App\Models\Workflow\WorkflowVersion;
use App\Support\Workflow\Again;
use App\Support\Workflow\Engine;
use App\Support\Workflow\NodeStatus;
use App\Support\Workflow\RunStatus;
use DomainException;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\Client\Request;
use Illuminate\Support\Facades\Http;
use Illuminate\Testing\Fluent\AssertableJson;
use Tests\TestCase;

/**
 * A failed run tried again, from the start or from the step that failed: what
 * was done isn't done twice, the old run stays as it was, and it runs what it
 * ran. Every call to the outside is faked and counted.
 */
class WorkflowAgainTest extends TestCase
{
    use RefreshDatabase;

    /** @var array<string, list<string>> each address called, with the key each call came with */
    private array $calls = [];

    /** Whether the address that fails has come right. */
    private bool $mended = false;

    protected function setUp(): void
    {
        parent::setUp();

        config(['queue.default' => 'database']);

        Http::fake(function (Request $request) {
            $path = parse_url($request->url(), PHP_URL_PATH);
            $this->calls[$path][] = $request->header('Idempotency-Key')[0] ?? '';

            return $path === '/charge' && ! $this->mended
                ? Http::response('card refused', 400)
                : Http::response(['ok' => $path]);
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

    private function sends(string $key, string $path): array
    {
        return $this->node($key, 'http.request', ['method' => 'POST', 'url' => "https://93.184.215.14/{$path}"], ['retries' => 0]);
    }

    /**
     * start → send (goes out) → charge (fails until mended) → done, reading what send gave.
     */
    private function flow(): array
    {
        return [[
            $this->node('start', 'trigger.manual', ['payload' => '{"name": "from the test data"}']),
            $this->sends('send', 'send'),
            $this->sends('charge', 'charge'),
            $this->node('done', 'output.log', ['message' => '{{ trigger.name }} {{ node("send").body.ok }}']),
        ], [$this->edge('start', 'send'), $this->edge('send', 'charge'), $this->edge('charge', 'done')]];
    }

    private function failedRun(?User $user = null, mixed $data = null): WorkflowRun
    {
        $user ??= User::factory()->create();
        [$nodes, $edges] = $this->flow();
        $workflow = Workflow::factory()->for($user)->steps($nodes, $edges)->create();
        $run = Engine::start($workflow, $workflow->freeze(WorkflowVersion::TEST, $user), $user, 'manual', null, $data);
        $this->work();

        $run = $run->fresh();
        $this->assertSame(RunStatus::Failed, $run->status);

        return $run;
    }

    private function step(WorkflowRun $run, string $key): WorkflowNodeRun
    {
        return $run->steps()->where('node_key', $key)->sole();
    }

    private function called(string $path): int
    {
        return count($this->calls[$path] ?? []);
    }

    /** All a run and its steps hold, to say it hasn't changed. */
    private function picture(WorkflowRun $run): array
    {
        return [
            WorkflowRun::find($run->id)->getAttributes(),
            WorkflowNodeRun::where('workflow_run_id', $run->id)->orderBy('id')->get()->map->getAttributes()->all(),
        ];
    }

    public function test_retry_from_the_failed_step_does_not_do_a_done_step_again()
    {
        $old = $this->failedRun();
        $this->assertSame(1, $this->called('/send'));
        $this->assertSame(1, $this->called('/charge'));
        $before = $this->picture($old);

        $this->mended = true;
        $user = $old->starter;
        $new = Engine::again($old, $user, true);
        $this->work();
        $new = $new->fresh();

        $this->assertSame(RunStatus::Succeeded, $new->status);
        $this->assertSame(1, $this->called('/send'), 'the message already sent went out once');
        $this->assertSame(2, $this->called('/charge'), 'the step that failed ran again');

        // The new one names the old, and what it kept reads as it was
        $this->assertSame($old->id, $new->origin_run_id);
        $this->assertSame(Again::FROM_FAILED, $new->trigger);
        $this->assertSame($user->id, $new->started_by);
        $this->assertSame($old->workflow_version_id, $new->workflow_version_id);
        $this->assertSame(['ok' => '/send'], $this->step($new, 'send')->output['body']);
        $this->assertTrue(Again::kept($new, $this->step($new, 'send')));
        $this->assertTrue(Again::kept($new, $this->step($new, 'start')));
        $this->assertFalse(Again::kept($new, $this->step($new, 'charge')));
        $this->assertFalse(Again::kept($new, $this->step($new, 'done')));
        $this->assertSame('from the test data /send', $new->logs()->sole()->message);

        // A kept step counts for nothing in what this run began
        $this->assertSame(2, $new->executed_steps);

        // The old run's result is as it was
        $this->assertSame($before, $this->picture($old));
        $this->assertSame(RunStatus::Failed, $old->fresh()->status);
    }

    public function test_run_again_from_the_start_does_every_step_again_with_the_same_data()
    {
        $old = $this->failedRun(data: ['name' => 'given to this run']);
        $before = $this->picture($old);

        $this->mended = true;
        $new = Engine::again($old, $old->starter, false);
        $this->work();
        $new = $new->fresh();

        $this->assertSame(RunStatus::Succeeded, $new->status);
        $this->assertSame(2, $this->called('/send'), 'it went out a second time, as it says it will');
        $this->assertSame(2, $this->called('/charge'));
        $this->assertSame(Again::FROM_START, $new->trigger);
        $this->assertSame(['name' => 'given to this run'], $new->trigger_data);
        $this->assertSame('given to this run /send', $new->logs()->sole()->message);
        $this->assertFalse(Again::kept($new, $this->step($new, 'send')));
        $this->assertSame($before, $this->picture($old));
    }

    public function test_a_retry_is_the_same_send_to_a_service_and_a_run_from_the_start_is_not()
    {
        $old = $this->failedRun();
        $first = $this->calls['/charge'][0];

        // Still failing: a retry of a retry goes back to the first try's key
        $retry = Engine::again($old, $old->starter, true);
        $this->work();
        $this->assertSame(RunStatus::Failed, $retry->fresh()->status);
        $this->assertSame($first, $this->calls['/charge'][1]);

        $again = Engine::again($retry->fresh(), $old->starter, true);
        $this->work();
        $this->assertSame($first, $this->calls['/charge'][2]);

        // From the start there is no one to know it by
        $start = Engine::again($old, $old->starter, false);
        $this->work();
        $this->assertNotSame($first, $this->calls['/charge'][3]);
        $this->assertSame($old->id, $again->fresh()->origin->origin_run_id);
        $this->assertSame($old->id, $start->fresh()->origin_run_id);
    }

    public function test_a_run_that_is_no_retry_keeps_the_key_it_always_had()
    {
        $run = $this->failedRun();
        $step = $this->step($run, 'charge');
        $hash = md5("workflow-step:{$step->id}");
        $key = sprintf('%s-%s-4%s-a%s-%s', substr($hash, 0, 8), substr($hash, 8, 4), substr($hash, 13, 3), substr($hash, 17, 3), substr($hash, 20, 12));

        $this->assertSame($key, $this->calls['/charge'][0]);
        $this->assertSame($step->id, Again::firstTry($run, $step));
    }

    public function test_it_runs_the_version_it_ran_on_whatever_has_been_published_since()
    {
        $user = User::factory()->create();
        [$nodes, $edges] = $this->flow();
        $workflow = Workflow::factory()->for($user)->steps($nodes, $edges)->create();
        $first = $workflow->freeze(WorkflowVersion::PUBLISHED, $user);
        $old = Engine::start($workflow, $first, $user);
        $this->work();

        $changed = $workflow->definition;
        $changed['nodes'][2]['config']['url'] = 'https://93.184.215.14/elsewhere';
        $workflow->definition = $changed;
        $workflow->save();
        $workflow->freeze(WorkflowVersion::PUBLISHED, $user);

        $this->mended = true;

        foreach ([true, false] as $fromFailed) {
            $new = Engine::again($old->fresh(), $user, $fromFailed);
            $this->work();
            $this->assertSame($first->id, $new->fresh()->workflow_version_id);
        }

        $this->assertSame(0, $this->called('/elsewhere'));
        $this->assertSame(3, $this->called('/charge'));
    }

    public function test_it_is_refused_saying_why()
    {
        $user = User::factory()->create();
        $old = $this->failedRun($user);
        $refused = function (WorkflowRun $run, bool $fromFailed, string $saying) use ($user) {
            try {
                Engine::again($run, $user, $fromFailed);
                $this->fail("It should be refused: {$saying}");
            } catch (DomainException $e) {
                $this->assertStringContainsString($saying, $e->getMessage());
            }
        };

        // A second press while the first is going is one send too many
        $going = Engine::again($old, $user, true);
        $refused($old, true, "being tried again already, as run {$going->ref_id}");
        $refused($old, false, 'being tried again already');

        $this->mended = true;
        $this->work();
        $this->assertSame(RunStatus::Succeeded, $going->fresh()->status);

        // It has come right: from the failed step would do that work twice; from the start says what it does
        $refused($old, true, 'already came right');
        $this->assertNull(Again::refusal($old, false));

        // Only a run that failed
        $refused($going->fresh(), true, 'Only a run that failed');
        $refused($going->fresh(), false, 'Only a run that failed');
    }

    public function test_a_run_whose_retry_was_retried_knows_how_that_went()
    {
        $old = $this->failedRun();
        $first = Engine::again($old, $old->starter, true);
        $this->work();
        $second = Engine::again($first->fresh(), $old->starter, true);

        // The second is still going: the first run is not to be tried from as well
        $this->assertStringContainsString("as run {$second->ref_id}", Again::refusal($old, true));

        $this->mended = true;
        $this->work();

        $this->assertSame(RunStatus::Succeeded, $second->fresh()->status);
        $this->assertStringContainsString("already came right (run {$second->ref_id})", Again::refusal($old, true));
        $this->assertStringContainsString('already came right', Again::refusal($first->fresh(), true));
        $this->assertSame(1, $this->called('/send'));
    }

    public function test_a_step_still_finishing_or_none_failed_is_refused()
    {
        $old = $this->failedRun();

        $this->step($old, 'charge')->forceFill(['status' => NodeStatus::Running])->save();
        $this->assertStringContainsString('still finishing', Again::refusal($old, true));

        $this->step($old, 'charge')->forceFill(['status' => NodeStatus::Cancelled])->save();
        $this->assertStringContainsString('No step of it failed', Again::refusal($old, true));
        $this->assertNull(Again::refusal($old, false), 'from the start needs no failed step');
    }

    public function test_a_version_this_app_can_no_longer_run_is_refused_and_nothing_starts()
    {
        $user = User::factory()->create();
        $workflow = Workflow::factory()->for($user)->create();
        $count = fn () => WorkflowRun::where('workflow_id', $workflow->id)->count();
        $with = function (array $step) use ($workflow, $user) {
            $nodes = [
                ['id' => 'start', 'key' => 'start', 'type' => 'trigger.manual', 'nodeVersion' => 1, 'label' => 'Start', 'position' => ['x' => 0, 'y' => 0], 'config' => [], 'onError' => 'stop'],
                ['id' => 'gone', 'key' => 'gone', 'nodeVersion' => 1, 'label' => 'Old step', 'position' => ['x' => 0, 'y' => 0], 'config' => [], 'onError' => 'stop', ...$step],
            ];
            $version = $workflow->versions()->create([
                'number' => (int) $workflow->versions()->max('number') + 1,
                'kind' => WorkflowVersion::PUBLISHED,
                'revision' => 0,
                'schema_version' => 1,
                'definition' => ['schemaVersion' => 1, 'nodes' => $nodes, 'edges' => [['id' => 'e', 'source' => 'start', 'sourceHandle' => 'out', 'target' => 'gone', 'targetHandle' => 'in']], 'settings' => []],
                'created_by' => $user->id,
            ]);
            $run = Engine::start($workflow, $version, $user);
            $this->work();

            return $run->fresh();
        };

        $gone = $with(['type' => 'old.kind_since_taken_away']);
        $this->assertSame(RunStatus::Failed, $gone->status);
        $newer = $with(['type' => 'output.log', 'nodeVersion' => 99]);
        $this->assertSame(RunStatus::Failed, $newer->status);
        $runs = $count();

        foreach ([$gone, $newer] as $run) {
            foreach ([true, false] as $fromFailed) {
                try {
                    Engine::again($run, $user, $fromFailed);
                    $this->fail('It should be refused.');
                } catch (DomainException $e) {
                    $this->assertStringContainsString('"Old step" can\'t run', $e->getMessage());
                    $this->assertStringContainsString('Press Run', $e->getMessage());
                }
            }
        }

        $this->assertSame($runs, $count());
    }

    public function test_a_connection_gone_since_is_refused_only_if_a_step_to_run_needs_it()
    {
        $user = User::factory()->create();
        $key = Connection::factory()->for($user)->create(['name' => 'Key', 'service' => 'http_header', 'settings' => ['base_url' => 'https://93.184.215.14', 'header_name' => 'X-Key'], 'secrets' => ['header_value' => 'hush']]);
        $call = fn (string $id, string $path) => $this->node($id, 'http.request', ['method' => 'POST', 'url' => "https://93.184.215.14/{$path}", 'auth' => $key->ref_id], ['retries' => 0]);
        $workflow = Workflow::factory()->for($user)->steps([
            $this->node('start', 'trigger.manual'),
            $call('send', 'send'),
            $this->sends('charge', 'charge'),
        ], [$this->edge('start', 'send'), $this->edge('send', 'charge')])->create();
        $old = Engine::start($workflow, $workflow->freeze(WorkflowVersion::TEST, $user), $user);
        $this->work();
        $this->assertSame(RunStatus::Failed, $old->fresh()->status);
        $this->assertSame(NodeStatus::Succeeded, $this->step($old->fresh(), 'send')->status);

        $key->delete();

        // The step that used it is kept, so retrying doesn't need it; from the start would
        $this->assertNull(Again::refusal($old->fresh(), true));
        $this->assertStringContainsString('"HTTP request" can\'t run as that version has it', Again::refusal($old->fresh(), false));
    }

    public function test_when_the_trigger_itself_failed_a_retry_starts_at_it()
    {
        $user = User::factory()->create();
        $workflow = Workflow::factory()->for($user)->steps([
            $this->node('start', 'trigger.manual', ['payload' => 'not json']),
            $this->sends('send', 'send'),
        ], [$this->edge('start', 'send')])->create();
        $old = Engine::start($workflow, $workflow->freeze(WorkflowVersion::TEST, $user), $user);
        $this->work();
        $this->assertSame(NodeStatus::Failed, $this->step($old->fresh(), 'start')->status);

        $new = Engine::again($old->fresh(), $user, true);
        $this->work();

        // Not left waiting for nothing, nor taken as having nothing to do
        $this->assertSame(RunStatus::Failed, $new->fresh()->status);
        $this->assertSame(NodeStatus::Failed, $this->step($new->fresh(), 'start')->status);
        $this->assertSame(0, $this->called('/send'));
    }

    public function test_the_way_an_if_went_is_kept_and_what_was_not_on_it_stays_skipped()
    {
        $user = User::factory()->create();
        $workflow = Workflow::factory()->for($user)->steps([
            $this->node('start', 'trigger.manual', ['payload' => '{"big": true}']),
            $this->node('which', 'logic.if', ['condition' => 'trigger.big']),
            $this->sends('yes', 'yes'),
            $this->sends('no', 'no'),
            $this->sends('charge', 'charge'),
        ], [
            $this->edge('start', 'which'),
            $this->edge('which', 'yes', 'true'),
            $this->edge('which', 'no', 'false'),
            $this->edge('yes', 'charge'),
        ])->create();
        $old = Engine::start($workflow, $workflow->freeze(WorkflowVersion::TEST, $user), $user);
        $this->work();
        $this->assertSame(RunStatus::Failed, $old->fresh()->status);

        $this->mended = true;
        $new = Engine::again($old->fresh(), $user, true);
        $this->work();
        $new = $new->fresh();

        $this->assertSame(RunStatus::Succeeded, $new->status);
        $this->assertSame('true', $this->step($new, 'which')->handle);
        $this->assertSame(NodeStatus::Skipped, $this->step($new, 'no')->status);
        $this->assertSame(1, $this->called('/yes'));
        $this->assertSame(0, $this->called('/no'));
    }

    public function test_a_way_stopped_short_beside_the_one_that_failed_runs_and_what_it_finished_does_not()
    {
        $user = User::factory()->create();
        $workflow = Workflow::factory()->for($user)->steps([
            $this->node('start', 'trigger.manual', ['payload' => '{}']),
            $this->sends('charge', 'charge'),
            $this->sends('send', 'send'),
            $this->sends('after', 'after'),
        ], [$this->edge('start', 'charge'), $this->edge('start', 'send'), $this->edge('send', 'after')])->create();
        $old = Engine::start($workflow, $workflow->freeze(WorkflowVersion::TEST, $user), $user);
        $this->work();
        $old = $old->fresh();
        $this->assertSame(RunStatus::Failed, $old->status);

        // However it fell out between the two ways: "after" never ran in the old run, or it did
        $sentThen = $this->called('/send');
        $afterThen = $this->called('/after');
        $this->assertLessThanOrEqual(1, $sentThen);

        $this->mended = true;
        $new = Engine::again($old, $user, true);
        $this->work();

        $this->assertSame(RunStatus::Succeeded, $new->fresh()->status);
        $this->assertSame(1, $this->called('/send'), 'once, across both runs');
        $this->assertSame(1, $this->called('/after'), 'once, across both runs');
        $this->assertLessThanOrEqual(1, $afterThen);
    }

    public function test_what_a_webhook_sent_is_used_again_without_being_taken_for_a_repeat_or_kept_again()
    {
        $user = User::factory()->create();
        $token = str_repeat('h', 32);
        $workflow = Workflow::factory()->for($user)->steps([
            $this->node('hook', 'trigger.webhook', ['token' => $token]),
            $this->sends('charge', 'charge'),
            $this->node('done', 'output.log', ['message' => 'for {{ trigger.body.order }}']),
        ], [$this->edge('hook', 'charge'), $this->edge('charge', 'done')])->create();
        $this->actingAs($user)->postJson(route('workflows.publish', $workflow), ['revision' => $workflow->revision])->assertOk();
        $this->actingAs($user)->patchJson(route('workflows.enable', $workflow), ['enabled' => true])->assertOk();

        $this->postJson("/hooks/w/{$token}", ['order' => 'A-7'], ['Authorization' => 'Bearer hush', 'X-Event' => 'order'])->assertSuccessful();
        $this->work();

        $old = $workflow->runs()->sole();
        $this->assertSame(RunStatus::Failed, $old->status);
        $this->assertSame('A-7', $old->trigger_data['body']['order']);
        $events = InboundEvent::count();

        $this->mended = true;

        foreach ([true, false] as $fromFailed) {
            $new = Engine::again($old, $user, $fromFailed);
            $this->work();
            $new = $new->fresh();

            $this->assertSame(RunStatus::Succeeded, $new->status);
            $this->assertSame($old->trigger_data, $new->trigger_data);
            $this->assertSame('for A-7', $new->logs()->sole()->message);
            // A credential was never kept with what came in, so it can't come back
            $this->assertStringNotContainsStringIgnoringCase('hush', json_encode($new->trigger_data));
            $this->assertStringNotContainsStringIgnoringCase('hush', json_encode($this->step($new, 'hook')->output));
        }

        $this->assertSame($events, InboundEvent::count());
        // Runs started by a person: no alert is due for them
        $this->assertSame(3, $workflow->runs()->count());
    }

    public function test_a_chats_newest_run_is_not_stopped_or_held_by_one_tried_again()
    {
        $user = User::factory()->create();
        $make = fn (string $perChat) => Workflow::factory()->for($user)->steps([
            $this->node('heard', 'trigger.telegram', ['connection' => 'x', 'per_chat' => $perChat]),
            $this->sends('charge', 'charge'),
            $this->node('pause', 'logic.delay', ['amount' => '5', 'unit' => 'minutes']),
        ], [$this->edge('heard', 'charge'), $this->edge('charge', 'pause')])->create();
        $message = ['chat' => ['id' => '42'], 'text' => 'hello'];

        foreach (['latest', 'one'] as $perChat) {
            $this->mended = false;
            $workflow = $make($perChat);
            $version = $workflow->freeze(WorkflowVersion::PUBLISHED, $user);
            $old = Engine::start($workflow, $version, null, 'telegram', 'heard', $message);
            $this->work();
            $this->assertSame(RunStatus::Failed, $old->fresh()->status);

            // A newer message for the chat, waiting on its delay
            $this->mended = true;
            $newest = Engine::start($workflow, $version, null, 'telegram', 'heard', $message);
            $this->work();
            $this->assertSame(RunStatus::Waiting, $newest->fresh()->status);

            $new = Engine::again($old->fresh(), $user, true);
            $this->work();

            $this->assertSame(RunStatus::Waiting, $newest->fresh()->status, "{$perChat}: the newest goes on");
            $this->assertSame(RunStatus::Waiting, $new->fresh()->status, "{$perChat}: and this one runs beside it");
            $this->assertNull($new->fresh()->run_key);
        }
    }

    public function test_one_of_a_for_eachs_runs_tried_again_answers_to_nothing_and_goes_no_deeper()
    {
        $user = User::factory()->create();
        $child = Workflow::factory()->for($user)->steps([
            $this->node('called', 'trigger.call'),
            $this->sends('charge', 'charge'),
        ], [$this->edge('called', 'charge')])->create();
        $child->freeze(WorkflowVersion::PUBLISHED, $user);
        $parent = Workflow::factory()->for($user)->steps([
            $this->node('start', 'trigger.manual', ['payload' => '{"items": [1]}']),
            $this->node('each', 'logic.each', ['workflow' => $child->ref_id, 'items' => 'trigger.items']),
        ], [$this->edge('start', 'each')])->create();
        $run = Engine::start($parent, $parent->freeze(WorkflowVersion::TEST, $user), $user);
        $this->work();

        $old = $child->runs()->sole();
        $this->assertSame(RunStatus::Failed, $old->status);
        $this->assertSame(1, $old->depth);
        $this->assertSame(RunStatus::Succeeded, $run->fresh()->status);
        $said = $this->step($run->fresh(), 'each')->output;

        $this->mended = true;
        $new = Engine::again($old, $user, true);
        $this->work();
        $new = $new->fresh();

        $this->assertSame(RunStatus::Succeeded, $new->status);
        $this->assertNull($new->caller_node_run_id);
        $this->assertSame(1, $new->depth);
        // The run that started it counted one failed, and stays as it said
        $this->assertSame($said, $this->step($run->fresh(), 'each')->output);
        $this->assertSame(1, $this->step($run->fresh(), 'each')->output['failed']);
    }

    public function test_once_the_old_run_is_let_go_of_the_new_one_still_holds_what_it_kept()
    {
        $user = User::factory()->create();
        $old = $this->failedRun($user);
        $this->mended = true;
        $new = Engine::again($old, $user, true);
        $this->work();

        $old->delete();
        $new = $new->fresh();

        $this->assertNull($new->origin_run_id);
        $this->assertSame(['ref_id' => null, 'how' => 'failed'], Again::from($new));
        $this->assertSame(['ok' => '/send'], $this->step($new, 'send')->output['body']);
        $this->actingAs($user)->getJson(route('workflow-runs.show', $new))->assertOk()
            ->assertJsonPath('run.again_of', ['ref_id' => null, 'how' => 'failed']);
    }

    public function test_a_for_each_stopped_short_starts_all_its_items_again_as_it_says()
    {
        $user = User::factory()->create();
        $child = Workflow::factory()->for($user)->steps([
            $this->node('called', 'trigger.call'),
            $this->node('pause', 'logic.delay', ['amount' => '5', 'unit' => 'minutes']),
        ], [$this->edge('called', 'pause')])->create();
        $child->freeze(WorkflowVersion::PUBLISHED, $user);
        $parent = Workflow::factory()->for($user)->steps([
            $this->node('start', 'trigger.manual', ['payload' => '{"items": [1, 2]}']),
            $this->node('each', 'logic.each', ['workflow' => $child->ref_id, 'items' => 'trigger.items']),
            // One step further on, so the For each has started its runs by then
            $this->node('gap', 'output.log', ['message' => 'on the way']),
            $this->sends('charge', 'charge'),
        ], [$this->edge('start', 'each'), $this->edge('start', 'gap'), $this->edge('gap', 'charge')])->create();
        $old = Engine::start($parent, $parent->freeze(WorkflowVersion::TEST, $user), $user);
        $this->work();

        // The way beside it failed: it was stopped, and the runs it started with it
        $old = $old->fresh();
        $this->assertSame(RunStatus::Failed, $old->status);
        $this->assertSame(NodeStatus::Cancelled, $this->step($old, 'each')->status);
        $this->assertSame(2, $child->runs()->where('status', RunStatus::Cancelled->value)->count());

        $this->mended = true;
        $new = Engine::again($old, $user, true);
        $this->work();

        $going = $this->step($new->fresh(), 'each');
        $this->assertSame(NodeStatus::Waiting, $going->status);
        $this->assertSame(2, WorkflowRun::where('caller_node_run_id', $going->id)->count(), 'both items, afresh');
        $this->assertSame(4, $child->runs()->count());
    }

    public function test_a_person_tries_again_from_the_page_and_is_told_what_it_will_do()
    {
        $user = User::factory()->create();
        $old = $this->failedRun($user);

        $said = $this->actingAs($user)->getJson(route('workflow-runs.show', $old))->assertOk()->json('run');
        $this->assertNull($said['again_of']);
        $this->assertSame([], $said['tried_again']);
        $this->assertNull($said['again']['failed']['why']);
        $this->assertNull($said['again']['start']['why']);
        $this->assertSame(['HTTP request'], array_values(array_unique($said['again']['failed']['runs'])));
        $this->assertCount(1, $said['again']['failed']['kept']);
        $this->assertSame(['HTTP request'], $said['again']['failed']['sent']);
        $this->assertSame(['HTTP request'], $said['again']['failed']['unsure'], 'it asked the service, so it may have gone through');
        $this->assertCount(2, $said['again']['start']['sends']);

        $this->mended = true;
        $this->actingAs($user)->postJson(route('workflow-runs.again', $old), ['from' => 'nonsense'])->assertUnprocessable();

        $new = $this->actingAs($user)->postJson(route('workflow-runs.again', $old), ['from' => 'failed'])->assertCreated()->json('run');
        $this->assertSame(['ref_id' => $old->ref_id, 'how' => 'failed'], $new['again_of']);
        $this->assertSame('queued', $new['status']);
        $this->assertTrue(collect($new['steps'])->firstWhere('node_key', 'send')['kept']);
        $this->assertFalse(collect($new['steps'])->firstWhere('node_key', 'charge')['kept']);

        $this->actingAs($user)->postJson(route('workflow-runs.again', $old), ['from' => 'failed'])
            ->assertConflict()->assertJsonFragment(['message' => "It is being tried again already, as run {$new['ref_id']}."]);
        $this->work();

        $back = $this->actingAs($user)->getJson(route('workflow-runs.show', $old))->assertOk()->json('run');
        $this->assertSame([['ref_id' => $new['ref_id'], 'how' => 'failed', 'status' => 'succeeded']], $back['tried_again']);

        // A list says so too; a run that did not fail offers nothing
        $list = $this->actingAs($user)->getJson(route('workflows.runs.index', $old->workflow))->assertOk()->json('runs');
        $this->assertSame(['ref_id' => $old->ref_id, 'how' => 'failed'], $list[0]['again_of']);
        $this->assertNull($list[1]['again_of']);
        $this->assertNull($this->actingAs($user)->getJson(route('workflow-runs.show', $new['ref_id']))->json('run.again'));

        $this->assertDatabaseHas('audit_events', ['action' => 'workflow.run', 'subject_ref' => $old->workflow->ref_id]);
    }

    public function test_only_who_can_edit_tries_again()
    {
        $editor = User::factory()->create();
        $viewer = User::factory()->create();
        $project = Project::factory()->withMember($editor, Project::EDITOR)->withMember($viewer, Project::VIEWER)->create();
        [$nodes, $edges] = $this->flow();
        $workflow = Workflow::factory()->forProject($project, $editor)->steps($nodes, $edges)->create();
        $old = Engine::start($workflow, $workflow->freeze(WorkflowVersion::TEST, $editor), $editor);
        $this->work();

        // A viewer sees how it went, but isn't offered it and is refused it
        $seen = $this->actingAs($viewer)->getJson(route('workflow-runs.show', $old))->assertOk()->json('run');
        $this->assertNull($seen['again']);
        $this->actingAs($viewer)->postJson(route('workflow-runs.again', $old), ['from' => 'start'])->assertForbidden();
        $this->actingAs(User::factory()->create())->postJson(route('workflow-runs.again', $old), ['from' => 'start'])->assertForbidden();

        UserServer::actingAs($viewer)->tool(RunWorkflowAgain::class, ['project' => $project->ref_id, 'run' => $old->ref_id, 'from' => 'failed'])
            ->assertHasErrors();

        $this->assertSame(1, $workflow->runs()->count());

        $this->actingAs($editor)->postJson(route('workflow-runs.again', $old), ['from' => 'start'])->assertCreated();
        $this->assertSame(2, $workflow->runs()->count());
    }

    public function test_an_assistant_tries_again_and_reads_what_was_kept()
    {
        $user = User::factory()->create();
        $old = $this->failedRun($user);
        $this->mended = true;

        UserServer::actingAs($user)->tool(RunWorkflowAgain::class, ['run' => $old->ref_id, 'from' => 'failed'])
            ->assertOk()
            ->assertStructuredContent(fn (AssertableJson $json) => $json
                ->where('status', 'queued')
                ->where('trigger', 'retry')
                ->where('again_of', ['ref_id' => $old->ref_id, 'how' => 'failed'])
                ->where('steps.1.key', 'send')
                ->where('steps.1.kept', true)
                ->missing('steps.2.kept')
                ->etc());

        $this->work();
        $this->assertSame(1, $this->called('/send'));
        $this->assertSame(2, $this->called('/charge'));

        // Refused in words, and starting nothing
        UserServer::actingAs($user)->tool(RunWorkflowAgain::class, ['run' => $old->ref_id, 'from' => 'failed'])
            ->assertHasErrors(['already came right']);

        // Not theirs: not found
        UserServer::actingAs(User::factory()->create())->tool(RunWorkflowAgain::class, ['run' => $old->ref_id, 'from' => 'start'])
            ->assertHasErrors(['was not found']);

        $this->assertSame(2, $old->workflow->runs()->count());
    }
}
