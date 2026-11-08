<?php

namespace Tests\Feature;

use App\Mcp\Servers\UserServer;
use App\Mcp\Tools\Designs\GetDesign;
use App\Models\Design\Design;
use App\Models\Project;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Testing\Fluent\AssertableJson;
use Tests\TestCase;

// A robot's program as blocks (#153), kept with its design apart from its text
class DesignProgramTest extends TestCase
{
    use RefreshDatabase;

    /** "when it starts", then drive ahead 0.5: three blocks and a shadow. */
    private function program(): array
    {
        return [
            'blocks' => [
                'blocks' => [
                    'languageVersion' => 0,
                    'blocks' => [[
                        'type' => 'robot_start',
                        'id' => 'start',
                        'next' => ['block' => [
                            'type' => 'robot_drive',
                            'id' => 'drive',
                            'inputs' => [
                                'AHEAD' => ['block' => ['type' => 'math_number', 'id' => 'a', 'fields' => ['NUM' => 0.5]]],
                                'TURN' => ['shadow' => ['type' => 'math_number', 'id' => 't', 'fields' => ['NUM' => 0]]],
                            ],
                        ]],
                    ]],
                ],
            ],
            'pins' => ['left' => ['en' => '5', 'in1' => '7', 'in2' => '8']],
        ];
    }

    public function test_the_owner_keeps_a_program_with_the_design_without_a_new_revision_of_its_text()
    {
        $user = User::factory()->create();
        $design = Design::factory()->for($user)->create();
        $revision = $design->revision;

        $this->actingAs($user)->getJson(route('designs.program.show', $design))
            ->assertOk()->assertExactJson(['program' => null]);

        $this->patchJson(route('designs.program.update', $design), ['program' => $this->program()])
            ->assertOk()->assertExactJson(['blocks' => 3]);

        $this->getJson(route('designs.program.show', $design))
            ->assertOk()
            ->assertJsonPath('program.blocks.blocks.blocks.0.next.block.type', 'robot_drive')
            ->assertJsonPath('program.pins.left.en', '5');
        $this->assertSame($revision, $design->fresh()->revision);
        $this->assertSame(3, Design::blockCount($design->fresh()->program));

        $this->patchJson(route('designs.program.update', $design), ['program' => null])->assertOk();
        $this->assertNull($design->fresh()->program);
    }

    public function test_a_program_needs_its_blocks_an_unos_own_pins_and_no_great_size()
    {
        $user = User::factory()->create();
        $design = Design::factory()->for($user)->create();
        $this->actingAs($user);

        $this->patchJson(route('designs.program.update', $design), ['program' => ['pins' => []]])
            ->assertJsonValidationErrors('program.blocks');
        $this->patchJson(route('designs.program.update', $design), ['program' => ['blocks' => [], 'pins' => ['left' => ['en' => '0']]]])
            ->assertJsonValidationErrors('program.pins.left.en');
        $this->patchJson(route('designs.program.update', $design), ['program' => ['blocks' => ['x' => str_repeat('a', 200001)]]])
            ->assertJsonValidationErrors('program');
        $this->assertNull($design->fresh()->program);
    }

    public function test_a_projects_viewer_reads_its_program_and_only_its_editors_change_it()
    {
        $project = Project::factory()->create();
        $design = Design::factory()->create(['user_id' => null, 'project_id' => $project->id]);
        $viewer = User::factory()->create();
        $editor = User::factory()->create();
        $project->members()->attach($viewer, ['role' => Project::VIEWER]);
        $project->members()->attach($editor, ['role' => Project::EDITOR]);

        $this->actingAs($editor)->patchJson(route('designs.program.update', $design), ['program' => $this->program()])->assertOk();
        $this->actingAs($viewer)->getJson(route('designs.program.show', $design))->assertJsonPath('program.pins.left.in1', '7');
        $this->actingAs($viewer)->patchJson(route('designs.program.update', $design), ['program' => null])->assertForbidden();
        $this->actingAs(User::factory()->create())->getJson(route('designs.program.show', $design))->assertForbidden();
        $this->assertNotNull($design->fresh()->program);
    }

    public function test_get_design_says_only_how_big_its_program_is()
    {
        $user = User::factory()->create();
        $design = Design::factory()->for($user)->create();

        UserServer::actingAs($user)->tool(GetDesign::class, ['ref_id' => $design->ref_id])
            ->assertStructuredContent(fn (AssertableJson $json) => $json->missing('program')->etc());

        $design->forceFill(['program' => $this->program()])->save();

        UserServer::actingAs($user)->tool(GetDesign::class, ['ref_id' => $design->ref_id])
            ->assertStructuredContent(fn (AssertableJson $json) => $json->where('program', '3 blocks, on its Robot view’s Program')->etc());
    }
}
