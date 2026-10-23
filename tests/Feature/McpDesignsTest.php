<?php

namespace Tests\Feature;

use App\Mcp\Servers\GlobalServer;
use App\Mcp\Servers\UserServer;
use App\Mcp\Tools\Designs\CreateDesign;
use App\Mcp\Tools\Designs\DeleteDesign;
use App\Mcp\Tools\Designs\GetDesign;
use App\Mcp\Tools\Designs\ListDesignFolders;
use App\Mcp\Tools\Designs\ListDesigns;
use App\Mcp\Tools\Designs\UpdateDesign;
use App\Models\Design\Design;
use App\Models\Project;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Testing\Fluent\AssertableJson;
use Tests\TestCase;

/**
 * The design tools: a design written, read as its sizes and parts, and
 * changed a part or a size at a time, as an assistant drawing one would.
 */
class McpDesignsTest extends TestCase
{
    use RefreshDatabase;

    private const CASE = "let wall = 2 from 1 to 4\nlet w = 60 from 30 to 150\ncase: box w, 40, 25 round 3\ninside: hole box w - 2 * wall, 36, 25 at 0, 0, wall";

    public function test_a_design_is_made_read_and_changed_by_part_and_size()
    {
        $user = User::factory()->create();

        UserServer::actingAs($user)->tool(CreateDesign::class, ['title' => 'Sensor case', 'source' => self::CASE, 'folder' => 'Cases'])
            ->assertStructuredContent(fn (AssertableJson $json) => $json
                ->where('title', 'Sensor case')
                ->where('folder', 'Cases')
                ->where('sizes.1', ['name' => 'w', 'value' => '60', 'from' => '30', 'to' => '150'])
                ->where('parts.1', ['name' => 'inside', 'hole' => true, 'shape' => 'box', 'line' => 'hole box w - 2 * wall, 36, 25 at 0, 0, wall'])
                ->etc());

        $design = $user->designs()->sole();

        UserServer::actingAs($user)->tool(UpdateDesign::class, [
            'ref_id' => $design->ref_id,
            'parts' => ['case' => 'box w, 40, 30 round 3', 'usb' => 'hole box 12, 6, 7 at 0, -20, 6'],
            'sizes' => ['w' => 80],
        ])->assertOk();

        $this->assertSame(
            "let wall = 2 from 1 to 4\nlet w = 80 from 30 to 150\ncase: box w, 40, 30 round 3\ninside: hole box w - 2 * wall, 36, 25 at 0, 0, wall\nusb: hole box 12, 6, 7 at 0, -20, 6",
            $design->refresh()->source,
        );

        UserServer::actingAs($user)->tool(UpdateDesign::class, ['ref_id' => $design->ref_id, 'parts' => ['usb' => null]])->assertOk();
        UserServer::actingAs($user)->tool(GetDesign::class, ['ref_id' => $design->ref_id])
            ->assertStructuredContent(fn (AssertableJson $json) => $json->has('parts', 2)->where('source', $design->refresh()->source)->etc());
    }

    public function test_text_with_problems_is_refused_by_line_and_nothing_changes()
    {
        $user = User::factory()->create();

        UserServer::actingAs($user)->tool(CreateDesign::class, ['title' => 'Bad', 'source' => "case: box 1, 2\nlid: lump"])
            ->assertHasErrors(['line 1: case: box takes width, depth, height', 'line 2:']);
        $this->assertSame(0, $user->designs()->count());

        $design = Design::factory()->for($user)->create(['source' => self::CASE]);

        UserServer::actingAs($user)->tool(UpdateDesign::class, ['ref_id' => $design->ref_id, 'parts' => ['case' => 'box q, 1, 1']])
            ->assertHasErrors(['"q" is not a size of this design']);
        UserServer::actingAs($user)->tool(UpdateDesign::class, ['ref_id' => $design->ref_id, 'sizes' => ['depth' => 3]])
            ->assertHasErrors(['the design has no depth']);
        $this->assertSame(self::CASE, $design->refresh()->source);
    }

    public function test_openscad_is_read_into_a_design_and_what_it_cant_make_is_refused_by_line()
    {
        $user = User::factory()->create();

        UserServer::actingAs($user)->tool(CreateDesign::class, ['title' => 'Plate', 'openscad' => "w = 40; // [20:80]\ndifference() {\n    cube([w, 30, 3]);\n    translate([w / 2, 15, -1]) cylinder(d = 5, h = 5);\n    linear_extrude(4) text(\"A\", size = 5);\n}"])
            ->assertStructuredContent(fn (AssertableJson $json) => $json
                ->where('sizes.0', ['name' => 'w', 'value' => '40', 'from' => '20', 'to' => '80'])
                ->where('parts.1', ['name' => 'cut', 'hole' => true, 'shape' => 'cylinder', 'line' => 'hole cylinder 5, 5 at w / 2, 15, -1'])
                ->has('notes', 1)
                ->etc());
        $this->assertStringStartsWith('// Read from OpenSCAD', $user->designs()->sole()->source);

        UserServer::actingAs($user)->tool(CreateDesign::class, ['title' => 'Round', 'openscad' => "cube(10);\nhull() { sphere(2); }"])
            ->assertHasErrors(['line 2: hull() isn\'t something a Zyrenn design can make yet']);
        $this->assertSame(1, $user->designs()->count());
    }

    public function test_designs_are_listed_and_deleted_and_a_viewer_only_reads_a_project_design()
    {
        $user = User::factory()->create();
        UserServer::actingAs($user)->tool(CreateDesign::class, ['title' => 'Sensor case', 'source' => self::CASE, 'folder' => 'Cases'])->assertOk();
        $design = $user->designs()->sole();

        UserServer::actingAs($user)->tool(ListDesigns::class, ['search' => 'inside'])
            ->assertStructuredContent(fn (AssertableJson $json) => $json
                ->has('designs', 1)
                ->where('designs.0.ref_id', $design->ref_id)
                ->where('designs.0.parts', 2)
                ->etc());
        UserServer::actingAs($user)->tool(ListDesignFolders::class)
            ->assertStructuredContent(fn (AssertableJson $json) => $json->where('folders.0.designs_count', 1)->etc());
        GlobalServer::tool(ListDesigns::class, ['user_id' => $user->id])
            ->assertStructuredContent(fn (AssertableJson $json) => $json->has('designs', 1)->etc());

        UserServer::actingAs($user)->tool(DeleteDesign::class, ['ref_id' => $design->ref_id])->assertOk();
        $this->assertSame(0, $user->designs()->count());

        $project = Project::factory()->create(['name' => 'Workshop']);
        $viewer = User::factory()->create();
        $project->members()->attach($viewer, ['role' => Project::VIEWER]);
        $shared = (new Design(['title' => 'Mount', 'source' => 'a: box 1, 1, 1']))->ownedBy($project, $user);
        $shared->save();

        UserServer::actingAs($viewer)->tool(GetDesign::class, ['ref_id' => $shared->ref_id, 'project' => 'Workshop'])->assertOk();
        UserServer::actingAs($viewer)->tool(UpdateDesign::class, ['ref_id' => $shared->ref_id, 'project' => 'Workshop', 'title' => 'Mine'])
            ->assertHasErrors();
        $this->assertSame('Mount', $shared->refresh()->title);
    }
}
