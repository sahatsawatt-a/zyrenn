<?php

namespace Tests\Feature;

use App\Models\Table\Table;
use App\Models\User;
use App\Support\Table\TableStorage;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

/**
 * A number column's decimal places: kept with the column and sent with it
 * to the grid, for showing only -- what is kept stays as it was typed.
 */
class TableDecimalsTest extends TestCase
{
    use RefreshDatabase;

    public function test_a_columns_decimal_places_are_kept_and_sent_and_its_values_stay_exact()
    {
        $user = User::factory()->create();
        $table = Table::factory()->for($user)->create(['title' => 'Prices'])->fresh();
        $price = TableStorage::newColumn($table, ['label' => 'Price', 'type' => 'currency', 'options_meta' => ['currencySymbol' => '฿']])->name;
        $row = TableStorage::insertRow($table->fresh(), [$price => 1234.5]);
        $this->actingAs($user);

        $this->patchJson(route('tables.columns.update', [$table, $price]), ['decimals' => 0])
            ->assertOk()
            ->assertJsonPath('column.decimals', 0)
            // Beside what it had
            ->assertJsonPath('column.currencySymbol', '฿');
        $this->assertEquals(1234.5, TableStorage::row($table->fresh(), $row)[$price]);

        // Up to six; none, or not whole, is refused
        $this->patchJson(route('tables.columns.update', [$table, $price]), ['decimals' => 7])->assertUnprocessable();
        $this->patchJson(route('tables.columns.update', [$table, $price]), ['decimals' => 1.5])->assertUnprocessable();
        $this->patchJson(route('tables.columns.update', [$table, $price]), ['decimals' => -1])->assertUnprocessable();

        // Back to as usual
        $this->patchJson(route('tables.columns.update', [$table, $price]), ['decimals' => null])
            ->assertOk()
            ->assertJsonPath('column.decimals', null);

        // Made with them
        $this->postJson(route('tables.columns.store', $table), ['label' => 'Weight', 'type' => 'numeric', 'decimals' => 2])
            ->assertCreated()
            ->assertJsonPath('column.decimals', 2);
    }
}
