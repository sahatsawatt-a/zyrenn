<?php

namespace Tests\Feature;

use App\Jobs\RunBrowserChecks;
use App\Mcp\Servers\UserServer;
use App\Mcp\Tools\BrowserChecks\SaveBrowserCheck;
use App\Mcp\Tools\Devices\CloseDevice;
use App\Mcp\Tools\Devices\DoDeviceStep;
use App\Mcp\Tools\Devices\ListDevices;
use App\Mcp\Tools\Devices\LookAtScreen;
use App\Mcp\Tools\Devices\OpenDevice;
use App\Models\Browser\BrowserSuite;
use App\Models\Drive\DriveFile;
use App\Models\Project;
use App\Models\User;
use App\Support\Browser\BrowserCheck;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\Client\Request;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Storage;
use Illuminate\Testing\Fluent\AssertableJson;
use Tests\TestCase;

/**
 * Device checks: a suite's check done on a real Android device on the
 * server's machine (docker/android) rather than in its browser -- its own
 * steps (open an app, install one, clear its data, set the device) beside
 * the browser's that make sense on a screen, run, filmed and logged as any
 * check is. For the app's admins alone.
 */
class DeviceChecksTest extends TestCase
{
    use RefreshDatabase;

    private const FILM = 'data:video/mp4;base64,AAAAIGZ0eXBpc29tAAACAGlzb21pc28yYXZjMW1wNDE=';

    private const TAB = ['serial' => 'R52M30ABCDE', 'model' => 'SM-T835', 'android' => '10'];

    protected function setUp(): void
    {
        parent::setUp();

        config(['services.android.url' => 'http://android:3000']);
    }

    private function admin(): User
    {
        return User::factory()->create(['is_admin' => true]);
    }

    /** @param  list<array<string, mixed>>  $steps */
    private function deviceSuite(User|Project $owner, User $by, array $steps): BrowserSuite
    {
        $suite = (new BrowserSuite([
            'title' => 'POS',
            'checks' => [['id' => 'back', 'title' => 'Back buttons', 'device' => 'SM-T835', 'log_tag' => 'FBMS', 'steps' => $steps]],
        ]))->ownedBy($owner, $by);
        $suite->save();

        return $suite;
    }

    public function test_a_device_check_has_a_devices_steps_and_says_what_each_lacks()
    {
        $device = fn (array $steps) => BrowserCheck::unready(['title' => 'Back buttons', 'steps' => $steps, 'device' => 'any']);
        $browser = fn (array $steps) => BrowserCheck::unready(['title' => 'Shop', 'steps' => $steps]);

        $this->assertNull($device([
            ['do' => 'launch', 'text' => 'fbms.app/fbms.android.MainActivity'],
            ['do' => 'set', 'target' => 'width', 'text' => 'phone'],
            ['do' => 'click', 'target' => 'Pair this device'],
            ['do' => 'see', 'target' => 'Pair with a branch'],
            ['do' => 'back'],
            ['do' => 'clear', 'text' => 'fbms.app'],
        ]));
        $this->assertSame('Back buttons, step 1: a device cannot "Open a page": that is done in a browser', $device([['do' => 'open', 'url' => 'https://example.com']]));
        $this->assertSame('Back buttons, step 1: say which app, by its package: "com.example.app"', $device([['do' => 'launch', 'text' => 'the POS']]));
        $this->assertSame('Back buttons, step 1: choose the app to install, an .apk in the Drive', $device([['do' => 'install']]));
        $this->assertSame('Back buttons, step 1: say what to set: airplane, wifi, rotation, width, touches', $device([['do' => 'set', 'target' => 'bluetooth', 'text' => 'on']]));
        $this->assertSame('Back buttons, step 1: say what to set it to: on, off', $device([['do' => 'set', 'target' => 'airplane', 'text' => 'sideways']]));
        $this->assertSame('Shop, step 2: "Open an app" is done on a device: make it a device check', $browser([['do' => 'open', 'url' => 'https://example.com'], ['do' => 'launch', 'text' => 'fbms.app']]));

        $this->assertSame('Open the app "fbms.app"', BrowserCheck::say(['do' => 'launch', 'text' => 'fbms.app']));
        $this->assertSame('Turn airplane mode on', BrowserCheck::say(['do' => 'set', 'target' => 'airplane', 'text' => 'on']));
        $this->assertSame('Make the screen a phone\'s width', BrowserCheck::say(['do' => 'set', 'target' => 'width', 'text' => 'phone']));
        $this->assertSame('Clear the data of "fbms.app"', BrowserCheck::say(['do' => 'clear', 'text' => 'fbms.app']));
    }

    public function test_a_device_check_is_kept_with_its_device_and_log_tag()
    {
        $admin = $this->admin();
        $suite = $this->deviceSuite($admin, $admin, []);

        $this->actingAs($admin)->patchJson(route('checks.suites.update', $suite), [
            'checks' => [['id' => 'back', 'title' => 'Back buttons', 'device' => 'SM-T835', 'log_tag' => 'FBMS', 'steps' => [
                ['do' => 'launch', 'text' => 'fbms.app', 'target' => 'left over'],
                ['do' => 'set', 'target' => 'airplane', 'text' => 'on'],
            ]]],
        ])->assertOk();

        $check = $suite->fresh()->checks[0];
        $this->assertSame('SM-T835', $check['device']);
        $this->assertSame('FBMS', $check['log_tag']);
        $this->assertSame([
            ['do' => 'launch', 'text' => 'fbms.app'],
            ['do' => 'set', 'target' => 'airplane', 'text' => 'on'],
        ], $this->withoutStepIds($check['steps']));

        $this->actingAs($admin)->patchJson(route('checks.suites.update', $suite), [
            'checks' => [['id' => 'back', 'title' => 'Back buttons', 'device' => 'not a device!', 'steps' => []]],
        ])->assertJsonValidationErrors('checks.0.device');
    }

    public function test_a_run_does_a_device_check_on_the_device_and_keeps_its_film_and_logs()
    {
        Storage::fake(DriveFile::DISK);
        $admin = $this->admin();
        $project = Project::start($admin, 'FBMS');
        $upload = UploadedFile::fake()->create('app-debug.apk', 40);
        $apk = DriveFile::keep($upload->getRealPath(), 'app-debug.apk', $project, null, $admin);
        Http::fake(['android:3000/check' => Http::response([
            'steps' => [['ok' => true, 'took' => 9000], ['ok' => true, 'took' => 1200], ['ok' => false, 'took' => 10000, 'error' => '"Modes" never showed on the screen. The app crashed: see the device\'s log.']],
            'url' => '',
            'title' => 'SM-T835',
            'refused' => [],
            'video' => self::FILM,
            'halted' => false,
            'device' => self::TAB,
            'device_log' => ['crash' => "FATAL EXCEPTION: main\nProcess: fbms.app", 'app' => 'FBMS: back pressed'],
        ])]);
        $suite = $this->deviceSuite($project, $admin, [
            ['do' => 'install', 'file' => $apk->ref_id, 'text' => 'app-debug.apk'],
            ['do' => 'launch', 'text' => 'fbms.app', 'note' => 'The POS, opened fresh.'],
            ['do' => 'see', 'target' => 'Modes'],
        ]);
        $run = $suite->runs()->create(['created_by' => $admin->id, 'settings' => [
            'speed' => 'steady', 'pace' => BrowserCheck::SPEEDS['steady'],
            'captions' => true, 'record' => true, 'keep' => true, 'checks' => [],
        ]]);

        (new RunBrowserChecks($run->id))->handle();

        // The device was asked, with the app to install as a link it fetches from the app
        Http::assertSent(function (Request $request) use ($apk) {
            // (Its film's frames are asked of the media service as well)
            if ($request->url() !== 'http://android:3000/check') {
                return false;
            }

            $steps = $request->data()['steps'];

            return $request->data()['device'] === 'SM-T835'
                && $request->data()['logTag'] === 'FBMS'
                && $request->data()['record'] === true
                && $steps[0]['file']['name'] === 'app-debug.apk'
                && str_contains($steps[0]['file']['url'], "/drive/files/{$apk->ref_id}/signed")
                && $steps[1] === ['do' => 'launch', 'text' => 'fbms.app', 'note' => 'The POS, opened fresh.', 'say' => 'Open the app "fbms.app"'];
        });

        $result = $run->refresh()->results[0];
        $this->assertFalse($result['ok']);
        $this->assertSame('SM-T835', $result['device']['model']);
        $this->assertStringContainsString('FATAL EXCEPTION', $result['device_log']['crash']);
        $this->assertSame('Back buttons.mp4', $result['video']['name']);
        $this->assertSame('failed', $run->state);
    }

    public function test_only_an_admin_runs_a_device_check()
    {
        Http::fake();
        $owner = User::factory()->create();
        $suite = $this->deviceSuite($owner, $owner, [['do' => 'launch', 'text' => 'fbms.app']]);

        // Not started from the page
        $this->actingAs($owner)->postJson(route('checks.runs.store', $suite), ['speed' => 'quick', 'checks' => []])
            ->assertJsonValidationErrors(['checks' => 'only the app\'s admins can run it']);

        // Nor done when its run was started some other way
        $run = $suite->runs()->create(['created_by' => $owner->id, 'settings' => [
            'speed' => 'quick', 'pace' => BrowserCheck::SPEEDS['quick'], 'captions' => false, 'record' => false, 'keep' => false, 'checks' => [],
        ]]);
        (new RunBrowserChecks($run->id))->handle();

        $this->assertSame('Not run: only the app\'s admins can run checks on an Android device.', $run->refresh()->results[0]['problem']);
        Http::assertNothingSent();

        UserServer::actingAs($owner)->tool(ListDevices::class)->assertHasErrors(['Only the app\'s admins']);
        $this->actingAs($owner)->getJson(route('checks.devices'))->assertJsonValidationErrors('device');
    }

    public function test_an_admin_lists_the_devices_and_looks_at_a_screen()
    {
        Http::fake([
            'android:3000/devices' => Http::response(['devices' => [
                [...self::TAB, 'state' => 'device', 'ready' => true, 'via' => 'usb', 'battery' => 81],
                ['serial' => 'R58X', 'state' => 'unauthorized', 'ready' => false, 'via' => 'usb', 'model' => null, 'problem' => 'It has not allowed this computer yet.'],
            ]]),
            'android:3000/look' => Http::response([
                'url' => '', 'title' => 'fbms.app', 'refused' => [], 'below' => 0,
                'things' => [['kind' => 'button', 'name' => 'Pair this device', 'count' => 1, 'box' => ['x' => 1, 'y' => 2, 'w' => 3, 'h' => 4]]],
                'shot' => 'data:image/jpeg;base64,/9j/4AAQ', 'size' => ['width' => 1280, 'height' => 800], 'device' => self::TAB,
            ]),
        ]);
        $admin = $this->admin();

        $this->actingAs($admin)->getJson(route('checks.devices'))
            ->assertOk()
            ->assertJsonPath('devices.0.model', 'SM-T835')
            ->assertJsonPath('devices.1.ready', false);

        UserServer::actingAs($admin)->tool(LookAtScreen::class, ['device' => 'SM-T835'])
            ->assertOk()
            ->assertStructuredContent(fn (AssertableJson $json) => $json
                ->where('app', 'fbms.app')
                ->where('things', [['kind' => 'button', 'name' => 'Pair this device']])
                ->etc());
        Http::assertSent(fn (Request $request) => $request->url() === 'http://android:3000/look' && $request->data() === ['device' => 'SM-T835']);
    }

    public function test_a_device_check_is_built_on_the_device_a_step_at_a_time()
    {
        $id = '7c9e6679-7425-40de-944b-e07fc1f90ae7';
        $screen = ['url' => '', 'title' => 'fbms.app', 'refused' => [], 'below' => 0, 'shot' => null, 'size' => ['width' => 1280, 'height' => 800], 'device' => self::TAB,
            'things' => [['kind' => 'button', 'name' => '← Back', 'count' => 1, 'box' => ['x' => 0, 'y' => 0, 'w' => 9, 'h' => 9]]]];
        Http::fake([
            'android:3000/live' => Http::response(['id' => $id, 'steps' => [['ok' => true, 'took' => 4000]], ...$screen]),
            "android:3000/live/{$id}/step" => Http::response(['step' => ['ok' => true, 'took' => 900], ...$screen]),
            "android:3000/live/{$id}/close" => Http::response(['ok' => true]),
        ]);
        $admin = $this->admin();
        $suite = (new BrowserSuite(['title' => 'POS', 'checks' => []]))->ownedBy($admin, $admin);
        $suite->save();

        UserServer::actingAs($admin)
            ->tool(OpenDevice::class, ['suite' => 'POS', 'check' => 'Back buttons', 'log_tag' => 'FBMS', 'steps' => [['do' => 'launch', 'text' => 'fbms.app']]])
            ->assertOk()
            ->assertStructuredContent(fn (AssertableJson $json) => $json
                ->where('held', $id)
                ->where('building.device', 'any')
                ->where('building.log_tag', 'FBMS')
                ->where('things', [['kind' => 'button', 'name' => '← Back']])
                ->etc());

        UserServer::actingAs($admin)
            ->tool(DoDeviceStep::class, ['held' => $id, 'step' => ['do' => 'click', 'target' => '← Back'], 'keep' => true])
            ->assertOk()
            ->assertStructuredContent(fn (AssertableJson $json) => $json->where('worked', true)->where('kept', true)->etc());

        $this->assertSame([
            ['do' => 'launch', 'text' => 'fbms.app'],
            ['do' => 'click', 'target' => '← Back'],
        ], $this->withoutStepIds($suite->fresh()->checks[0]['steps']));

        UserServer::actingAs($admin)->tool(CloseDevice::class, ['held' => $id])->assertOk();
        Http::assertSent(fn (Request $request) => $request->url() === "http://android:3000/live/{$id}/close");

        // And named over MCP, a check is made a device check
        UserServer::actingAs($admin)
            ->tool(SaveBrowserCheck::class, ['suite' => 'POS', 'check' => 'Airplane', 'device' => 'SM-T835', 'steps' => [['do' => 'set', 'target' => 'airplane', 'text' => 'on']]])
            ->assertOk()
            ->assertStructuredContent(fn (AssertableJson $json) => $json->where('made.device', 'SM-T835')->etc());
    }
}
