<?php

namespace Tests\Feature;

use App\Jobs\RunBrowserChecks;
use App\Mcp\Servers\GlobalServer;
use App\Mcp\Servers\UserServer;
use App\Mcp\Tools\BrowserChecks\LookAtPage;
use App\Mcp\Tools\BrowserChecks\SaveBrowserCheck;
use App\Mcp\Tools\BrowserChecks\SaveBrowserSuite;
use App\Models\Browser\BrowserSuite;
use App\Models\User;
use App\Support\Browser\SuiteRun;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\Client\Request;
use Illuminate\Support\Facades\Http;
use Tests\TestCase;

/**
 * Checks on this machine's network -- the app at its own address, without
 * the tunnel -- an admin's alone: only an admin lets a suite onto it, a
 * change to its checks by anyone else takes it off, and the browser is told
 * so for that suite's runs and an admin's own looks and pages.
 */
class BrowserLocalNetworkTest extends TestCase
{
    use RefreshDatabase;

    private const LOCAL = 'http://172.16.15.17:8080/notes';

    private function suite(User $owner): BrowserSuite
    {
        $suite = (new BrowserSuite([
            'title' => 'App at home',
            'checks' => [['id' => 'a', 'title' => 'Notes', 'steps' => [['do' => 'open', 'url' => self::LOCAL]]]],
        ]))->ownedBy($owner, $owner);
        $suite->save();

        return $suite;
    }

    /** The browser, answering every check as done; what it was told is kept by Http. */
    private function browser(): void
    {
        Http::fake([
            'chrome:3000/check' => fn (Request $request) => Http::response([
                'steps' => array_map(fn () => ['ok' => true, 'took' => 100], $request->data()['steps']),
                'url' => self::LOCAL, 'title' => 'Notes', 'refused' => [], 'video' => null,
            ]),
            'chrome:3000/look' => Http::response(['steps' => [['ok' => true, 'took' => 100]], 'url' => self::LOCAL, 'title' => 'Notes', 'refused' => [], 'things' => [], 'below' => 0, 'shot' => null, 'size' => ['width' => 1280, 'height' => 800]]),
            'chrome:3000/live' => Http::response(['id' => 'page-1', 'steps' => [['ok' => true, 'took' => 100]], 'url' => self::LOCAL, 'title' => 'Notes', 'things' => []]),
        ]);
    }

    private function runOf(BrowserSuite $suite, User $by): void
    {
        $run = SuiteRun::start($suite, $by, SuiteRun::settings('quick'));
        (new RunBrowserChecks($run->id))->handle();
    }

    public function test_only_an_admin_lets_a_suite_onto_the_local_network()
    {
        $user = User::factory()->create();
        $admin = User::factory()->create(['is_admin' => true]);
        $suite = $this->suite($admin);
        $theirs = $this->suite($user);

        $this->actingAs($user)->patchJson(route('checks.suites.update', $theirs), ['local' => true])->assertForbidden();
        $this->assertFalse($theirs->refresh()->local());

        $this->actingAs($admin)->patchJson(route('checks.suites.update', $suite), ['local' => true])
            ->assertOk()->assertJsonPath('local', true);
        $this->assertTrue($suite->refresh()->local());

        // Its other settings changed later keep it there
        $this->actingAs($admin)->patchJson(route('checks.suites.update', $suite), ['settings' => ['every' => 'day', 'at' => '09:00']])->assertOk();
        $this->assertTrue($suite->refresh()->local());

        $this->actingAs($admin)->patchJson(route('checks.suites.update', $suite), ['local' => false])->assertJsonPath('local', false);
    }

    public function test_a_change_to_its_checks_by_anyone_not_an_admin_takes_it_off_the_local_network()
    {
        $user = User::factory()->create();
        $admin = User::factory()->create(['is_admin' => true]);
        $suite = $this->suite($user);
        $this->actingAs($admin);
        $suite->onLocalNetwork(true, $admin)->save();

        // An admin changing its checks keeps it there
        $suite->take(['checks' => [['id' => 'a', 'title' => 'Notes', 'steps' => [['do' => 'open', 'url' => self::LOCAL.'/1']]]]])->save();
        $this->assertTrue($suite->refresh()->local());

        $this->actingAs($user)->patchJson(route('checks.suites.update', $suite), ['checks' => [
            ['id' => 'a', 'title' => 'Notes', 'steps' => [['do' => 'open', 'url' => 'http://10.0.0.5/admin']]],
        ]])->assertOk();

        $this->assertFalse($suite->refresh()->local());
    }

    public function test_the_browser_is_let_onto_the_local_network_for_that_suite_alone()
    {
        $this->browser();
        $admin = User::factory()->create(['is_admin' => true]);
        $local = $this->suite($admin);
        $this->actingAs($admin);
        $local->onLocalNetwork(true, $admin)->save();
        $public = $this->suite($admin);

        $this->runOf($local, $admin);
        $this->runOf($public, $admin);

        Http::assertSentCount(2);
        Http::assertSent(fn (Request $request) => str_ends_with($request->url(), '/check') && $request->data()['local'] === true);
        Http::assertSent(fn (Request $request) => str_ends_with($request->url(), '/check') && $request->data()['local'] === false);
    }

    public function test_an_admins_own_looks_and_pages_may_reach_the_local_network_and_no_one_elses()
    {
        $this->browser();
        $user = User::factory()->create();
        $admin = User::factory()->create(['is_admin' => true]);
        $steps = [['do' => 'open', 'url' => self::LOCAL]];

        UserServer::actingAs($admin)->tool(LookAtPage::class, ['steps' => $steps])->assertOk();
        UserServer::actingAs($user)->tool(LookAtPage::class, ['steps' => $steps])->assertOk();
        $this->actingAs($admin)->postJson(route('checks.suites.live', $this->suite($admin)), ['steps' => $steps])->assertOk();

        Http::assertSent(fn (Request $request) => str_ends_with($request->url(), '/look') && $request->data()['local'] === true);
        Http::assertSent(fn (Request $request) => str_ends_with($request->url(), '/look') && $request->data()['local'] === false);
        Http::assertSent(fn (Request $request) => str_ends_with($request->url(), '/live') && $request->data()['local'] === true);
    }

    public function test_over_mcp_an_admin_sets_it_and_no_one_else()
    {
        $user = User::factory()->create();
        $admin = User::factory()->create(['is_admin' => true]);
        $this->suite($user);
        $this->suite($admin);

        UserServer::actingAs($user)->tool(SaveBrowserSuite::class, ['suite' => 'App at home', 'local_network' => true])
            ->assertHasErrors(['Only an admin']);
        UserServer::actingAs($admin)->tool(SaveBrowserSuite::class, ['suite' => 'App at home', 'local_network' => true])
            ->assertOk()->assertSee('local_network');

        $this->assertSame([false, true], BrowserSuite::orderBy('id')->get()->map->local()->all());
    }

    public function test_a_check_saved_over_mcp_keeps_it_on_the_local_network_unless_someone_not_an_admin_saves_it()
    {
        $admin = User::factory()->create(['is_admin' => true]);
        $suite = $this->suite($admin)->onLocalNetwork(true, $admin);
        $suite->save();
        $check = fn (string $title) => ['suite' => 'App at home', 'check' => $title, 'steps' => [['do' => 'open', 'url' => self::LOCAL]]];

        // The admin server, where no one is signed in
        $this->assertNull(auth()->user());
        GlobalServer::tool(SaveBrowserCheck::class, ['user_id' => $admin->id, ...$check('Tables')])->assertOk();
        $this->assertTrue($suite->refresh()->local());

        // An admin's own key, and settings alone given
        UserServer::actingAs($admin)->tool(SaveBrowserCheck::class, $check('Boards'))->assertOk();
        UserServer::actingAs($admin)->tool(SaveBrowserSuite::class, ['suite' => 'App at home', 'tells_me' => true])->assertOk();
        $this->assertTrue($suite->refresh()->local());

        // A change to its checks by someone not an admin: off again
        $user = User::factory()->create();
        $theirs = $this->suite($user);
        $theirs->forceFill(['settings' => [...($theirs->settings ?? []), 'local' => true]])->saveQuietly();
        UserServer::actingAs($user)->tool(SaveBrowserCheck::class, $check('Tables'))->assertOk();
        $this->assertFalse($theirs->refresh()->local());
    }
}
