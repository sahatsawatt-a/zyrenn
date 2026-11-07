<?php

namespace Tests\Feature;

use App\Jobs\RunBrowserChecks;
use App\Mcp\Servers\UserServer;
use App\Mcp\Tools\BrowserChecks\SaveBrowserCheck;
use App\Models\Browser\BrowserSuite;
use App\Models\User;
use App\Support\Browser\BrowserCheck;
use App\Support\Browser\SuiteRun;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\Client\Request;
use Illuminate\Support\Facades\Http;
use Tests\TestCase;

/**
 * A step done in a demo but left out of its film -- setting up, such as
 * putting sample data back: kept on the step when asked for and only then,
 * written over MCP, and sent to the browser, which cuts it out.
 */
class BrowserUnfilmedStepTest extends TestCase
{
    use RefreshDatabase;

    public function test_a_step_is_left_out_of_the_film_only_when_asked()
    {
        $this->assertSame('1', BrowserCheck::only(['do' => 'click', 'target' => 'Reset', 'unfilmed' => true])['unfilmed']);
        $this->assertSame('1', BrowserCheck::only(['do' => 'click', 'target' => 'Reset', 'unfilmed' => '1'])['unfilmed']);

        foreach ([false, null, '0', ''] as $off) {
            $this->assertArrayNotHasKey('unfilmed', BrowserCheck::only(['do' => 'click', 'target' => 'Reset', 'unfilmed' => $off]));
        }

        $this->assertFalse(validator(['steps' => [['do' => 'click', 'target' => 'Reset', 'unfilmed' => 'soon']]], BrowserCheck::stepRules())->passes());
    }

    public function test_written_over_mcp_and_sent_to_the_browser_for_a_demo()
    {
        $user = User::factory()->create();
        (new BrowserSuite(['title' => 'Shop', 'checks' => []]))->ownedBy($user, $user)->save();

        UserServer::actingAs($user)->tool(SaveBrowserCheck::class, ['suite' => 'Shop', 'check' => 'Call a waiter', 'steps' => [
            ['do' => 'open', 'url' => 'https://example.com/'],
            ['do' => 'click', 'target' => 'Reset sample data', 'unfilmed' => true],
            ['do' => 'click', 'target' => 'Call a waiter', 'note' => 'Calling a waiter.'],
        ]])->assertOk();

        $suite = BrowserSuite::firstOrFail();
        $this->assertSame([null, '1', null], array_map(fn (array $step) => $step['unfilmed'] ?? null, $suite->checks[0]['steps']));

        Http::fake(['chrome:3000/check' => fn (Request $request) => Http::response([
            'steps' => array_map(fn () => ['ok' => true, 'took' => 100], $request->data()['steps']),
            'url' => 'https://example.com/', 'title' => 'Shop', 'refused' => [], 'video' => null,
        ])]);
        $run = SuiteRun::start($suite, $user, SuiteRun::settings('steady', captions: true, record: true));
        (new RunBrowserChecks($run->id))->handle();

        Http::assertSent(fn (Request $request) => str_ends_with($request->url(), '/check')
            && array_map(fn (array $step) => $step['unfilmed'] ?? null, $request->data()['steps']) === [null, '1', null]);
        $this->assertTrue($run->refresh()->results[0]['ok']);
    }
}
