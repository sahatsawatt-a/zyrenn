<?php

namespace Tests\Feature;

use App\Mcp\Servers\UserServer;
use App\Mcp\Tools\Workflows\ListWorkflowVersions;
use App\Mcp\Tools\Workflows\RestoreWorkflowVersion;
use App\Models\User;
use App\Models\Workflow\Workflow;
use App\Models\Workflow\WorkflowVersion;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

/**
 * A version that turned out badly is put right at once: an earlier one runs
 * again and the draft stays, or an earlier one comes back into the draft.
 */
class WorkflowVersionsTest extends TestCase
{
    use RefreshDatabase;

    private function node(string $key, string $type, array $config = []): array
    {
        return ['id' => $key, 'key' => $key, 'type' => $type, 'position' => ['x' => 0, 'y' => 0], 'config' => $config];
    }

    /** Two published versions: v1 with one step after its start, v2 with its name changed. */
    private function published(User $user): Workflow
    {
        $workflow = Workflow::factory()->for($user)->steps([
            $this->node('start', 'trigger.manual'),
            $this->node('call', 'http.request', ['url' => 'https://93.184.215.14/one']),
        ], [['id' => 'e', 'source' => 'start', 'sourceHandle' => 'out', 'target' => 'call']])->create();

        $workflow->freeze(WorkflowVersion::PUBLISHED, $user);
        $workflow->freeze(WorkflowVersion::TEST, $user);

        $changed = $workflow->definition;
        $changed['nodes'][1]['config']['url'] = 'https://93.184.215.14/two';
        $workflow->definition = $changed;
        $workflow->save();
        $workflow->freeze(WorkflowVersion::PUBLISHED, $user);

        return $workflow->refresh();
    }

    private function urlIn(array $definition): string
    {
        return collect($definition['nodes'])->firstWhere('key', 'call')['config']['url'];
    }

    public function test_it_lists_what_was_published_and_which_runs()
    {
        $user = User::factory()->create();
        $workflow = $this->published($user);

        $versions = $this->actingAs($user)->getJson(route('workflows.versions', $workflow))->assertOk()->json('versions');

        // The test freeze between them isn't one
        $this->assertSame([3, 1], array_column($versions, 'number'));
        $this->assertSame([true, false], array_column($versions, 'live'));
        $this->assertSame($user->name, $versions[0]['by']);
        $this->assertSame(2, $versions[0]['steps']);
    }

    public function test_going_back_runs_the_old_version_and_leaves_the_draft()
    {
        $user = User::factory()->create();
        $workflow = $this->published($user);
        $revision = $workflow->revision;

        $answer = $this->actingAs($user)->postJson(route('workflows.versions.live', [$workflow, 1]))->assertOk();

        $workflow->refresh();
        $this->assertSame(1, $workflow->publishedVersion->number);
        $this->assertSame('https://93.184.215.14/one', $this->urlIn($workflow->publishedVersion->definition));
        $this->assertSame('https://93.184.215.14/two', $this->urlIn($workflow->definition));
        $this->assertSame($revision, $workflow->revision);
        $this->assertTrue($answer->json('unpublished_changes'));
        $this->assertSame(1, $answer->json('published.number'));
        // No version was made by it: the list reads as it happened
        $this->assertSame(3, $workflow->versions()->count());
    }

    public function test_an_old_version_comes_into_the_draft_unless_someone_saved_since()
    {
        $user = User::factory()->create();
        $workflow = $this->published($user);

        $this->actingAs($user)
            ->postJson(route('workflows.versions.draft', [$workflow, 1]), ['revision' => $workflow->revision - 1])
            ->assertConflict();
        $this->assertSame('https://93.184.215.14/two', $this->urlIn($workflow->refresh()->definition));

        $answer = $this->actingAs($user)
            ->postJson(route('workflows.versions.draft', [$workflow, 1]), ['revision' => $workflow->revision])
            ->assertOk();

        $workflow->refresh();
        $this->assertSame('https://93.184.215.14/one', $this->urlIn($workflow->definition));
        $this->assertSame('https://93.184.215.14/one', $this->urlIn($answer->json('definition')));
        // What runs hasn't changed
        $this->assertSame(3, $workflow->publishedVersion->number);
    }

    public function test_a_version_whose_connection_has_gone_is_refused_saying_so()
    {
        $user = User::factory()->create();
        $workflow = Workflow::factory()->for($user)->steps([
            $this->node('start', 'trigger.manual'),
            $this->node('call', 'http.request', ['url' => 'https://93.184.215.14/', 'auth' => 'gone']),
        ], [['id' => 'e', 'source' => 'start', 'sourceHandle' => 'out', 'target' => 'call']])->create();
        $workflow->freeze(WorkflowVersion::PUBLISHED, $user);

        $this->actingAs($user)
            ->postJson(route('workflows.versions.live', [$workflow, 1]))
            ->assertUnprocessable()
            ->assertJsonStructure(['message', 'problems' => [['message']]]);
    }

    public function test_only_those_who_may_change_it_can_go_back_and_a_test_freeze_cant_be_chosen()
    {
        $user = User::factory()->create();
        $workflow = $this->published($user);

        $this->actingAs(User::factory()->create())
            ->postJson(route('workflows.versions.live', [$workflow, 1]))
            ->assertForbidden();
        $this->actingAs(User::factory()->create())
            ->getJson(route('workflows.versions', $workflow))
            ->assertForbidden();
        $this->actingAs($user)
            ->postJson(route('workflows.versions.live', [$workflow, 2]))
            ->assertNotFound();
    }

    public function test_the_tools_do_the_same()
    {
        $user = User::factory()->create();
        $workflow = $this->published($user);

        UserServer::actingAs($user)
            ->tool(ListWorkflowVersions::class, ['ref_id' => $workflow->ref_id])
            ->assertOk()
            ->assertSee('"live":true');

        UserServer::actingAs($user)
            ->tool(RestoreWorkflowVersion::class, ['ref_id' => $workflow->ref_id, 'number' => 1, 'to' => 'live'])
            ->assertOk();
        $this->assertSame(1, $workflow->refresh()->publishedVersion->number);

        UserServer::actingAs($user)
            ->tool(RestoreWorkflowVersion::class, ['ref_id' => $workflow->ref_id, 'number' => 1, 'to' => 'draft', 'revision' => $workflow->revision - 1])
            ->assertHasErrors();

        UserServer::actingAs($user)
            ->tool(RestoreWorkflowVersion::class, ['ref_id' => $workflow->ref_id, 'number' => 1, 'to' => 'draft', 'revision' => $workflow->revision])
            ->assertOk();
        $this->assertSame('https://93.184.215.14/one', $this->urlIn($workflow->refresh()->definition));
    }
}
