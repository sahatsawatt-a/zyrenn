<?php

namespace Tests\Feature;

use App\Models\User;
use App\Models\Workflow\Workflow;
use App\Support\Workflow\Definition;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

/**
 * A step's formula or template worked out as it is written, on the test
 * data the editor shows and the workflow's test values: what it comes to,
 * or what is wrong -- nothing run, nothing kept, and only for someone who
 * may see the workflow.
 */
class WorkflowFormulaCheckTest extends TestCase
{
    use RefreshDatabase;

    private function workflow(User $user): Workflow
    {
        return Workflow::factory()->for($user)->create(['definition' => Definition::normalize([
            'nodes' => [
                ['id' => 'a1', 'key' => 'start', 'type' => 'trigger.manual', 'position' => ['x' => 0, 'y' => 0], 'config' => ['payload' => '{}']],
            ],
            'edges' => [],
            'settings' => ['env' => [['name' => 'api', 'test' => 'https://test.example', 'live' => 'https://example.com']]],
        ])]);
    }

    public function test_a_formula_and_a_template_come_to_their_values_on_the_test_data()
    {
        $user = User::factory()->create();
        $workflow = $this->workflow($user);
        $check = fn (array $body) => $this->actingAs($user)->postJson(route('workflows.formula-check', $workflow), $body)->assertOk()->json();
        $data = [
            'trigger' => ['order' => ['total' => 120, 'name' => 'Bo']],
            'steps' => ['fetch' => ['items' => [1, 2, 3]]],
        ];

        $answer = $check(['kind' => 'formula', 'expression' => 'trigger.order.total * 2', ...$data]);
        $this->assertTrue($answer['worked']);
        $this->assertEquals(240, $answer['value']);
        $this->assertNull($answer['problem']);
        $this->assertSame('if(test, yes, no)', $answer['functions']['if']);

        $this->assertSame(3, (int) $check(['kind' => 'formula', 'expression' => 'len(node("fetch").items)', ...$data])['value']);
        $this->assertSame('Hi Bo, 120 at https://test.example', $check(['kind' => 'template', 'expression' => 'Hi {{ trigger.order.name }}, {{ trigger.order.total }} at {{ env.api }}', ...$data])['value']);
        // A template of one formula keeps its answer as it is
        $this->assertSame([1, 2, 3], $check(['kind' => 'template', 'expression' => '{{ node("fetch").items }}', ...$data])['value']);

        $empty = $check(['kind' => 'formula', 'expression' => '', ...$data]);
        $this->assertFalse($empty['worked']);
        $this->assertNull($empty['problem']);
    }

    public function test_what_is_wrong_is_said()
    {
        $user = User::factory()->create();
        $workflow = $this->workflow($user);
        $this->actingAs($user);

        $slip = $this->postJson(route('workflows.formula-check', $workflow), ['kind' => 'formula', 'expression' => 'trigger.total *', 'trigger' => ['total' => 1]])->json();
        $this->assertFalse($slip['worked']);
        $this->assertNotNull($slip['problem']);

        $this->assertNotNull($this->postJson(route('workflows.formula-check', $workflow), ['kind' => 'template', 'expression' => 'Hi {{ trigger.name', 'trigger' => []])->json('problem'));
        $this->postJson(route('workflows.formula-check', $workflow), ['kind' => 'sideways', 'expression' => '1'])->assertUnprocessable();
    }

    public function test_someone_who_may_not_see_the_workflow_gets_nothing()
    {
        $workflow = $this->workflow(User::factory()->create());

        $this->actingAs(User::factory()->create())
            ->postJson(route('workflows.formula-check', $workflow), ['kind' => 'formula', 'expression' => '1'])
            ->assertForbidden();
    }
}
