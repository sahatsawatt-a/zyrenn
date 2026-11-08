<?php

namespace Tests\Feature;

use App\Mcp\Servers\UserServer;
use App\Mcp\Tools\Things\FlashThing;
use App\Mcp\Tools\Things\ListUsbBoards;
use App\Mcp\Tools\Things\ThingSerial;
use App\Models\Thing\Thing;
use App\Models\User;
use App\Support\Things\ThingSetup;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\Client\Request;
use Illuminate\Support\Facades\Http;
use Tests\TestCase;

/**
 * Boards on this machine's own USB, over MCP (#170): listed, a thing's
 * program written to one, a line sent and what it prints read back, its
 * Wi-Fi given without its password ever coming back; admins only.
 */
class ThingServerUsbTest extends TestCase
{
    use RefreshDatabase;

    private const FILES = [['offset' => 4096, 'name' => 'sketch.ino.bootloader.bin', 'data' => 'Ym9vdA=='], ['offset' => 65536, 'name' => 'sketch.ino.bin', 'data' => 'cHJvZ3JhbQ==']];

    protected function setUp(): void
    {
        parent::setUp();

        config(['services.arduino.url' => 'http://arduino:3000', 'things.mqtt_host' => '192.168.1.20']);
        Http::fake([
            'arduino:3000/usb/flash' => Http::response(['ok' => true, 'said' => "Wrote 960016 bytes\nHard resetting via RTS pin..."]),
            'arduino:3000/usb/serial' => fn (Request $request) => Http::response(['lines' => str_starts_with((string) $request['send'], 'join ')
                ? ['wifi: joining "Bench Wi-Fi"', 'zyrenn: logged in', $request['send']]
                : ['status: wifi joined 10.16.203.77, zyrenn logged in (state 0)']]),
            'arduino:3000/usb' => Http::response(['boards' => [['port' => '/dev/ttyUSB0', 'id' => 'usb-Silicon_Labs_CP2102_USB_to_UART-if00-port0']]]),
            'arduino:3000/compile' => Http::response(['flash' => 1004095, 'ram' => 51324, 'files' => self::FILES]),
        ]);
    }

    private function thing(User $user): Thing
    {
        $thing = (new Thing(['name' => 'Bench']))->ownedBy($user, $user);
        $thing->save();
        ThingSetup::save($thing, [['name' => 'relay', 'kind' => 'relay', 'pins' => ['signal' => 26]]]);

        return $thing->refresh();
    }

    public function test_an_admin_lists_writes_to_and_talks_to_a_board_on_this_machines_usb(): void
    {
        $admin = User::factory()->create(['is_admin' => true]);
        $thing = $this->thing($admin);

        $this->assertSame([['port' => '/dev/ttyUSB0', 'id' => 'usb-Silicon_Labs_CP2102_USB_to_UART-if00-port0']], $this->mcpAnswer($admin, ListUsbBoards::class)['boards']);

        // Its program, compiled with its secret in, written to that port
        $flashed = $this->mcpAnswer($admin, FlashThing::class, ['ref_id' => $thing->ref_id, 'port' => '/dev/ttyUSB0']);
        $this->assertTrue($flashed['ok']);
        Http::assertSent(fn (Request $request) => str_ends_with($request->url(), '/usb/flash')
            && $request['port'] === '/dev/ttyUSB0' && $request['board'] === 'esp32' && $request['files'] === self::FILES);
        Http::assertSent(fn (Request $request) => str_ends_with($request->url(), '/compile')
            && str_contains($request['sketch'], "THING_SECRET = \"{$thing->secret}\""));

        // A line, and what it prints
        $said = $this->mcpAnswer($admin, ThingSerial::class, ['port' => '/dev/ttyUSB0', 'send' => 'status', 'seconds' => 1]);
        $this->assertSame(['status: wifi joined 10.16.203.77, zyrenn logged in (state 0)'], $said['lines']);

        // Its Wi-Fi: sent to the board, never in the answer
        $joined = $this->mcpAnswer($admin, ThingSerial::class, ['port' => '/dev/ttyUSB0', 'wifi' => ['name' => 'Bench Wi-Fi', 'password' => 'not-in-answers']]);
        Http::assertSent(fn (Request $request) => str_ends_with($request->url(), '/usb/serial') && $request['send'] === 'join Bench Wi-Fi | not-in-answers');
        $this->assertStringNotContainsString('not-in-answers', json_encode($joined, JSON_THROW_ON_ERROR));
        $this->assertSame('join Bench Wi-Fi | ••••••••', $joined['sent']);
        $this->assertContains('zyrenn: logged in', $joined['lines']);
    }

    public function test_only_admins_and_only_usb_ports(): void
    {
        $user = User::factory()->create();
        $thing = $this->thing($user);

        UserServer::actingAs($user)->tool(ListUsbBoards::class)->assertHasErrors(['Only an admin']);
        UserServer::actingAs($user)->tool(FlashThing::class, ['ref_id' => $thing->ref_id, 'port' => '/dev/ttyUSB0'])->assertHasErrors(['Only an admin']);
        UserServer::actingAs($user)->tool(ThingSerial::class, ['port' => '/dev/ttyUSB0'])->assertHasErrors(['Only an admin']);
        Http::assertNothingSent();

        $admin = User::factory()->create(['is_admin' => true]);
        UserServer::actingAs($admin)->tool(ThingSerial::class, ['port' => '/etc/passwd'])->assertHasErrors();
        UserServer::actingAs($admin)->tool(ThingSerial::class, ['port' => '/dev/ttyUSB0', 'wifi' => ['name' => 'a|b', 'password' => 'longenough']])->assertHasErrors(['without |']);
        Http::assertNothingSent();
    }
}
