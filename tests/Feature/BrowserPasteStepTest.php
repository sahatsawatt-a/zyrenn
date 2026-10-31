<?php

namespace Tests\Feature;

use App\Jobs\RunBrowserChecks;
use App\Models\Browser\BrowserSuite;
use App\Models\User;
use App\Support\Browser\BrowserCheck;
use App\Support\Browser\SuiteRun;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\Client\Request;
use Illuminate\Support\Facades\Http;
use Tests\TestCase;

/**
 * A paste: the text put in as the clipboard would, at a thing named or at
 * whatever has the caret. Kept with only what it says, said in words, its
 * text needed, and sent to the browser with any hidden value filled in.
 */
class BrowserPasteStepTest extends TestCase
{
    use RefreshDatabase;

    private function suiteOf(User $user): BrowserSuite
    {
        $suite = (new BrowserSuite(['title' => 'Notes', 'checks' => []]))->ownedBy($user, $user);
        $suite->save();

        return $suite;
    }

    public function test_a_paste_is_kept_with_what_it_says_and_said_in_words()
    {
        $user = User::factory()->create();
        $suite = $this->suiteOf($user);

        $this->actingAs($user)->patchJson(route('checks.suites.update', $suite), ['checks' => [['id' => 'paste', 'title' => 'Paste', 'steps' => [
            ['do' => 'open', 'url' => 'https://example.com'],
            ['do' => 'paste', 'text' => 'https://example.com/', 'url' => 'left over', 'key' => 'Enter'],
            ['do' => 'paste', 'target' => 'Write here', 'selector' => '.editor p', 'frame' => '#doc', 'nth' => 2, 'text' => 'Hello'],
        ]]]])->assertOk();

        $steps = $this->withoutStepIds($suite->fresh()->checks[0]['steps']);
        $this->assertSame([
            ['do' => 'open', 'url' => 'https://example.com'],
            // Into whatever has the caret: no target
            ['do' => 'paste', 'target' => '', 'text' => 'https://example.com/'],
            ['do' => 'paste', 'target' => 'Write here', 'text' => 'Hello', 'frame' => '#doc', 'selector' => '.editor p', 'nth' => '2'],
        ], $steps);
        $this->assertSame([
            'Open example.com',
            'Paste "https://example.com/"',
            'Paste "Hello" into the 2nd "Write here"',
        ], array_map(BrowserCheck::say(...), $steps));
        $this->assertNull(BrowserCheck::unready(['title' => 'Paste', 'steps' => $steps]));
    }

    public function test_a_paste_needs_its_text_and_is_no_device_step()
    {
        $missing = fn (array $step) => BrowserCheck::unready(['title' => 'Paste', 'steps' => [['do' => 'open', 'url' => 'https://a.example'], $step]]);
        $this->assertSame('Paste, step 2: say what to paste', $missing(['do' => 'paste', 'target' => 'Body']));
        $this->assertSame('Paste, step 2: say what to paste', $missing(['do' => 'paste', 'text' => '   ']));
        $this->assertNull($missing(['do' => 'paste', 'text' => 'Hi']));
        $this->assertSame('Paste, step 1: a device cannot "Paste": that is done in a browser', BrowserCheck::unready(['title' => 'Paste', 'device' => 'any', 'steps' => [['do' => 'paste', 'text' => 'Hi']]]));

        $rules = BrowserCheck::stepRules('steps');
        $this->assertTrue(validator(['steps' => [['do' => 'paste']]], $rules)->errors()->has('steps.0.text'));
        $this->assertTrue(validator(['steps' => [['do' => 'paste', 'text' => str_repeat('a', 2001)]]], $rules)->errors()->has('steps.0.text'));
        $this->assertFalse(validator(['steps' => [['do' => 'paste', 'text' => str_repeat('a', 2000)]]], $rules)->fails());
        // Half-written, as a suite keeps it while it is written
        $this->assertFalse(validator(['steps' => [['do' => 'paste']]], BrowserCheck::stepRules('steps', complete: false))->fails());
    }

    public function test_the_browser_is_sent_the_paste_with_its_hidden_value_filled_in()
    {
        Http::fake(['chrome:3000/check' => Http::response([
            'steps' => [['ok' => true, 'took' => 300], ['ok' => true, 'took' => 40]],
            'url' => 'https://example.com/',
            'title' => 'Example',
            'refused' => [],
        ])]);
        $user = User::factory()->create();
        $suite = $this->suiteOf($user);
        $suite->take(['checks' => [['id' => 'paste', 'title' => 'Paste', 'steps' => [
            ['do' => 'open', 'url' => 'https://example.com'],
            ['do' => 'paste', 'target' => 'Code', 'text' => '{{code}}'],
        ]]], 'values' => [['name' => 'code', 'value' => '123456']]])->save();
        $run = $suite->runs()->create(['created_by' => $user->id, 'settings' => SuiteRun::settings('quick')]);

        (new RunBrowserChecks($run->id))->handle();

        // What it says never shows the hidden value
        Http::assertSent(fn (Request $request) => str_ends_with($request->url(), '/check')
            && $request['steps'][1] === ['do' => 'paste', 'target' => 'Code', 'text' => '123456', 'say' => 'Paste "{{code}}" into "Code"']);
    }
}
