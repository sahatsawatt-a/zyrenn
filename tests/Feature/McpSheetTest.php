<?php

namespace Tests\Feature;

use App\Mcp\Servers\UserServer;
use App\Mcp\Tools\Drive\CreateSpreadsheet;
use App\Mcp\Tools\Drive\EditSpreadsheet;
use App\Mcp\Tools\Drive\GetFile;
use App\Models\Drive\DriveFile;
use App\Models\User;
use App\Support\Spreadsheet\DriveSheets;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Storage;
use Tests\TestCase;

/**
 * A Drive spreadsheet over MCP (#189): read in parts -- its sheets, then a
 * sheet's cells by range or page, each as it shows with its formula and
 * link -- changed by the same edits as the Drive's editor, and made new.
 */
class McpSheetTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();

        Storage::fake(DriveFile::DISK);
        Storage::fake('local');
    }

    private function book(User $user): DriveFile
    {
        return DriveFile::keep(self::workbook(), 'Land.xlsx', $user, null, $user);
    }

    public function test_its_sheets_come_first_then_a_sheets_cells_by_range()
    {
        $user = User::factory()->create();
        $file = $this->book($user);

        $answer = $this->mcpAnswer($user, GetFile::class, ['ref_id' => $file->ref_id]);
        $this->assertSame(['Value', 'Terms'], array_column($answer['sheets'], 'name'));
        $this->assertSame('A1:F6', $answer['sheets'][0]['range']);
        $this->assertArrayNotHasKey('cells', $answer);

        $cells = $this->mcpAnswer($user, GetFile::class, ['ref_id' => $file->ref_id, 'sheet' => 'Value', 'range' => 'A2:E3'])['cells'];
        $this->assertSame('A2:E3', $cells['range']);
        $this->assertSame([
            'A' => 'หนองเรือ',
            'B' => ['shows' => '8,900,000', 'value' => 8900000],
            'C' => ['shows' => '6', 'value' => 5.75],
            'D' => ['shows' => '1,547,826', 'formula' => '=B2/C2', 'value' => 1547826.0869565217],
            'E' => ['shows' => 'listing', 'link' => 'https://example.com/a'],
        ], $cells['rows'][0]['cells']);
        // Only rows with something in them
        $this->assertSame([2, 3], array_column($cells['rows'], 'row'));

        $page = $this->mcpAnswer($user, GetFile::class, ['ref_id' => $file->ref_id, 'sheet' => '1'])['cells'];
        $this->assertSame([['row' => 1, 'cells' => ['A' => 'Five years']]], $page['rows']);

        UserServer::actingAs($user)->tool(GetFile::class, ['ref_id' => $file->ref_id, 'sheet' => 'Nowhere'])
            ->assertHasErrors(['It has no sheet “Nowhere”. Its sheets: Value, Terms.']);
    }

    public function test_edits_are_made_in_order_and_answered_with_what_the_cells_show_now()
    {
        $user = User::factory()->create();
        $file = $this->book($user);

        $answer = $this->mcpAnswer($user, EditSpreadsheet::class, ['ref_id' => $file->ref_id, 'sheet' => 'Value', 'edits' => [
            ['op' => 'set', 'cell' => 'B2', 'value' => 9200000],
            ['op' => 'set', 'cell' => 'G2', 'value' => '=D2/1000'],
            ['op' => 'insert_rows', 'at' => 10],
        ]]);

        $this->assertSame(['shows' => '9,200,000', 'value' => 9200000], $answer['cells']['Value']['B2']);
        $this->assertSame(['shows' => '1600', 'formula' => '=D2/1000'], $answer['cells']['Value']['G2']);
        $this->assertSame(['Value: insert_rows 10'], $answer['also']);
        $this->assertSame('The file as it was is kept as "Land (original).xlsx".', $answer['kept_original']);
        $this->assertSame('1,600,000', DriveSheets::sheet($file->fresh(), 0)['grid'][1][3]['v']);

        UserServer::actingAs($user)->tool(EditSpreadsheet::class, ['ref_id' => $file->ref_id, 'edits' => [['op' => 'rename_sheet', 'sheet' => 'Terms', 'name' => 'Value']]])
            ->assertHasErrors(['Edit 1 (rename_sheet): It already has a sheet “Value”.']);
    }

    public function test_edits_support_merge_and_formatting()
    {
        $user = User::factory()->create();
        $file = $this->book($user);

        $answer = $this->mcpAnswer($user, EditSpreadsheet::class, ['ref_id' => $file->ref_id, 'sheet' => 'Value', 'edits' => [
            ['op' => 'merge_cells', 'range' => 'E1:F2'],
            ['op' => 'style', 'range' => 'A1', 'underline' => true, 'size' => 14],
        ]]);

        $this->assertArrayHasKey('cells', $answer);
        $this->assertContains('E1:F2', DriveSheets::sheet($file->fresh(), 0)['merges']);
    }

    public function test_someone_who_can_only_see_it_cant_change_it()
    {
        $user = User::factory()->create();
        $file = $this->book($user);
        $someone = User::factory()->create();

        UserServer::actingAs($someone)->tool(EditSpreadsheet::class, ['ref_id' => $file->ref_id, 'edits' => [['op' => 'clear', 'range' => 'A1']]])
            ->assertHasErrors(["File {$file->ref_id} was not found."]);
    }

    public function test_a_new_spreadsheet_is_made_with_its_sheets_and_first_rows()
    {
        $user = User::factory()->create();

        $answer = $this->mcpAnswer($user, CreateSpreadsheet::class, [
            'name' => 'Budget 2027',
            'folder' => 'Finance',
            'sheets' => ['Costs', 'Notes'],
            'values' => [['Item', 'Cost'], ['Pump', 350], ['Pipe', 120], ['Total', '=SUM(B2:B3)']],
        ]);

        $this->assertSame('Budget 2027.xlsx', $answer['name']);
        $this->assertSame('Finance', $answer['folder']);
        $this->assertSame(['Costs', 'Notes'], array_column($answer['sheets'], 'name'));
        $file = DriveFile::where('ref_id', $answer['ref_id'])->firstOrFail();
        $this->assertSame(['v' => '470', 't' => 'n', 'f' => '=SUM(B2:B3)'], DriveSheets::sheet($file, 'Costs')['grid'][3][1]);
        // Made just now: no "(original)" beside it
        $this->assertSame(1, DriveFile::count());
    }
}
