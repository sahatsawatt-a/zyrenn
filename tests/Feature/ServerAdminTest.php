<?php

namespace Tests\Feature;

use App\Events\AppUpdated;
use App\Http\Controllers\Admin\ServerController;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Event;
use Illuminate\Support\Sleep;
use Inertia\Testing\AssertableInertia as Assert;
use Tests\TestCase;

/**
 * How the app is served, for its admins: the workers, and a slow request
 * beside a quick one. That the slow one holds up nothing is a matter of the
 * server, seen in tests/e2e/app-server.mjs.
 */
class ServerAdminTest extends TestCase
{
    use RefreshDatabase;

    public function test_only_admins_see_it()
    {
        $user = User::factory()->create();

        $this->actingAs($user)->get(route('admin.server.page'))->assertForbidden();
        $this->actingAs($user)->getJson(route('admin.server.slow', ['seconds' => 1]))->assertForbidden();
        $this->actingAs($user)->getJson(route('admin.server.quick'))->assertForbidden();
    }

    public function test_the_page_says_what_serves_the_app()
    {
        $this->withoutVite();
        $admin = User::factory()->create(['is_admin' => true]);

        // Under the test runner nothing is FPM: it says so, with no workers
        $this->actingAs($admin)->get(route('admin.server.page'))
            ->assertInertia(fn (Assert $page) => $page
                ->component('admin/Server')
                ->where('pool.served_by', PHP_SAPI)
                ->where('pool.workers', null));

        $this->actingAs($admin)->getJson(route('admin.server.workers'))->assertOk()->assertJsonPath('served_by', PHP_SAPI);
    }

    public function test_the_update_notice_is_shown_to_the_admin_who_asks_alone()
    {
        Event::fake([AppUpdated::class]);
        $admin = User::factory()->create(['is_admin' => true]);

        $this->actingAs(User::factory()->create())->postJson(route('admin.server.update-notice'))->assertForbidden();
        $this->actingAs($admin)->postJson(route('admin.server.update-notice'))->assertOk();

        Event::assertDispatched(AppUpdated::class, fn (AppUpdated $event) => $event->only === $admin->id && str_starts_with($event->build, 'preview-'));
        Event::assertDispatchedTimes(AppUpdated::class, 1);
    }

    public function test_a_slow_request_takes_as_long_as_asked_and_no_longer_than_the_most()
    {
        Sleep::fake();
        $admin = User::factory()->create(['is_admin' => true]);

        $this->actingAs($admin)->getJson(route('admin.server.slow', ['seconds' => 2]))
            ->assertOk()
            ->assertJsonStructure(['worker', 'took']);
        Sleep::assertSleptTimes(1);
        Sleep::assertSequence([Sleep::for(2)->seconds()]);

        $this->actingAs($admin)->getJson(route('admin.server.slow', ['seconds' => ServerController::MOST_SECONDS + 1]))
            ->assertUnprocessable();
        $this->actingAs($admin)->getJson(route('admin.server.quick'))->assertOk()->assertJsonStructure(['worker']);
    }
}
