<?php

namespace Tests\Feature;

use App\Models\Design\Design;
use App\Models\Table\Table;
use App\Models\User;
use App\Support\Design\DesignBill;
use App\Support\Table\RowValues;
use App\Support\Table\TableStorage;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

class DesignBillTest extends TestCase
{
    use RefreshDatabase;

    public function test_a_designs_bill_is_kept_as_a_table_and_its_prices_stay_when_kept_again()
    {
        $user = User::factory()->create();
        $design = (new Design(['title' => 'Robot car', 'source' => 'a: box 1, 1, 1']))->ownedBy($user, $user);
        $design->save();

        $rows = [
            ['part' => 'Socket head cap screw', 'size' => 'M3 × 10', 'kind' => 'Buy', 'count' => 8],
            ['part' => 'TT gear motor', 'size' => '', 'kind' => 'Buy', 'count' => 2],
            ['part' => 'chassis', 'size' => '170 × 96 × 3 mm', 'kind' => 'Make', 'count' => 1],
        ];

        $answer = $this->actingAs($user)->postJson(route('designs.bill', $design), ['rows' => $rows])
            ->assertOk()
            ->assertJsonPath('title', 'Robot car: bill of materials');

        $table = Table::query()->where('ref_id', $answer->json('ref_id'))->sole();
        $names = $table->columns()->pluck('name', 'label');
        $this->assertSame(['ID', 'Part', 'Size', 'Kind', 'Count', 'Unit price', 'Total', 'Link'], $table->columns()->orderBy('sort_order')->pluck('label')->all());

        // A price typed in by hand...
        $screw = collect(TableStorage::rows($table))->firstWhere($names['Part'], 'Socket head cap screw');
        TableStorage::updateRow($table, (int) $screw['id'], RowValues::of($table, ['Unit price' => 0.5]));

        // ...stays with its part when the bill is kept again, now 12 of them
        $rows[0]['count'] = 12;
        $this->actingAs($user)->postJson(route('designs.bill', $design), ['rows' => $rows])
            ->assertOk()
            ->assertJsonPath('ref_id', $table->ref_id);

        $now = collect(TableStorage::rows($table->refresh()));
        $this->assertCount(3, $now);
        $screw = $now->firstWhere($names['Part'], 'Socket head cap screw');
        $this->assertSame(12, (int) $screw[$names['Count']]);
        $this->assertEquals(0.5, $screw[$names['Unit price']]);
        $this->assertEquals(6, $screw[$names['Total']]);
    }

    public function test_what_a_designs_text_says_to_buy_counted_by_size()
    {
        $bill = DesignBill::of(implode("\n", [
            'let gap = 10 from 5 to 20',
            'bolt: component system:socket_screw with d = 3, length = gap repeat 2 every gap along x mirror y',
            'nut: component system:hex_nut with d = 3',
            'nut_2: component system:hex_nut with d = 3',
            'odd: component system:socket_screw with d = 3, length = 11',
            'plate: box 40, 20, 3',
        ]));

        $this->assertSame([
            ['part' => 'Socket head cap screw', 'size' => 'M3 × 10', 'count' => 4],
            ['part' => 'Hex nut', 'size' => 'M3', 'count' => 2],
            ['part' => 'Socket head cap screw', 'size' => 'd 3, length 11', 'count' => 1],
        ], $bill);
    }

    public function test_only_someone_who_may_change_the_design_keeps_its_bill()
    {
        $owner = User::factory()->create();
        $design = (new Design(['title' => 'Mine', 'source' => 'a: box 1, 1, 1']))->ownedBy($owner, $owner);
        $design->save();

        $this->actingAs(User::factory()->create())
            ->postJson(route('designs.bill', $design), ['rows' => [['part' => 'x', 'kind' => 'Buy', 'count' => 1]]])
            ->assertForbidden();
    }
}
