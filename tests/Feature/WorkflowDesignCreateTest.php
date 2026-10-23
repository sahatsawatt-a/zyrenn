<?php

namespace Tests\Feature;

use App\Models\User;
use App\Models\Workflow\Workflow;
use App\Models\Workflow\WorkflowNodeRun;
use App\Models\Workflow\WorkflowRun;
use App\Models\Workflow\WorkflowVersion;
use App\Support\Workflow\Engine;
use App\Support\Workflow\NodeStatus;
use App\Support\Workflow\References;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

/**
 * Create a design from a workflow: the design's own text, or OpenSCAD read
 * into one -- told which, or telling by looking.
 */
class WorkflowDesignCreateTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();

        config(['queue.default' => 'database']);
    }

    /** @param  array<string, mixed>  $settings */
    private function step(User $user, array $settings): WorkflowNodeRun
    {
        $nodes = [
            ['id' => 'start', 'key' => 'start', 'type' => 'trigger.manual', 'position' => ['x' => 0, 'y' => 0], 'config' => ['payload' => '{}']],
            ['id' => 'make', 'key' => 'make', 'type' => 'design.create', 'position' => ['x' => 300, 'y' => 0], 'config' => ['title' => 'Plate', 'folder' => 'From chat', ...$settings]],
        ];
        $workflow = Workflow::factory()->for($user)->steps($nodes, [['id' => 'e', 'source' => 'start', 'sourceHandle' => 'out', 'target' => 'make']])->create();
        $this->assertSame([], References::allProblems($workflow));
        $run = Engine::start($workflow, $workflow->freeze(WorkflowVersion::TEST, $user), $user, triggerData: []);
        $this->work();

        return WorkflowRun::find($run->id)->steps()->where('node_key', 'make')->sole();
    }

    public function test_a_designs_own_text_is_made_a_design()
    {
        $user = User::factory()->create();

        $made = $this->step($user, ['source' => "plate: box 40, 30, 3\nhole: hole cylinder 5, 9 at 0, 0, -3"]);

        $this->assertSame(NodeStatus::Succeeded, $made->status, json_encode($made->error));
        $this->assertTrue($made->output['valid']);
        $this->assertSame("plate: box 40, 30, 3\nhole: hole cylinder 5, 9 at 0, 0, -3", $user->designs()->sole()->source);
        $this->assertSame('From chat', $user->designs()->sole()->folder->name);
    }

    public function test_openscad_is_read_into_a_design_when_seen_or_told()
    {
        $user = User::factory()->create();
        $scad = "w = 40;\ndifference() {\n    cube([w, 30, 3]);\n    translate([w / 2, 15, -1]) cylinder(d = 5, h = 5);\n}";

        $seen = $this->step($user, ['source' => $scad]);
        $this->assertTrue($seen->output['valid'], json_encode($seen->output));
        $this->assertStringContainsString('cut: hole cylinder 5, 5 at w / 2, 15, -1', $seen->output['source']);
        $this->assertSame($seen->output['source'], $user->designs()->sole()->source);

        // What it can't make: by its OpenSCAD line, and nothing kept
        $refused = $this->step($user, ['source' => "cube(10);\nminkowski() { cube(2); sphere(1); }", 'written' => 'openscad']);
        $this->assertFalse($refused->output['valid']);
        $this->assertSame("OpenSCAD line 2: minkowski() isn't something a Zyrenn design can make yet", $refused->output['error_summary']);
        $this->assertSame(1, $user->designs()->count());

        // Told it is a design's own, OpenSCAD is read as that, and refused
        $own = $this->step($user, ['source' => $scad, 'written' => 'design']);
        $this->assertFalse($own->output['valid']);
    }
}
