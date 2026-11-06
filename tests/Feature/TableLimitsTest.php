<?php

namespace Tests\Feature;

use App\Mcp\Servers\UserServer;
use App\Mcp\Tools\Tables\UpdateTable;
use App\Models\Table\Table;
use App\Models\User;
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
}
