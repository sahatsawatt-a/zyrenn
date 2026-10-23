<?php

namespace Tests\Feature;

use App\Mcp\Servers\UserServer;
use App\Mcp\Tools\Designs\GetDesign;
use App\Models\Design\Design;
use App\Models\Project;
use App\Models\User;
use App\Support\Design\Components;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\Client\Request;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\URL;
use Inertia\Testing\AssertableInertia as Assert;
use Tests\TestCase;

/**
 * A design used whole in another ("board: component <ref_id>"): the page
 * that builds it is handed the designs it uses, and those inside them --
 * only the ones whoever is looking may see.
 */
class DesignComponentsTest extends TestCase
{
    use RefreshDatabase;

    /** @return array{User, Design, Design, Design, Design} */
    private function designs(): array
    {
        $user = User::factory()->create();
        $chip = Design::factory()->for($user)->create(['title' => 'Chip', 'source' => 'chip: box 4, 4, 1']);
        $board = Design::factory()->for($user)->create(['title' => 'Board', 'source' => "pcb: box 20, 10, 2\nchip: component {$chip->ref_id} at 0, 0, 2"]);
        $project = Project::factory()->create();
        $project->members()->attach($user, ['role' => Project::VIEWER]);
        $nut = Design::factory()->create(['title' => 'Nut', 'user_id' => null, 'project_id' => $project->id, 'source' => 'nut: cylinder 6, 3']);
        $secret = Design::factory()->create(['title' => 'Not theirs', 'source' => 'x: box 1, 1, 1']);
        $case = Design::factory()->for($user)->create([
            'title' => 'Case',
            'source' => "case: box 40, 30, 10\nboard: component {$board->ref_id} at 0, 0, 2 ghost\nnut: hole component {$nut->ref_id}\nx: component {$secret->ref_id}\nme: component __SELF__",
        ]);
        $case->update(['source' => str_replace('__SELF__', $case->ref_id, $case->source)]);

        return [$user, $case, $board, $chip, $nut];
    }

    public function test_a_design_comes_with_the_designs_it_uses_that_its_viewer_may_see()
    {
        $this->withoutVite();
        [$user, $case, $board, $chip, $nut] = $this->designs();

        $this->actingAs($user)->get(route('designs.show', $case))->assertInertia(fn (Assert $page) => $page
            ->component('designs/Show')
            ->has('components', 3)
            ->where("components.{$board->ref_id}.title", 'Board')
            ->where("components.{$chip->ref_id}.source", 'chip: box 4, 4, 1')
            ->where("components.{$nut->ref_id}.revision", $nut->revision));

        // As a note builds it: the same, nested ones too
        $this->getJson(route('designs.source', $case))
            ->assertOk()
            ->assertJsonCount(3, 'components')
            ->assertJsonPath("components.{$board->ref_id}.title", 'Board');

        $this->assertSame([$chip->ref_id], Components::refs($board->source));
        $this->assertSame([], Components::refs('a: box 1, 1, 1'));
    }

    public function test_the_renderer_sees_them_as_whoever_asked_for_the_picture()
    {
        $this->withoutVite();
        [$user, $case, $board, $chip, $nut] = $this->designs();
        $link = fn (array $more) => URL::temporarySignedRoute('designs.render', now()->addMinutes(5), ['design' => $case, 'views' => 'list', ...$more], absolute: false);

        $this->get($link(['viewer' => $user->id]))->assertOk()->assertInertia(fn (Assert $page) => $page
            ->component('designs/Render')
            ->where('views', 'list')
            ->has('components', 3));

        // For nobody, only what is kept where the design is: not the project's nut
        $this->get($link([]))->assertOk()->assertInertia(fn (Assert $page) => $page
            ->has('components', 2)
            ->missing("components.{$nut->ref_id}"));

        // MCP's picture is drawn as the person asking
        Http::fake(['chrome:3000/png' => Http::response("\x89PNGfake", 200, ['Content-Type' => 'image/png'])]);
        UserServer::actingAs($user)->tool(GetDesign::class, ['ref_id' => $case->ref_id, 'image' => true])->assertOk();
        Http::assertSent(fn (Request $request) => str_contains((string) $request['url'], "viewer={$user->id}"));
    }
}
