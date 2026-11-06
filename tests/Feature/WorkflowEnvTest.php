<?php

namespace Tests\Feature;

use App\Mcp\Servers\UserServer;
use App\Mcp\Tools\Workflows\GetWorkflow;
use App\Mcp\Tools\Workflows\UpdateWorkflow;
use App\Models\User;
use App\Models\Workflow\Workflow;
use App\Models\Workflow\WorkflowVersion;
use App\Support\Workflow\Definition;
use App\Support\Workflow\DefinitionInvalid;
use App\Support\Workflow\Engine;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\Client\Request;
use Illuminate\Support\Facades\Http;
use Illuminate\Testing\Fluent\AssertableJson;
use Tests\TestCase;

/**
 * A workflow's own values (settings.env): read by formulas as env.name, a
 * run of the draft reading the test value and a published run the live one
 * -- kept with the draft, frozen into each version, set by assistants too.
 */
class WorkflowEnvTest extends TestCase
{
    use RefreshDatabase;

    private const ENV = [
        ['name' => 'api', 'test' => 'https://test.example', 'live' => 'https://example.com'],
        ['name' => 'team', 'test' => '', 'live' => 'Sales'],
    ];

    private function definition(array $env = self::ENV): array
    {
        return [
            'nodes' => [
                ['id' => 'a1', 'key' => 'start', 'type' => 'trigger.manual', 'position' => ['x' => 0, 'y' => 0], 'config' => ['payload' => '{}']],
                ['id' => 'b2', 'key' => 'log', 'type' => 'output.log', 'position' => ['x' => 300, 'y' => 0], 'config' => ['message' => '{{ env.api }} for {{ env.team }}']],
            ],
            'edges' => [['id' => 'a1.out.b2', 'source' => 'a1', 'sourceHandle' => 'out', 'target' => 'b2']],
            'settings' => ['env' => $env],
        ];
    }

    public function test_a_drafts_run_reads_the_test_values_and_a_published_run_the_live_ones()
    {
        config(['queue.default' => 'database']);
        $user = User::factory()->create();
        $workflow = Workflow::factory()->for($user)->create(['definition' => Definition::normalize($this->definition())]);

        $tried = Engine::start($workflow, $workflow->freeze(WorkflowVersion::TEST, $user), $user);
        $live = Engine::start($workflow, $workflow->freeze(WorkflowVersion::PUBLISHED, $user), $user);
        $this->work();

        // An empty test value reads the live one
        $this->assertSame(['https://test.example for Sales'], $tried->fresh()->logs()->pluck('message')->all());
        $this->assertSame(['https://example.com for Sales'], $live->fresh()->logs()->pluck('message')->all());
    }

    public function test_values_are_kept_with_the_draft_through_saving_and_tidying_and_bad_ones_are_refused()
    {
        $user = User::factory()->create();
        $workflow = Workflow::factory()->for($user)->create();

        $this->actingAs($user)->patchJson(route('workflows.update', $workflow), ['revision' => $workflow->revision, 'definition' => $this->definition()])->assertOk();
        $this->assertSame(self::ENV, $workflow->fresh()->definition['settings']['env']);

        // Tidying the canvas up takes a draft with them, and hands back only where steps go
        $this->actingAs($user)->postJson(route('workflows.arrange', $workflow), ['definition' => $workflow->fresh()->definition])
            ->assertOk()
            ->assertJsonStructure(['positions' => ['a1', 'b2']])
            ->assertJsonMissingPath('definition');

        // None kept is no settings at all, as before
        $this->assertSame([], Definition::normalize($this->definition([]))['settings']);

        foreach ([
            [['name' => 'API', 'live' => 'x']],
            [['name' => 'a', 'live' => 'x'], ['name' => 'a', 'live' => 'y']],
            [['name' => 'a', 'live' => str_repeat('x', Definition::LONGEST_ENV + 1)]],
        ] as $bad) {
            try {
                Definition::normalize($this->definition($bad));
                $this->fail('kept '.json_encode($bad));
            } catch (DefinitionInvalid $e) {
                $this->assertNotEmpty($e->errors);
            }
        }

        $this->actingAs($user)->patchJson(route('workflows.update', $workflow), ['revision' => $workflow->fresh()->revision, 'definition' => $this->definition([['name' => '1x', 'live' => '']])])
            ->assertUnprocessable();
    }

    public function test_an_assistant_sets_the_values_whole_reads_them_and_takes_them_away()
    {
        $user = User::factory()->create();
        $workflow = Workflow::factory()->for($user)->create(['definition' => Definition::normalize($this->definition([]))]);

        UserServer::actingAs($user)->tool(UpdateWorkflow::class, ['ref_id' => $workflow->ref_id, 'env' => self::ENV])->assertOk();
        $this->assertSame(self::ENV, $workflow->fresh()->draft()['settings']['env']);

        UserServer::actingAs($user)->tool(GetWorkflow::class, ['ref_id' => $workflow->ref_id])
            ->assertOk()
            ->assertStructuredContent(fn (AssertableJson $json) => $json->where('env.0.name', 'api')->where('env.1.live', 'Sales')->etc());

        UserServer::actingAs($user)->tool(UpdateWorkflow::class, ['ref_id' => $workflow->ref_id, 'env' => [['name' => 'Bad name']]])
            ->assertHasErrors();
        UserServer::actingAs($user)->tool(UpdateWorkflow::class, ['ref_id' => $workflow->ref_id, 'env' => null])->assertOk();
        $this->assertArrayNotHasKey('env', $workflow->fresh()->draft()['settings']);
    }

    public function test_code_is_handed_the_values_its_run_reads()
    {
        config(['queue.default' => 'database']);
        Http::fake(['code:3000/run' => Http::response(['ok' => true, 'value' => ['url' => 'https://test.example'], 'logs' => []])]);
        $user = User::factory()->create();
        $definition = $this->definition();
        $definition['nodes'][1] = ['id' => 'b2', 'key' => 'work', 'type' => 'data.code', 'position' => ['x' => 300, 'y' => 0], 'config' => ['code' => 'return { url: env.api };']];
        $workflow = Workflow::factory()->for($user)->create(['definition' => Definition::normalize($definition)]);

        Engine::start($workflow, $workflow->freeze(WorkflowVersion::TEST, $user), $user);
        $this->work();

        Http::assertSent(fn (Request $request) => $request['data']['env'] === ['api' => 'https://test.example', 'team' => 'Sales']);
    }
}
