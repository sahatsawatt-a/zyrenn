<?php

namespace Tests\Feature;

use App\Mcp\Scopes;
use App\Mcp\Servers\UserServer;
use App\Mcp\Tools\Boards\GetPart;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Testing\Fluent\AssertableJson;
use Tests\TestCase;

/**
 * get-part: the parts a circuit is built from, and what each is rated for,
 * from each part's own record (resources/parts).
 */
class McpGetPartTest extends TestCase
{
    use RefreshDatabase;

    private function answer(User $user, array $arguments): array
    {
        $answer = null;

        UserServer::actingAs($user)->tool(GetPart::class, $arguments)->assertOk()
            ->assertStructuredContent(function (AssertableJson $json) use (&$answer) {
                $answer = $json->toArray();
                $json->etc();
            });

        return $answer;
    }

    public function test_it_lists_the_parts_and_gives_one_with_its_ratings_by_any_name_it_goes_by()
    {
        $user = User::factory()->create();

        $listed = $this->answer($user, [])['parts'];
        $this->assertContains('bb_led', array_column($listed, 'id'));
        $this->assertContains('bb_battery_cr2032', array_column($listed, 'id'));

        $led = $this->answer($user, ['part' => 'led']);
        $this->assertSame(['bb_led', 'led', ['current' => '20mA'], ['current' => '30mA']], [$led['id'], $led['schematic'], $led['limits'], $led['peaks']]);
        $this->assertContains('Forward current', array_column($led['ratings'], 'label'));
        $this->assertSame(['a', 'k'], array_column($led['pins'], 'name'));

        // By a word it goes by, and by its name
        $this->assertSame('bb_battery_cr2032', $this->answer($user, ['part' => 'CR2032'])['id']);
        $this->assertSame('bb_battery_9v', $this->answer($user, ['part' => '9 V battery'])['id']);
        $this->assertSame(['power' => '0.25W'], $this->answer($user, ['part' => 'bb_resistor'])['limits']);

        // One of a family, with its type; an LED's colours with the volts each drops; a system part
        $coin = $this->answer($user, ['part' => 'cr2032']);
        $this->assertSame(['Battery', 'CR2032 coin cell, 3 V'], [$coin['family'], $coin['type']]);
        $this->assertSame('3V', $led['variants']['blue']['drop']);
        $chip = $this->answer($user, ['part' => 'soic_16']);
        $this->assertSame('system:soic_16', $chip['id']);
        $this->assertNotEmpty($chip['ratings']);
        // Its values from its series, and how one is marked on it
        $resistor = $this->answer($user, ['part' => 'bb_resistor', 'value' => '4.7k']);
        $this->assertSame('10', $resistor['values'][0]);
        $this->assertContains('4.7k', $resistor['values']);
        $this->assertSame(['yellow', 'violet', 'red', 'gold'], $resistor['marked']['bands']);
        $this->assertSame('104', $this->answer($user, ['part' => 'bb_capacitor_ceramic', 'value' => '100n'])['marked']['code']);
        $this->assertSame('100µF 25V', $this->answer($user, ['part' => 'bb_capacitor_electrolytic', 'value' => '100u'])['marked']['printed']);

        // The Uno's design, named by its first line, rated as the Uno is
        $uno = $this->answer($user, ['part' => 'system:arduino_uno']);
        $this->assertSame('Arduino Uno R3', $uno['name']);
        $this->assertContains('Pin current', array_column($uno['ratings'], 'label'));
    }

    public function test_one_it_does_not_have_is_said_and_it_is_a_reading_board_tool()
    {
        $user = User::factory()->create();

        UserServer::actingAs($user)->tool(GetPart::class, ['part' => 'flux capacitor'])
            ->assertHasErrors(['There is no part "flux capacitor"']);
        $this->assertSame(['part' => 'boards', 'changes' => false], Scopes::of(GetPart::class));
    }
}
