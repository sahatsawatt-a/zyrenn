<?php

namespace Tests\Feature;

use App\Mcp\Servers\UserServer;
use App\Mcp\Tools\Designs\GetDesign;
use App\Models\Design\Design;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\Client\Request;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\URL;
use Illuminate\Testing\Fluent\AssertableJson;
use Inertia\Testing\AssertableInertia as Assert;
use Tests\TestCase;

/**
 * A design drawn by the renderer (#99): seen from several sides, or in 3D,
 * for MCP to look its work over with -- and the signed page the renderer,
 * signed in as nobody, builds it on.
 */
class DesignRenderTest extends TestCase
{
    use RefreshDatabase;

    private const PNG = "\x89PNG\r\n\x1a\nfake";

    private function design(User $user): Design
    {
        return Design::factory()->for($user)->create([
            'title' => 'Sensor case',
            'source' => "let w = 60\ncase: box w, 40, 25\ninside: hole box w - 4, 36, 25 at 0, 0, 2",
        ]);
    }

    public function test_get_design_sends_it_seen_from_four_sides_unless_asked_otherwise()
    {
        Http::fake(['chrome:3000/png' => Http::response(self::PNG, 200, ['Content-Type' => 'image/png'])]);
        $user = User::factory()->create();
        $design = $this->design($user);

        UserServer::actingAs($user)
            ->tool(GetDesign::class, ['ref_id' => $design->ref_id, 'image' => true])
            ->assertOk()
            ->assertSee(['"Sensor case", as the app draws it: from the front, the right, the top, and in 3D.', base64_encode(self::PNG)])
            ->assertStructuredContent(fn (AssertableJson $json) => $json->where('source', $design->source)->etc());

        Http::assertSent(fn (Request $request) => str_ends_with($request->url(), '/png')
            && $request['width'] === 1024 && $request['height'] === 1024
            && str_contains($request['url'], "/designs/{$design->ref_id}/render?")
            && str_contains($request['url'], 'views=four')
            && str_contains($request['url'], 'signature='));

        UserServer::actingAs($user)
            ->tool(GetDesign::class, ['ref_id' => $design->ref_id, 'image' => true, 'views' => 'six'])
            ->assertSee('from every side, and in 3D');

        Http::assertSent(fn (Request $request) => $request['width'] === 1200 && str_contains($request['url'], 'views=six'));
    }

    public function test_without_image_it_answers_with_words_alone_and_a_failed_picture_still_answers()
    {
        Http::fake(['chrome:3000/png' => Http::response(['error' => 'down'], 500)]);
        $user = User::factory()->create();
        $design = $this->design($user);

        UserServer::actingAs($user)
            ->tool(GetDesign::class, ['ref_id' => $design->ref_id])
            ->assertOk()
            ->assertDontSee('as the app draws it');
        Http::assertNothingSent();

        UserServer::actingAs($user)
            ->tool(GetDesign::class, ['ref_id' => $design->ref_id, 'image' => true])
            ->assertOk()
            ->assertSee('The picture of the design could not be drawn just now');

        UserServer::actingAs($user)
            ->tool(GetDesign::class, ['ref_id' => $design->ref_id, 'image' => true, 'views' => 'twelve'])
            ->assertHasErrors();
    }

    public function test_the_render_page_is_reached_by_its_signed_link_alone()
    {
        // The page as Inertia names it, built or not
        $this->withoutVite();
        $design = $this->design(User::factory()->create());
        $signed = URL::temporarySignedRoute('designs.render', now()->addMinutes(5), ['design' => $design, 'views' => 'four'], absolute: false);

        // Signed in as nobody, as the renderer is
        $this->get($signed)->assertOk()->assertInertia(fn (Assert $page) => $page
            ->component('designs/Render')
            ->where('source', $design->source)
            ->where('views', 'four'));

        $this->get(route('designs.render', ['design' => $design, 'views' => 'four'], absolute: false))->assertForbidden();
        $this->get(str_replace('views=four', 'views=six', $signed))->assertForbidden();
    }

    public function test_list_pictures_are_taken_again_by_the_renderer()
    {
        Http::fake(['chrome:3000/png' => Http::response(self::PNG, 200, ['Content-Type' => 'image/png'])]);
        $user = User::factory()->create();
        $old = $this->design($user);
        $old->forceFill(['preview' => 'data:image/png;base64,old'])->save();
        $never = $this->design($user);

        $this->artisan('designs:pictures', ['--missing' => true])->assertSuccessful();

        $this->assertSame('data:image/png;base64,old', $old->fresh()->preview);
        $this->assertSame('data:image/png;base64,'.base64_encode(self::PNG), $never->fresh()->preview);
        Http::assertSent(fn (Request $request) => str_contains((string) $request['url'], 'views=list') && $request['width'] === 480 && $request['height'] === 360);

        // A new picture is no change to it: where it stands in "newest first" stays
        $was = $old->fresh()->updated_at;
        $this->travel(1)->hours();
        $this->artisan('designs:pictures')->assertSuccessful();
        $this->assertNotSame('data:image/png;base64,old', $old->fresh()->preview);
        $this->assertEquals($was, $old->fresh()->updated_at);
    }
}
