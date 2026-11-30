<?php

namespace Tests\Feature;

use App\Mcp\Servers\UserServer;
use App\Mcp\Tools\Tables\GetTable;
use App\Mcp\Tools\Tables\UpdateTable;
use App\Models\Table\Table;
use App\Models\User;
use App\Support\Table\TableLimits;
use App\Support\Table\TableStorage;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

/**
 * A number column's lowest and highest values, and a words column's longest
 * length (TableLimits): set from the column's settings, and a value outside
 * them refused in words however it comes -- the grid, an agent, an import --
 * with nothing written.
 */
class TableLimitsTest extends TestCase
{
    use RefreshDatabase;

    public function test_a_number_outside_its_columns_limits_is_refused_in_words_and_nothing_is_written()
    {
        $user = User::factory()->create();
        $table = Table::factory()->for($user)->create(['title' => 'Stock'])->fresh();
        $price = TableStorage::newColumn($table, ['label' => 'Price', 'type' => 'currency'])->name;
        $this->actingAs($user);

        $this->patchJson(route('tables.columns.update', [$table, $price]), ['limits' => ['min' => 0, 'max' => 500]])
            ->assertOk()
            ->assertJsonPath('column.limits', ['min' => 0, 'max' => 500]);
        // The highest can't be under the lowest
        $this->patchJson(route('tables.columns.update', [$table, $price]), ['limits' => ['min' => 10, 'max' => 5]])
            ->assertUnprocessable();

        $table = $table->fresh();
        $row = TableStorage::insertRow($table, [$price => 120]);

        $this->patchJson(route('tables.rows.update', [$table, $row]), ['column' => $price, 'value' => 750])
            ->assertUnprocessable()
            ->assertJsonPath('message', '“Price” takes values from 0 to 500; 750 is outside it.');
        $this->assertEquals(120, TableStorage::row($table, $row)[$price]);

        // At the limits, and empty, are fine
        $this->patchJson(route('tables.rows.update', [$table, $row]), ['column' => $price, 'value' => 500])->assertOk();
        $this->patchJson(route('tables.rows.update', [$table, $row]), ['column' => $price, 'value' => null])->assertOk();

        // An import with one value out is turned away whole
        $this->postJson(route('tables.rows.import', $table), ['rows' => [['Price' => 10], ['Price' => -1]]])
            ->assertUnprocessable();
        $this->assertSame(1, count(TableStorage::rows($table)));

        // Only a lowest: said so
        $this->patchJson(route('tables.columns.update', [$table, $price]), ['limits' => ['min' => 1, 'max' => null]])->assertOk();
        $this->patchJson(route('tables.rows.update', [$table->fresh(), $row]), ['column' => $price, 'value' => 0.5])
            ->assertJsonPath('message', '“Price” takes values of 1 or more; 0.5 is outside it.');

        // Taken away, anything goes again
        $this->patchJson(route('tables.columns.update', [$table, $price]), ['limits' => null])->assertOk();
        $this->patchJson(route('tables.rows.update', [$table->fresh(), $row]), ['column' => $price, 'value' => 9999])->assertOk();
    }

    public function test_a_row_from_before_the_limits_is_left_as_it_is_and_put_back_whole_after_a_delete()
    {
        $user = User::factory()->create();
        $table = Table::factory()->for($user)->create(['title' => 'Old stock'])->fresh();
        $price = TableStorage::newColumn($table, ['label' => 'Price', 'type' => 'currency'])->name;
        $note = TableStorage::newColumn($table, ['label' => 'Note', 'type' => 'varchar'])->name;
        $row = TableStorage::insertRow($table->fresh(), [$price => 750, $note => 'old']);
        $this->actingAs($user);

        $this->patchJson(route('tables.columns.update', [$table, $price]), ['limits' => ['min' => 0, 'max' => 500]])->assertOk();
        $table = $table->fresh();

        // Another of its cells changes freely; its own value stays
        $this->patchJson(route('tables.rows.update', [$table, $row]), ['column' => $note, 'value' => 'still here'])->assertOk();
        $this->assertEquals(750, TableStorage::row($table, $row)[$price]);

        // Deleted, then the delete undone: back as it was, not refused
        $kept = TableStorage::row($table, $row);
        $this->deleteJson(route('tables.rows.destroy', $table), ['ids' => [$row]])->assertOk();
        $this->postJson(route('tables.rows.restore', $table), ['rows' => [['id' => $row, 'values' => collect($kept)->except('id')->all()]]])
            ->assertCreated();
        $this->assertEquals(750, TableStorage::row($table, $row)[$price]);

        // Duplicated: the copy is as the row is
        $this->postJson(route('tables.rows.duplicate', [$table, $row]))->assertCreated();
        $this->assertCount(2, TableStorage::rows($table));
    }

    public function test_an_agent_is_refused_the_same_and_a_text_column_has_no_limits()
    {
        $user = User::factory()->create();
        $table = Table::factory()->for($user)->create(['title' => 'Marks'])->fresh();
        $score = TableStorage::newColumn($table, ['label' => 'Score', 'type' => 'integer', 'options_meta' => ['limits' => ['min' => 0, 'max' => 100]]])->name;
        $name = TableStorage::newColumn($table, ['label' => 'Name', 'type' => 'varchar', 'options_meta' => ['limits' => ['max' => 3]]])->name;

        UserServer::actingAs($user)
            ->tool(UpdateTable::class, ['ref_id' => $table->ref_id, 'add_rows' => [['Score' => 101, 'Name' => 'Ada']]])
            ->assertHasErrors(['“Score” takes values from 0 to 100; 101 is outside it.']);
        $this->assertSame(0, count(TableStorage::rows($table->fresh())));

        // Limits mean nothing on text: a long name goes in
        UserServer::actingAs($user)
            ->tool(UpdateTable::class, ['ref_id' => $table->ref_id, 'add_rows' => [['Score' => 100, 'Name' => 'Grace Hopper']]])
            ->assertOk();
        $this->assertSame(1, count(TableStorage::rows($table->fresh())));
        $this->assertNotNull($name);
        $this->assertNotNull($score);
    }

    public function test_words_longer_than_their_columns_longest_are_refused_from_the_grid_an_agent_and_an_import()
    {
        $user = User::factory()->create();
        $table = Table::factory()->for($user)->create(['title' => 'Codes'])->fresh();
        $code = TableStorage::newColumn($table, ['label' => 'Code', 'type' => 'varchar'])->name;
        $mail = TableStorage::newColumn($table, ['label' => 'Mail', 'type' => 'email'])->name;
        $this->actingAs($user);

        $this->patchJson(route('tables.columns.update', [$table, $code]), ['limits' => ['longest' => 5]])
            ->assertOk()
            ->assertJsonPath('column.limits', ['longest' => 5]);
        // Not a whole number of characters, or none at all
        $this->patchJson(route('tables.columns.update', [$table, $code]), ['limits' => ['longest' => 0]])->assertUnprocessable();
        $this->patchJson(route('tables.columns.update', [$table, $code]), ['limits' => ['longest' => 2.5]])->assertUnprocessable();

        $table = $table->fresh();
        $row = TableStorage::insertRow($table, [$code => 'AB-12']);

        // Five is fine; six is refused and the cell keeps what it had
        $this->patchJson(route('tables.rows.update', [$table, $row]), ['column' => $code, 'value' => 'AB-123'])
            ->assertUnprocessable()
            ->assertJsonPath('message', '“Code” takes at most 5 characters; this has 6.');
        $this->assertSame('AB-12', TableStorage::row($table, $row)[$code]);
        // Characters, not bytes: five Thai letters fit
        $this->patchJson(route('tables.rows.update', [$table, $row]), ['column' => $code, 'value' => 'กขคงจ'])->assertOk();

        // An import with one too long is turned away whole
        $this->postJson(route('tables.rows.import', $table), ['rows' => [['Code' => 'X1'], ['Code' => 'TOO-LONG']]])
            ->assertUnprocessable();
        $this->assertCount(1, TableStorage::rows($table));

        // An agent the same, on an email column too
        $this->patchJson(route('tables.columns.update', [$table, $mail]), ['limits' => ['longest' => 10]])->assertOk();
        UserServer::actingAs($user)
            ->tool(UpdateTable::class, ['ref_id' => $table->ref_id, 'add_rows' => [['Code' => 'C3', 'Mail' => 'grace@navy.mil']]])
            ->assertHasErrors(['“Mail” takes at most 10 characters; this has 14.']);
        $this->assertCount(1, TableStorage::rows($table->fresh()));

        // A longest on a number column means nothing
        $count = TableStorage::newColumn($table->fresh(), ['label' => 'Count', 'type' => 'integer', 'options_meta' => ['limits' => ['longest' => 1]]])->name;
        $this->patchJson(route('tables.rows.update', [$table->fresh(), $row]), ['column' => $count, 'value' => 12345])->assertOk();
    }

    public function test_a_unique_column_refuses_a_value_another_row_has_however_it_comes()
    {
        $user = User::factory()->create();
        $table = Table::factory()->for($user)->create(['title' => 'Members'])->fresh();
        $mail = TableStorage::newColumn($table, ['label' => 'Mail', 'type' => 'email'])->name;
        $age = TableStorage::newColumn($table, ['label' => 'Age', 'type' => 'integer'])->name;
        $first = TableStorage::insertRow($table->fresh(), [$mail => 'ada@example.com', $age => 36]);
        $second = TableStorage::insertRow($table->fresh(), [$mail => 'ADA@example.com', $age => 36]);
        $this->actingAs($user);

        // Two rows share a value: it is turned on all the same, and the two are said to be repeats, to choose from
        $this->patchJson(route('tables.columns.update', [$table, $mail]), ['limits' => ['unique' => true, 'longest' => 40]])
            ->assertOk()
            ->assertJsonPath('column.limits', ['longest' => 40, 'unique' => true]);
        $table = $table->fresh();
        $column = $table->columns->firstWhere('name', $mail);
        $this->assertSame('“Mail” has “ada@example.com” in 2 rows, but takes each value once: choose which to keep.', TableLimits::repeated($table, $column));

        // Another cell of a repeated row changes freely; its own value, changed, is no longer a repeat
        $this->patchJson(route('tables.rows.update', [$table, $second]), ['column' => $age, 'value' => 37])->assertOk();
        $this->patchJson(route('tables.rows.update', [$table, $second]), ['column' => $mail, 'value' => 'grace@example.com'])->assertOk();
        $this->assertNull(TableLimits::repeated($table, $column));

        // The grid: another row's value refused whatever its case; its own kept again is fine
        $this->patchJson(route('tables.rows.update', [$table, $second]), ['column' => $mail, 'value' => 'Ada@Example.com'])
            ->assertUnprocessable()
            ->assertJsonPath('message', '“Mail” already has “Ada@Example.com” (ID '.$first.'); each value can be in one row only.');
        $this->assertSame('grace@example.com', TableStorage::row($table, $second)[$mail]);
        $this->patchJson(route('tables.rows.update', [$table, $first]), ['column' => $mail, 'value' => 'ada@example.com'])->assertOk();
        // Empty cells never count as the same
        $this->patchJson(route('tables.rows.update', [$table, $first]), ['column' => $mail, 'value' => ''])->assertOk();
        $this->patchJson(route('tables.rows.update', [$table, $second]), ['column' => $mail, 'value' => ''])->assertOk();
        $this->postJson(route('tables.rows.store', $table))->assertCreated();

        // An import that repeats a value, among its own rows or against the table's, comes in whole, to choose from
        $count = count(TableStorage::rows($table));
        $this->postJson(route('tables.rows.import', $table), ['rows' => [['Mail' => 'x@example.com'], ['Mail' => 'X@example.com'], ['Mail' => 'grace@example.com']]])
            ->assertCreated();
        $this->assertCount($count + 3, TableStorage::rows($table));
        $this->assertSame('“Mail” has “x@example.com” in 2 rows, but takes each value once: choose which to keep.', TableLimits::repeated($table, $column));
        $count += 3;

        // A copied row leaves it empty
        TableStorage::updateRow($table, $first, [$mail => 'ada@example.com']);
        $copy = $this->postJson(route('tables.rows.duplicate', [$table, $first]))->assertCreated()->json('row');
        $this->assertSame('', (string) $copy[$mail]);
        $this->assertSame(36, $copy[$age]);

        // An agent the same
        UserServer::actingAs($user)
            ->tool(UpdateTable::class, ['ref_id' => $table->ref_id, 'add_rows' => [['Mail' => 'ada@EXAMPLE.com']]])
            ->assertHasErrors(['“Mail” already has “ada@EXAMPLE.com” (ID '.$first.'); each value can be in one row only.']);
        $this->assertCount($count + 1, TableStorage::rows($table->fresh()));

        // Taken away, a value can repeat again
        $this->patchJson(route('tables.columns.update', [$table, $mail]), ['limits' => null])->assertOk();
        $this->patchJson(route('tables.rows.update', [$table->fresh(), $second]), ['column' => $mail, 'value' => 'ada@example.com'])->assertOk();
    }

    public function test_an_agent_sets_unique_on_kinds_it_suits_and_reads_it_back()
    {
        $user = User::factory()->create();
        $table = Table::factory()->for($user)->create(['title' => 'Stock'])->fresh();
        $price = TableStorage::newColumn($table, ['label' => 'Price', 'type' => 'currency'])->name;
        $done = TableStorage::newColumn($table, ['label' => 'Done', 'type' => 'boolean'])->name;
        TableStorage::insertRow($table->fresh(), [$price => 10]);
        TableStorage::insertRow($table->fresh(), [$price => '10.00']);

        // Numbers compared as numbers: 10 and 10.00 are the same, kept and said back
        UserServer::actingAs($user)
            ->tool(UpdateTable::class, ['ref_id' => $table->ref_id, 'update_columns' => [['column' => 'Price', 'unique' => true]]])
            ->assertOk()
            ->assertSee('“Price” has “10” in 2 rows, but takes each value once: choose which to keep.');

        UserServer::actingAs($user)
            ->tool(UpdateTable::class, ['ref_id' => $table->ref_id, 'update_columns' => [['column' => 'Done', 'unique' => true]]])
            ->assertHasErrors(['"Done" holds boolean; only varchar, text, email, url, phone, select, user, integer, numeric, currency, percent and date columns take "unique".']);

        UserServer::actingAs($user)
            ->tool(UpdateTable::class, ['ref_id' => $table->ref_id, 'add_columns' => [['label' => 'SKU', 'unique' => true]]])
            ->assertOk();
        $sku = $table->fresh()->columns->firstWhere('label', 'SKU');
        $this->assertTrue(TableLimits::uniqueOf($sku));

        UserServer::actingAs($user)
            ->tool(GetTable::class, ['ref_id' => $table->ref_id])
            ->assertOk()
            ->assertSee('"unique":true');
        $this->assertNotNull($done);
        $this->assertNotNull($price);
    }
}
