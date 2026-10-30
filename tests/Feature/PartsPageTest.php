<?php

namespace Tests\Feature;

use App\Mcp\Servers\UserServer;
use App\Mcp\Tools\Boards\GetPart;
use App\Models\Design\Design;
use App\Models\Design\PartData;
use App\Models\User;
use App\Support\Board\Parts;
use App\Support\Design\SystemParts;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Testing\Fluent\AssertableJson;
use Inertia\Testing\AssertableInertia as Assert;
use Tests\TestCase;

/**
 * The Parts page: every part in one place, read by anyone, changed in place
 * by the app's admins -- what it is (PartData), its drawing (PartArt,
 * ModelStoreTest), its 3D design -- kept for everyone over its record.
 */
class PartsPageTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();

        $this->withoutVite();
    }

    private function admin(): User
    {
        return User::factory()->create(['is_admin' => true]);
    }

    public function test_anyone_reads_it_and_only_an_admin_may_change_it()
    {
        $someone = User::factory()->create();

        $this->actingAs($someone)->get(route('parts.index', 'bb_led'))
            ->assertInertia(fn (Assert $page) => $page
                ->component('parts/Index')
                ->where('picked', 'bb_led')
                ->where('canEdit', false));

        $this->actingAs($someone)->putJson(route('parts.data.save', 'bb_led'), ['limits' => ['current' => '25mA']])->assertForbidden();
        $this->actingAs($someone)->putJson(route('parts.model.save', 'bb_led'), ['title' => 'LED', 'source' => 'body: sphere 5'])->assertForbidden();
        $this->actingAs($someone)->deleteJson(route('parts.data.reset', 'bb_led'))->assertForbidden();

        $this->actingAs($this->admin())->get(route('parts.index'))
            ->assertInertia(fn (Assert $page) => $page->where('picked', null)->where('canEdit', true));
        // A symbol, and the parts used as it, by its name
        $this->actingAs($someone)->get('/parts/symbol:resistor')
            ->assertInertia(fn (Assert $page) => $page->where('picked', 'symbol:resistor'));
        $this->assertSame(0, PartData::query()->count());
    }

    public function test_an_admin_changes_what_a_part_is_for_everyone_and_puts_it_back()
    {
        $admin = $this->admin();
        $before = SystemParts::version();

        $this->actingAs($admin)->putJson(route('parts.data.save', 'bb_resistor'), [
            'ratings' => [['label' => 'Power', 'value' => '1 W']],
            'limits' => ['power' => '1W', 'current' => ''],
        ])->assertOk()->assertJsonPath('version', SystemParts::version());

        // Kept over the record, each field whole; served to every page, and read by MCP
        $this->assertNotSame($before, SystemParts::version());
        $this->assertSame(['power' => '1W'], SystemParts::served()['data']['bb_resistor']['limits']);
        $this->assertSame(['power' => '1W'], Parts::current()['bb_resistor']['limits']);
        $this->assertSame('0.25W', Parts::records()['bb_resistor']['limits']['power']);

        UserServer::actingAs($admin)->tool(GetPart::class, ['part' => 'bb_resistor'])->assertOk()
            ->assertStructuredContent(fn (AssertableJson $json) => $json
                ->where('limits', ['power' => '1W'])
                ->where('ratings', [['label' => 'Power', 'value' => '1 W']])
                ->etc());

        // Who changed it, on the page
        $this->actingAs($admin)->get(route('parts.index', 'bb_resistor'))
            ->assertInertia(fn (Assert $page) => $page->where('edited.data.bb_resistor.by', $admin->name));

        // Changed again: what is sent stands over what was, the rest stays
        $this->actingAs($admin)->putJson(route('parts.data.save', 'bb_resistor'), ['use' => 'Holds current back.'])->assertOk();
        $this->assertSame(['power' => '1W'], Parts::current()['bb_resistor']['limits']);
        $this->assertSame('Holds current back.', Parts::current()['bb_resistor']['use']);

        $this->actingAs($admin)->deleteJson(route('parts.data.reset', 'bb_resistor'))->assertOk();
        $this->assertSame(['power' => '0.25W'], Parts::current()['bb_resistor']['limits']);
    }

    public function test_what_could_not_be_a_part_is_said_and_not_kept()
    {
        $admin = $this->admin();

        $this->actingAs($admin)->putJson(route('parts.data.save', 'bb_led'), ['limits' => ['current' => 'lots']])
            ->assertUnprocessable()->assertJsonValidationErrors('limits.current');
        $this->actingAs($admin)->putJson(route('parts.data.save', 'bb_led'), ['variants' => ['purple' => ['drop' => '3V']]])
            ->assertUnprocessable()->assertJsonValidationErrors('variants');
        $this->actingAs($admin)->putJson(route('parts.data.save', 'bb_nothing'), ['use' => 'x'])->assertNotFound();

        // A colour it has, given its own volts: kept
        $this->actingAs($admin)->putJson(route('parts.data.save', 'bb_led'), ['variants' => [
            'blue' => ['drop' => '3.2V', 'ratings' => [['label' => 'Forward voltage', 'value' => '3.2 V']]],
        ]])->assertOk();
        $this->assertSame('3.2V', Parts::current()['bb_led']['variants']['blue']['drop']);
        $this->assertSame(1, PartData::query()->count());
    }

    public function test_an_admin_writes_a_parts_3d_design_in_place()
    {
        $admin = $this->admin();

        $this->actingAs($admin)->putJson(route('parts.model.save', 'bb_led'), ['title' => 'LED in 3D', 'source' => "body: sphere 5\nwrong: box 1"])
            ->assertUnprocessable()->assertJsonValidationErrors('source');
        $this->assertSame(0, Design::query()->count());

        $this->actingAs($admin)->putJson(route('parts.model.save', 'bb_led'), ['title' => 'LED in 3D', 'source' => "// LED\nbody: sphere 5"])->assertOk();
        $this->actingAs($admin)->putJson(route('parts.model.save', 'system:aa_cell'), ['title' => 'AA cell', 'source' => "// AA cell\nbody: cylinder 14, 50"])->assertOk();

        $this->assertSame("// LED\nbody: sphere 5", Design::query()->where('system_name', 'model:bb_led')->value('source'));
        $this->assertArrayHasKey('system:aa_cell', SystemParts::served()['designs']);

        // Written again: the same design, its text changed
        $this->actingAs($admin)->putJson(route('parts.model.save', 'bb_led'), ['title' => 'LED in 3D', 'source' => "// LED\nbody: sphere 6"])->assertOk();
        $this->assertSame(1, Design::query()->where('system_name', 'model:bb_led')->count());
        $this->assertSame("// LED\nbody: sphere 6", SystemParts::served()['designs']['model:bb_led']['source']);

        $this->actingAs($admin)->deleteJson(route('parts.model.reset', 'bb_led'))->assertOk();
        $this->assertSame(0, Design::query()->where('system_name', 'model:bb_led')->count());
    }
}
