<?php

namespace Tests\Feature;

use App\Models\Table\Table;
use App\Models\User;
use App\Support\Table\TableStorage;
use DateTimeInterface;
use Illuminate\Foundation\Testing\RefreshDatabase;
use OpenSpout\Reader\XLSX\Reader;
use Tests\TestCase;
use ZipArchive;

/**
 * A table as an Excel workbook: the rows and columns asked for, in that
 * order, each value a cell of its kind.
 */
class TableExcelTest extends TestCase
{
    use RefreshDatabase;

    public function test_the_rows_and_columns_shown_go_out_in_order_each_value_a_cell_of_its_kind()
    {
        $user = User::factory()->create();
        $table = Table::factory()->for($user)->create(['title' => 'Stock ไทย'])->fresh();
        $name = TableStorage::newColumn($table, ['label' => 'Name', 'type' => 'varchar'])->name;
        $count = TableStorage::newColumn($table, ['label' => 'Count', 'type' => 'integer'])->name;
        $price = TableStorage::newColumn($table, ['label' => 'Price', 'type' => 'currency', 'options_meta' => ['currencySymbol' => '฿', 'decimals' => 0]])->name;
        $share = TableStorage::newColumn($table, ['label' => 'Share', 'type' => 'percent'])->name;
        $since = TableStorage::newColumn($table, ['label' => 'Since', 'type' => 'date'])->name;
        $done = TableStorage::newColumn($table, ['label' => 'Done', 'type' => 'boolean'])->name;
        $table = $table->fresh();
        $first = TableStorage::insertRow($table, [$name => 'Teak chair', $count => 3, $price => 1234.5, $share => 25, $since => '2026-11-07', $done => true]);
        $hidden = TableStorage::insertRow($table, [$name => 'Filtered out', $count => 1]);
        $second = TableStorage::insertRow($table, [$name => 'ม้านั่ง', $count => 12, $price => 99, $done => false]);
        $sneaky = TableStorage::insertRow($table, [$name => '=HYPERLINK("http://example.com","click")', $count => 1]);

        $response = $this->actingAs($user)->post(route('tables.excel', $table), [
            // The page's order: shown columns, the second row first, one row filtered out
            'columns' => [$price, $name, $count, $share, $since, $done, 'not_a_column'],
            'rows' => [$second, $first, $sneaky],
        ])->assertOk()->assertHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
        $this->assertStringContainsString("filename*=utf-8''Stock%20%E0%B9%84%E0%B8%97%E0%B8%A2.xlsx", (string) $response->headers->get('Content-Disposition'));

        $path = $response->baseResponse->getFile()->getPathname();
        $reader = new Reader;
        $reader->open($path);
        $rows = [];

        foreach ($reader->getSheetIterator() as $sheet) {
            foreach ($sheet->getRowIterator() as $row) {
                $rows[] = $row->toArray();
            }
        }

        $reader->close();

        $this->assertSame(['Price', 'Name', 'Count', 'Share', 'Since', 'Done'], $rows[0]);
        $this->assertCount(4, $rows, 'the header and the three rows shown, not the filtered one');
        // Words that look like a formula stay words: no formula anywhere in the sheet
        $this->assertSame('=HYPERLINK("http://example.com","click")', $rows[3][1]);
        $this->assertSame([99, 'ม้านั่ง', 12], array_slice($rows[1], 0, 3));
        $this->assertFalse($rows[1][5]);
        $this->assertEquals(1234.5, $rows[2][0]);
        $this->assertSame(3, $rows[2][2]);
        $this->assertEquals(0.25, $rows[2][3]);
        $this->assertInstanceOf(DateTimeInterface::class, $rows[2][4]);
        $this->assertSame('2026-11-07', $rows[2][4]->format('Y-m-d'));
        $this->assertTrue($rows[2][5]);
        $this->assertNotContains($hidden, array_column($rows, 0));

        // Money shown in its symbol and its places; a percent as one
        $zip = new ZipArchive;
        $zip->open($path);
        $styles = (string) $zip->getFromName('xl/styles.xml');
        $this->assertStringNotContainsString('<f>', (string) $zip->getFromName('xl/worksheets/sheet1.xml'));
        $zip->close();
        $this->assertStringContainsString('formatCode="&quot;฿&quot;#,##0"', $styles);
        // 0% is Excel's own format 9, so it is named by number, not written out
        $this->assertStringContainsString('numFmtId="9"', $styles);
    }

    public function test_only_someone_who_may_see_the_table_downloads_it()
    {
        $table = Table::factory()->for(User::factory()->create())->create()->fresh();

        $this->actingAs(User::factory()->create())->post(route('tables.excel', $table), ['columns' => ['name'], 'rows' => []])->assertForbidden();
    }
}
