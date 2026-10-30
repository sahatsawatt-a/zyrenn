<?php

namespace Tests\Feature;

use App\Mcp\Servers\UserServer;
use App\Mcp\Tools\Workflows\CreateWorkflow;
use App\Mcp\Tools\Workflows\UpdateWorkflow;
use App\Models\User;
use App\Models\Workflow\Workflow;
use App\Support\Workflow\Definition;
use App\Support\Workflow\Layout;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

/**
 * A draft laid out left to right (Layout): by "Tidy up" in the editor, on
 * asking over MCP, and by itself when MCP changes a draft the app laid out.
 */
class WorkflowLayoutTest extends TestCase
{
    use RefreshDatabase;

    private function node(string $key, string $type, array $config = [], array $at = [0, 0]): array
    {
        return ['id' => $key, 'key' => $key, 'type' => $type, 'position' => ['x' => $at[0], 'y' => $at[1]], 'config' => $config];
    }

    private function edge(string $from, string $way, string $to): array
    {
        return ['id' => "{$from}.{$way}.{$to}", 'source' => $from, 'sourceHandle' => $way, 'target' => $to, 'targetHandle' => 'in'];
    }

    /** @return array<string, array{x: float, y: float, middle: float}> where each step is put, and how far down its middle is */
    private function placed(array $nodes, array $edges): array
    {
        $draft = Layout::arrange(Definition::normalize(['nodes' => $nodes, 'edges' => $edges]));

        return collect($draft['nodes'])->mapWithKeys(fn (array $node) => [
            $node['key'] => [...$node['position'], 'middle' => $node['position']['y'] + Layout::heightOf($node) / 2],
        ])->all();
    }

    public function test_a_switchs_ways_are_stacked_in_their_order_and_it_sits_amid_them()
    {
        $ways = ['ways' => [['name' => 'opened', 'value' => 'true'], ['name' => 'approved', 'value' => 'true'], ['name' => 'merged', 'value' => 'true']]];
        // Joined in another order than the ways, and placed anyhow
        $at = $this->placed([
            $this->node('heard', 'trigger.manual', at: [40, 500]),
            $this->node('which', 'logic.switch', $ways, [900, 0]),
            $this->node('merged', 'output.log', at: [10, 10]),
            $this->node('other', 'output.log', at: [20, 20]),
            $this->node('opened', 'output.log', at: [30, 30]),
            $this->node('approved', 'output.log', at: [40, 40]),
        ], [
            $this->edge('heard', 'out', 'which'),
            $this->edge('which', 'merged', 'merged'),
            $this->edge('which', 'otherwise', 'other'),
            $this->edge('which', 'approved', 'approved'),
            $this->edge('which', 'opened', 'opened'),
        ]);

        // The trigger stays where it was; a column per step along the way
        $this->assertEquals([40, 500], [$at['heard']['x'], $at['heard']['y']]);
        $this->assertSame(40 + Layout::ACROSS, (int) $at['which']['x']);
        $this->assertSame([40 + 2 * Layout::ACROSS], array_values(array_unique(array_map(fn ($k) => (int) $at[$k]['x'], ['opened', 'approved', 'merged', 'other']))));

        // In the order of the ways, evenly apart, so no lines cross; lined up by their middles,
        // the taller switch level with the trigger and with the middle of its ways
        $middles = array_map(fn ($k) => $at[$k]['middle'], ['opened', 'approved', 'merged', 'other']);
        $this->assertEquals([-1.5, -0.5, 0.5, 1.5], array_map(fn ($m) => ($m - $at['which']['middle']) / Layout::DOWN, $middles));
        $this->assertEquals($at['heard']['middle'], $at['which']['middle']);
        $this->assertTrue($at['which']['y'] < $at['heard']['y']);
    }

    public function test_branches_that_meet_again_put_where_they_meet_between_them_and_a_loop_ends()
    {
        $at = $this->placed([
            $this->node('start', 'trigger.manual'),
            $this->node('big', 'logic.if', ['condition' => 'true']),
            $this->node('yes', 'output.log'),
            $this->node('no', 'output.log'),
            $this->node('after', 'output.log'),
            $this->node('again', 'output.log'),
        ], [
            $this->edge('start', 'out', 'big'),
            $this->edge('big', 'false', 'no'),
            $this->edge('big', 'true', 'yes'),
            $this->edge('yes', 'out', 'after'),
            $this->edge('no', 'out', 'after'),
            $this->edge('after', 'out', 'again'),
            // Back round: left out of the columns
            $this->edge('again', 'out', 'big'),
        ]);

        $this->assertTrue($at['yes']['middle'] < $at['no']['middle']);
        $this->assertSame($at['yes']['x'], $at['no']['x']);
        $this->assertEquals(($at['yes']['middle'] + $at['no']['middle']) / 2, $at['after']['middle']);
        $this->assertEquals([$at['start']['middle'], $at['big']['middle'], $at['again']['middle']], array_fill(0, 3, $at['after']['middle']));
        $this->assertSame([0, 1, 2, 3, 4], array_map(fn ($k) => (int) ($at[$k]['x'] / Layout::ACROSS), ['start', 'big', 'yes', 'after', 'again']));
    }

    public function test_tidy_up_says_where_the_editors_steps_go_and_keeps_nothing()
    {
        $user = User::factory()->create();
        $other = User::factory()->create();
        $workflow = Workflow::factory()->for($user)->create();
        $revision = $workflow->revision;
        $definition = ['nodes' => [$this->node('start', 'trigger.manual', at: [50, 60]), $this->node('log', 'output.log', at: [0, 900])], 'edges' => [$this->edge('start', 'out', 'log')]];

        $this->actingAs($user)->postJson(route('workflows.arrange', $workflow), ['definition' => $definition])
            ->assertOk()
            ->assertJsonPath('positions.start', ['x' => 50, 'y' => 60])
            ->assertJsonPath('positions.log', ['x' => 50 + Layout::ACROSS, 'y' => 60]);
        $this->assertSame($revision, $workflow->fresh()->revision);

        $this->actingAs($other)->postJson(route('workflows.arrange', $workflow), ['definition' => $definition])->assertForbidden();
    }

    public function test_mcp_lays_out_what_it_builds_until_someone_places_steps_by_hand()
    {
        $user = User::factory()->create();
        UserServer::actingAs($user)->tool(CreateWorkflow::class, [
            'title' => 'Pull requests',
            'add' => [
                ['type' => 'logic.switch', 'key' => 'which', 'after' => 'start', 'settings' => ['ways' => [['name' => 'opened', 'value' => 'true'], ['name' => 'merged', 'value' => 'true']]]],
                ['type' => 'output.log', 'key' => 'merged', 'after' => 'which', 'way' => 'merged'],
                ['type' => 'output.log', 'key' => 'opened', 'after' => 'which', 'way' => 'opened'],
            ],
        ])->assertOk();

        $workflow = $user->workflows()->sole();
        $at = fn () => collect($workflow->fresh()->definition['nodes'])->pluck('position', 'key');
        $this->assertTrue(Layout::isArranged($workflow->draft()));
        $this->assertTrue($at()['opened']['y'] < $at()['merged']['y']);

        // The trigger swapped for another: it takes the old one's place, and the rest follow
        UserServer::actingAs($user)->tool(UpdateWorkflow::class, [
            'ref_id' => $workflow->ref_id,
            'remove' => ['start'],
            'add' => [['type' => 'trigger.webhook', 'key' => 'heard']],
            'join' => [['from' => 'heard', 'to' => 'which']],
        ])->assertOk();
        $this->assertEquals(['x' => 0, 'y' => 0], $at()['heard']);
        $this->assertTrue(Layout::isArranged($workflow->fresh()->draft()));

        // Moved by hand: a step added is placed beside the one it follows, and nothing else moves
        $draft = $workflow->fresh()->definition;
        $draft['nodes'][0]['position'] = ['x' => -400, 'y' => 300];
        $workflow->update(['definition' => $draft]);
        $before = $at();
        UserServer::actingAs($user)->tool(UpdateWorkflow::class, [
            'ref_id' => $workflow->ref_id,
            'add' => [['type' => 'output.log', 'key' => 'told', 'after' => 'opened']],
        ])->assertOk();
        $this->assertEquals($before->all(), $at()->except('told')->all());
        $this->assertEquals($at()['opened']['x'] + Layout::ACROSS, $at()['told']['x']);

        // Unless asked
        UserServer::actingAs($user)->tool(UpdateWorkflow::class, ['ref_id' => $workflow->ref_id, 'arrange' => true])->assertOk();
        $this->assertTrue(Layout::isArranged($workflow->fresh()->draft()));
    }
}
