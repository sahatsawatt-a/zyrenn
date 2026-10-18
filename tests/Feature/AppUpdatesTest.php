<?php

namespace Tests\Feature;

use App\Events\AppUpdated;
use App\Http\Middleware\HandleInertiaRequests;
use Illuminate\Broadcasting\Channel;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Event;
use Tests\TestCase;

/**
 * Zyrenn built again: every open page is told (bin/deploy runs app:updated),
 * and a page back from sleep can ask which build is out, so one on an older
 * build reloads itself (resources/js/lib/appUpdates.ts).
 */
class AppUpdatesTest extends TestCase
{
    use RefreshDatabase;

    private function built(?string $build): void
    {
        $this->app->instance(HandleInertiaRequests::class, new class($build) extends HandleInertiaRequests
        {
            public function __construct(private ?string $build) {}

            public function version(Request $request): ?string
            {
                return $this->build;
            }
        });
    }

    public function test_every_open_page_is_told_of_a_new_build()
    {
        Event::fake([AppUpdated::class]);
        $this->built('build-2');

        $this->artisan('app:updated')
            ->expectsOutputToContain('build build-2 is out')
            ->assertSuccessful();

        Event::assertDispatched(AppUpdated::class, fn (AppUpdated $event) => $event->build === 'build-2' && $event->only === null);
    }

    public function test_on_the_public_channel_with_only_the_build()
    {
        $event = new AppUpdated('build-2');

        $this->assertEquals(new Channel('app'), $event->broadcastOn());
        $this->assertSame('app.updated', $event->broadcastAs());
        $this->assertSame(['build' => 'build-2', 'only' => null], $event->broadcastWith());
    }

    public function test_nothing_is_told_where_nothing_is_built()
    {
        Event::fake([AppUpdated::class]);
        $this->built(null);

        $this->artisan('app:updated')->assertFailed();

        Event::assertNotDispatched(AppUpdated::class);
    }

    public function test_a_page_asks_which_build_is_out_without_signing_in()
    {
        $this->built('build-2');

        $this->getJson(route('version'))
            ->assertOk()
            ->assertExactJson(['build' => 'build-2'])
            ->assertHeader('Cache-Control', 'no-store, private');
    }
}
