<?php

namespace Tests\Feature;

use App\Models\Table\Table;
use App\Models\User;
use App\Support\Table\TableStorage;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

/**
 * A formula tried as it is written: what it comes to on the first rows,
 * each by the row's name, or what is wrong -- and what it can use. Nothing
 * is saved, and only someone who may see the table may ask.
 */
class TableFormulaPreviewTest extends TestCase
{
    use RefreshDatabase;

    /** @return array{0: Table, 1: User, 2: array<string, string>} */
    private function table(): array
    {
        $user = User::factory()->create();
        $table = Table::factory()->for($user)->create(['parameters' => [['name' => 'vat', 'value' => 0.07]]])->fresh();
        $names = [];

        foreach ([['Item', 'varchar'], ['Price', 'numeric'], ['Qty', 'integer'], ['Done', 'boolean']] as [$label, $type]) {
            $names[$label] = TableStorage::newColumn($table, ['label' => $label, 'type' => $type])->name;
        }

        $table = $table->fresh();

        foreach (range(1, 7) as $n) {
            TableStorage::insertRow($table, [$names['Item'] => "Thing {$n}", $names['Price'] => 10 * $n, $names['Qty'] => $n, $names['Done'] => $n % 2 === 0]);
        }

        return [$table, $user, $names];
    }

    public function test_a_formula_comes_to_its_values_on_the_first_five_rows()
    {
        [$table, $user, $names] = $this->table();

        $answer = $this->actingAs($user)
            ->postJson(route('tables.formula-preview', $table), ['expression' => "[Price] * {$names['Qty']} * (1 + vat)"])
            ->assertOk()
            ->json();

        $this->assertNull($answer['problem']);
        $this->assertCount(5, $answer['rows']);
        $this->assertSame('Thing 1', $answer['rows'][0]['name']);
        $this->assertEqualsWithDelta(10.7, $answer['rows'][0]['value'], 1e-9);
        $this->assertEqualsWithDelta(267.5, $answer['rows'][4]['value'], 1e-9);
        // What it can use, for chips and suggestions
        $this->assertSame(['Item', 'Price', 'Qty', 'Done'], array_values(array_intersect(array_column($answer['fields'], 'label'), ['Item', 'Price', 'Qty', 'Done'])));
        $this->assertSame(['vat'], $answer['parameters']);
        $this->assertSame('if(test, yes, no)', $answer['functions']['if']);

        // Text and a choice: each row its own
        $words = $this->postJson(route('tables.formula-preview', $table), ['expression' => 'if([Done], "✅", "⏳") & " " & [Item]'])->json('rows');
        $this->assertSame(['⏳ Thing 1', '✅ Thing 2'], array_slice(array_column($words, 'value'), 0, 2));

        // Nothing written yet: the rows, with no values
        $empty = $this->postJson(route('tables.formula-preview', $table), ['expression' => ''])->json();
        $this->assertNull($empty['problem']);
        $this->assertSame([null, null, null, null, null], array_column($empty['rows'], 'value'));
        $this->assertSame(0, $table->fresh()->columns()->where('type', 'formula')->count());
    }

    public function test_what_is_wrong_is_said_before_saving()
    {
        [$table, $user] = $this->table();
        $this->actingAs($user);

        $this->assertSame(
            'Nothing in this table is called "cots": name a column, a [Column label] or a parameter.',
            $this->postJson(route('tables.formula-preview', $table), ['expression' => 'cots * 2'])->json('problem'),
        );
        $this->assertNotNull($this->postJson(route('tables.formula-preview', $table), ['expression' => '[Price] *'])->json('problem'));
        // A row's own mistake stays with the row: dividing by nothing
        $rows = $this->postJson(route('tables.formula-preview', $table), ['expression' => '[Price] / 0'])->json('rows');
        $this->assertArrayHasKey('error', $rows[0]['value']);
    }

    public function test_a_column_being_edited_is_tried_as_it_would_be_and_not_offered_to_itself()
    {
        [$table, $user, $names] = $this->table();
        $total = TableStorage::newColumn($table, ['label' => 'Total', 'type' => 'formula', 'options_meta' => ['expression' => '[Price] * [Qty]']])->name;
        $table = $table->fresh();
        $this->actingAs($user);

        $answer = $this->postJson(route('tables.formula-preview', $table), ['expression' => '[Price] + 1', 'column' => $total])->json();
        $this->assertSame(11, (int) $answer['rows'][0]['value']);
        $this->assertNotContains('Total', array_column($answer['fields'], 'label'));
        // Round to itself
        $this->assertStringContainsString('comes back round', $this->postJson(route('tables.formula-preview', $table), ['expression' => '[Total] + 1', 'column' => $total])->json('problem'));
        // Saved as before
        $this->assertSame(
            ['expression' => '[Price] * [Qty]'],
            array_intersect_key($table->fresh()->columns->firstWhere('name', $total)->options_meta, ['expression' => true]),
        );
        $this->postJson(route('tables.formula-preview', $table), ['expression' => '1', 'column' => 'nonsense'])->assertUnprocessable();
    }

    public function test_someone_who_may_not_see_the_table_gets_nothing()
    {
        [$table] = $this->table();

        $this->actingAs(User::factory()->create())
            ->postJson(route('tables.formula-preview', $table), ['expression' => '1'])
            ->assertForbidden();
    }
}
