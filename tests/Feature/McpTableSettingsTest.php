<?php

namespace Tests\Feature;

use App\Mcp\Servers\UserServer;
use App\Mcp\Tools\Tables\CreateTable;
use App\Mcp\Tools\Tables\GetTable;
use App\Mcp\Tools\Tables\UpdateTable;
use App\Models\Table\Table;
use App\Models\User;
use App\Support\Table\TableStorage;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Testing\Fluent\AssertableJson;
use Tests\TestCase;

/**
 * An agent setting what the Edit field dialog sets: a money column's symbol
 * and decimal places, a number column's lowest and highest, a words
 * column's longest -- each only on a kind it means something for, read back
 * by get-table, and kept to by the table as if set by hand.
 */
class McpTableSettingsTest extends TestCase
{
    use RefreshDatabase;

    public function test_an_agent_sets_a_columns_settings_reads_them_and_the_table_keeps_to_them()
    {
        $user = User::factory()->create();
        $server = UserServer::actingAs($user);

        $server->tool(CreateTable::class, [
            'title' => 'Stock',
            'columns' => [
                ['label' => 'Code', 'longest' => 6],
                ['label' => 'Price', 'type' => 'currency', 'currency' => '฿', 'decimals' => 0, 'lowest' => 0],
                ['label' => 'Weight', 'type' => 'numeric', 'decimals' => 2, 'lowest' => null],
            ],
        ])->assertOk();
        $table = Table::query()->where('title', 'Stock')->sole();

        $server->tool(GetTable::class, ['ref_id' => $table->ref_id])
            ->assertStructuredContent(fn (AssertableJson $json) => $json
                ->where('columns.1.longest', 6)
                ->where('columns.2.currency', '฿')
                ->where('columns.2.decimals', 0)
                ->where('columns.2.lowest', 0)
                ->missing('columns.2.highest')
                ->where('columns.3.decimals', 2)
                ->missing('columns.3.lowest')
                ->etc());

        // What the grid is sent is what the dialog set
        $price = $table->columns()->where('label', 'Price')->sole()->toGrid();
        $this->assertSame(['฿', 0, ['min' => 0]], [$price['currencySymbol'], $price['decimals'], $price['limits']]);

        // Kept to, as if set by hand
        $server->tool(UpdateTable::class, ['ref_id' => $table->ref_id, 'add_rows' => [['Code' => 'TOO-LONG', 'Price' => 5]]])
            ->assertHasErrors(['“Code” takes at most 6 characters; this has 8.']);
        $server->tool(UpdateTable::class, ['ref_id' => $table->ref_id, 'add_rows' => [['Code' => 'A1', 'Price' => -1]]])
            ->assertHasErrors(['“Price” takes values of 0 or more; -1 is outside it.']);

        // Changed: a highest added beside the lowest, decimals taken away, the longest let go
        $server->tool(UpdateTable::class, ['ref_id' => $table->ref_id, 'update_columns' => [
            ['column' => 'Price', 'highest' => 500, 'decimals' => null],
            ['column' => 'Code', 'longest' => null],
        ]])->assertOk();
        $server->tool(GetTable::class, ['ref_id' => $table->ref_id])
            ->assertStructuredContent(fn (AssertableJson $json) => $json
                ->missing('columns.1.longest')
                ->where('columns.2.lowest', 0)
                ->where('columns.2.highest', 500)
                ->missing('columns.2.decimals')
                ->where('columns.2.currency', '฿')
                ->etc());
        $server->tool(UpdateTable::class, ['ref_id' => $table->ref_id, 'add_rows' => [['Code' => 'TOO-LONG', 'Price' => 500]]])->assertOk();
        $this->assertCount(1, TableStorage::rows($table->fresh()));
    }

    public function test_a_setting_a_kind_doesnt_take_or_a_highest_below_the_lowest_is_said_and_nothing_changes()
    {
        $user = User::factory()->create();
        $server = UserServer::actingAs($user);
        $server->tool(CreateTable::class, ['title' => 'Kinds', 'columns' => [['label' => 'Name'], ['label' => 'Count', 'type' => 'integer']]])->assertOk();
        $table = Table::query()->where('title', 'Kinds')->sole();

        $server->tool(UpdateTable::class, ['ref_id' => $table->ref_id, 'update_columns' => [['column' => 'Name', 'decimals' => 2]]])
            ->assertHasErrors(['"Name" holds varchar; only numeric, currency, percent and formula columns take "decimals".']);
        $server->tool(UpdateTable::class, ['ref_id' => $table->ref_id, 'update_columns' => [['column' => 'Count', 'longest' => 3]]])
            ->assertHasErrors(['"Count" holds integer; only varchar, text, email, url and phone columns take "longest".']);
        $server->tool(UpdateTable::class, ['ref_id' => $table->ref_id, 'update_columns' => [['column' => 'Count', 'lowest' => 10, 'highest' => 5]]])
            ->assertHasErrors(['"Count"\'s highest (5) can\'t be below its lowest (10).']);
        $server->tool(CreateTable::class, ['title' => 'Bad', 'columns' => [['label' => 'Name', 'currency' => '€']]])
            ->assertHasErrors(['"Name" holds varchar; only currency and formula columns take "currency".']);

        $this->assertNull($table->columns()->where('label', 'Count')->sole()->toGrid()['limits']);
        $this->assertSame(0, Table::query()->where('title', 'Bad')->count());
    }
}
