<?php

namespace Tests\Feature;

use App\Mcp\Servers\UserServer;
use App\Mcp\Tools\Designs\CreateDesign;
use App\Mcp\Tools\Designs\GetDesign;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Testing\Fluent\AssertableJson;
use Tests\TestCase;

/**
 * A joint that moves with nothing real to move it (#166) is answered over
 * MCP as "undriven" -- the design is kept all the same -- and one moved by
 * a library servo, or by hand, isn't.
 */
class DesignUndrivenTest extends TestCase
{
    use RefreshDatabase;

    private const BASE = "base: fixed\nfoot: box 40, 40, 10\narm: box 10, 10, 60 at 0, 0, 10\nservo: component system:sg90 at 0, 0, 5\n";

    public function test_get_design_says_which_joints_nothing_real_moves()
    {
        $user = User::factory()->create();

        UserServer::actingAs($user)->tool(CreateDesign::class, ['title' => 'Loose', 'source' => self::BASE."shoulder: joint hinge y at 0, 0, 10 parts arm\n"])->assertOk();
        UserServer::actingAs($user)->tool(CreateDesign::class, ['title' => 'Driven', 'source' => self::BASE."shoulder: joint hinge y at 0, 0, 10 parts arm by servo\n"])->assertOk();

        UserServer::actingAs($user)->tool(GetDesign::class, ['ref_id' => $user->designs()->where('title', 'Loose')->value('ref_id')])
            ->assertOk()
            ->assertStructuredContent(fn (AssertableJson $json) => $json
                ->where('undriven.0.line', 5)
                ->where('undriven.0.message', fn (string $message) => str_starts_with($message, 'shoulder turns, but nothing real turns it'))
                ->etc());

        UserServer::actingAs($user)->tool(GetDesign::class, ['ref_id' => $user->designs()->where('title', 'Driven')->value('ref_id')])
            ->assertOk()
            ->assertStructuredContent(fn (AssertableJson $json) => $json->missing('undriven')->etc());
    }
}
