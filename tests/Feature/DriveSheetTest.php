<?php

namespace Tests\Feature;

use App\Events\SheetChanged;
use App\Models\Drive\DriveFile;
use App\Models\Table\Table;
use App\Models\User;
use App\Support\Spreadsheet\DriveSheets;
use App\Support\Spreadsheet\Package;
use App\Support\Spreadsheet\SheetEdits;
use App\Support\Spreadsheet\Workbook;
use App\Support\ThaiPay\Sheet;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\Client\Request;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Event;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Storage;
use PhpOffice\PhpSpreadsheet\Cell\Coordinate;
use PhpOffice\PhpSpreadsheet\IOFactory;
use PhpOffice\PhpSpreadsheet\Worksheet\Drawing;
use PhpOffice\PhpSpreadsheet\Writer\Xlsx;
use Tests\TestCase;

/**
 * Spreadsheets in the Drive: read as Excel shows them (Workbook) from xlsx,
 * xls, ods, CSV and -- through LibreOffice, faked here -- Numbers; seen a
 * sheet at a time in the Drive (SheetController), and changed there by the
 * same edits MCP sends (SheetEdits), saved in their own format with the
 * original kept.
 */
class DriveSheetTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();

        Storage::fake(DriveFile::DISK);
        Storage::fake('local');
    }

    private function inDrive(User $owner, string $path, string $name): DriveFile
    {
        return DriveFile::keep($path, $name, $owner, null, $owner);
    }

    /** @return array<string, mixed> a cell of a sheet read, by its name ("D2") */
    private static function cell(array $sheet, string $at): ?array
    {
        [$col, $row] = Coordinate::indexesFromString($at);

        return $sheet['grid'][$row - 1][$col - 1] ?? null;
    }

    public function test_an_xlsx_is_read_as_excel_shows_it()
    {
        $book = Workbook::read(self::workbook(), 'Land.xlsx');

        $this->assertSame(['Value', 'Terms'], array_column($book['sheets'], 'name'));
        $value = $book['sheets'][0];
        $this->assertSame('A1:F6', $value['range']);
        $this->assertSame(['v' => 'ที่ดิน', 's' => 0], self::cell($value, 'A1'));
        $this->assertTrue($book['styles'][0]['b']);
        // A number as its format shows it, and the number behind it
        $this->assertSame(['v' => '8,900,000', 't' => 'n', 'n' => 8900000], array_diff_key(self::cell($value, 'B2'), ['s' => 1]));
        // A formula's last result, and the formula
        $this->assertSame('1,547,826', self::cell($value, 'D2')['v']);
        $this->assertSame('=B2/C2', self::cell($value, 'D2')['f']);
        $this->assertSame('=AVERAGE(D2:D3)', self::cell($value, 'D4')['f']);
        // A real link, and a URL that is only text
        $this->assertSame('https://example.com/a', self::cell($value, 'E2')['l']);
        $this->assertSame(['v' => 'https://example.com/b'], self::cell($value, 'E3'));
        $this->assertSame(['A6:C6'], $value['merges']);
        $this->assertSame(['v' => '2026-11-21', 't' => 'd', 'n' => 46347.0], array_diff_key(self::cell($value, 'F2'), ['s' => 1]));
        $this->assertSame('2026-11-21 00:00:00', Workbook::values($value)[1][5]);
    }

    public function test_a_formula_with_no_result_kept_is_worked_out()
    {
        $value = Workbook::read(self::workbook('xlsx', results: false), 'Land.xlsx')['sheets'][0];

        $this->assertSame('6,250,000', self::cell($value, 'D3')['v']);
    }

    public function test_xls_and_ods_written_by_libreoffice_read_the_same()
    {
        foreach (['xls', 'ods'] as $ext) {
            $book = Workbook::read(base_path("tests/fixtures/sheets/book.{$ext}"), "book.{$ext}");
            $value = $book['sheets'][0];

            $this->assertSame(['Value', 'Terms'], array_column($book['sheets'], 'name'), $ext);
            $this->assertSame('หนองเรือ', self::cell($value, 'A2')['v'], $ext);
            // PhpSpreadsheet keeps few of OpenDocument's number formats: General then, as Excel shows it
            $this->assertSame($ext === 'xls' ? '1,547,826' : '1547826.087', self::cell($value, 'D2')['v'], $ext);
            $this->assertSame('=B2/C2', self::cell($value, 'D2')['f'], $ext);
            $this->assertSame('https://example.com/a', self::cell($value, 'E2')['l'] ?? null, $ext);
            $this->assertSame(['A6:C6'], $value['merges'], $ext);
        }
    }

    public function test_a_thai_windows_csv_keeps_what_was_written()
    {
        $path = tempnam(sys_get_temp_dir(), 'csv');
        file_put_contents($path, iconv('UTF-8', 'CP874', "ชื่อ;โทร;ยอด\nสมชาย;0812345678;1,250.50\n"));

        $sheet = Workbook::read($path, 'bank.csv')['sheets'][0];

        $this->assertSame([['ชื่อ', 'โทร', 'ยอด'], ['สมชาย', '0812345678', 1250.5]], Workbook::values($sheet));
        $this->assertSame('1,250.50', self::cell($sheet, 'C2')['v']);
        // The bank files read through the same
        $this->assertSame([['ชื่อ' => 'สมชาย', 'โทร' => '0812345678', 'ยอด' => '1,250.50']], array_map(fn ($row) => array_slice($row, 0, 3), Sheet::rows($path, 'bank.csv')));
    }

    public function test_a_numbers_file_is_read_through_libreoffice()
    {
        $user = User::factory()->create();
        $file = $this->inDrive($user, tempnam(sys_get_temp_dir(), 'n'), 'Budget.numbers');

        // Not set up: said so
        config(['services.office.url' => null]);
        $this->actingAs($user)->getJson("/drive/files/{$file->ref_id}/sheet")->assertStatus(422);

        config(['services.office.url' => 'http://office:3000']);
        $xlsx = self::workbook();
        Http::fake(fn (Request $request) => $request->url() === 'http://office:3000/convert'
            ? Http::response((string) file_get_contents($xlsx))
            : Http::response('', 404));

        $this->actingAs($user)->getJson("/drive/files/{$file->ref_id}/sheet")
            ->assertOk()
            ->assertJsonPath('converted', true)
            ->assertJsonPath('writable', false)
            ->assertJsonPath('sheets.0.name', 'Value');

        // An edit is saved as an xlsx beside it; the Numbers file stays as it was
        $saved = $this->actingAs($user)->postJson("/drive/files/{$file->ref_id}/sheet", ['ops' => [['op' => 'set', 'cell' => 'A9', 'value' => 'new']]])
            ->assertOk()
            ->assertJsonPath('moved_to.name', 'Budget.xlsx')
            ->json('moved_to.ref_id');
        $this->assertSame('new', self::cell(DriveSheets::sheet(DriveFile::where('ref_id', $saved)->firstOrFail(), 0), 'A9')['v']);
        $this->assertSame($file->fresh()->path, $file->path);
        Http::assertSentCount(2);
    }

    public function test_general_numbers_show_as_excel_shows_them()
    {
        $this->assertSame(
            ['3200000', '1547826.087', '0.3', '3744.215398', '-0.5', '1.23457E+11', '1E-10'],
            array_map(Workbook::general(...), [3200000.0, 1547826.0869565217, 0.1 + 0.2, 3744.2153975599495, -0.5, 123456789012.0, 1e-10]),
        );
    }

    public function test_an_ods_goes_through_libreoffice_when_it_is_here()
    {
        config(['services.office.url' => 'http://office:3000']);
        $xlsx = self::workbook();
        Http::fake(['office:3000/convert' => Http::response((string) file_get_contents($xlsx))]);

        $value = Workbook::read(base_path('tests/fixtures/sheets/book.ods'), 'book.ods')['sheets'][0];

        $this->assertSame('1,547,826', self::cell($value, 'D2')['v']);
        // Sent as a form with its file: what it is to become is in the body
        Http::assertSent(fn (Request $request) => (bool) preg_match('/name="to"\r\n(?:[^\r\n]+\r\n)*\r\nxlsx\r\n/', $request->body()));
    }

    public function test_its_sheets_and_rows_are_shown_to_whoever_may_see_it()
    {
        $user = User::factory()->create();
        $file = $this->inDrive($user, self::workbook(), 'Land.xlsx');

        $this->actingAs($user)->getJson("/drive/files/{$file->ref_id}/sheet")
            ->assertOk()
            ->assertJsonPath('sheets.0.range', 'A1:F6')
            ->assertJsonPath('sheets.1.name', 'Terms')
            ->assertJsonPath('editable', true)
            ->assertJsonPath('writable', true)
            ->assertJsonMissingPath('sheets.0.grid');

        $rows = $this->actingAs($user)->getJson("/drive/files/{$file->ref_id}/sheet/Value?from=2&to=3")
            ->assertOk()
            ->assertJsonPath('sheet.from', 2)
            ->assertJsonPath('sheet.grid.0.0.v', 'หนองเรือ')
            ->assertJsonPath('sheet.merges', [])
            ->json('sheet.grid');
        $this->assertCount(2, $rows);
        $this->actingAs($user)->getJson("/drive/files/{$file->ref_id}/sheet/9")->assertStatus(422);
        $this->actingAs($user)->get("/drive/files/{$file->ref_id}/sheet/pictures/..%2Fbook.json")->assertNotFound();

        $someone = User::factory()->create();
        $this->actingAs($someone)->getJson("/drive/files/{$file->ref_id}/sheet")->assertForbidden();
        $this->actingAs($someone)->postJson("/drive/files/{$file->ref_id}/sheet", ['ops' => [['op' => 'clear', 'range' => 'A1']]])->assertForbidden();
    }

    public function test_edits_are_saved_in_its_own_format_and_formulas_follow()
    {
        $user = User::factory()->create();
        $file = $this->inDrive($user, self::workbook(), 'Land.xlsx');
        $before = DriveSheets::version($file);

        $this->actingAs($user)->postJson("/drive/files/{$file->ref_id}/sheet", ['ops' => [
            ['op' => 'set', 'sheet' => 'Value', 'cell' => 'B2', 'value' => '9,200,000'],
            ['op' => 'set', 'cell' => 'G2', 'value' => '=D2*2'],
            ['op' => 'set', 'cell' => 'A8', 'values' => [['a', 1], ['b', '12%']]],
            ['op' => 'set', 'cell' => 'A10', 'value' => "'=not a formula"],
            ['op' => 'link', 'cell' => 'E3', 'url' => 'https://example.com/b'],
            ['op' => 'style', 'range' => 'A2:A3', 'bold' => true, 'fill' => '#FFEEAA'],
        ]])->assertOk()->assertJsonPath('kept_original', true);

        $file->refresh();
        $this->assertNotSame($before, DriveSheets::version($file));
        $this->assertSame('Land.xlsx', $file->name);
        $value = DriveSheets::sheet($file, 'Value');
        $this->assertSame('9,200,000', self::cell($value, 'B2')['v']);
        // Worked out again, and its own new formula
        $this->assertSame('1,600,000', self::cell($value, 'D2')['v']);
        $this->assertSame(['3200000', '=D2*2'], [self::cell($value, 'G2')['v'], self::cell($value, 'G2')['f']]);
        $this->assertSame(0.12, Workbook::value(self::cell($value, 'B9')));
        $this->assertSame('=not a formula', self::cell($value, 'A10')['v']);
        $this->assertSame('https://example.com/b', self::cell($value, 'E3')['l']);
        $this->assertTrue(DriveSheets::book($file)['styles'][self::cell($value, 'A2')['s']]['b']);

        // The file as it was is kept, once
        $original = $file->source;
        $this->assertSame('Land (original).xlsx', $original->name);
        $this->assertSame('8,900,000', self::cell(DriveSheets::sheet($original, 0), 'B2')['v']);
        $this->actingAs($user)->postJson("/drive/files/{$file->ref_id}/sheet", ['ops' => [['op' => 'clear', 'range' => 'A10']]])
            ->assertOk()->assertJsonPath('kept_original', false);
        $this->assertSame(2, DriveFile::count());
    }

    public function test_cells_can_be_merged_unmerged_formatted_and_cleared()
    {
        $user = User::factory()->create();
        $file = $this->inDrive($user, self::workbook(), 'Land.xlsx');

        // Style with underline, strikethrough, size, border, wrap, format, and merge
        $this->actingAs($user)->postJson("/drive/files/{$file->ref_id}/sheet", ['ops' => [
            ['op' => 'style', 'range' => 'B2', 'underline' => true, 'strikethrough' => true, 'size' => 16, 'border' => 'all', 'wrap' => true, 'format' => '฿#,##0.00'],
            ['op' => 'merge_cells', 'range' => 'G1:H2'],
        ]])->assertOk();

        $sheet = DriveSheets::sheet($file->fresh(), 0);
        $look = DriveSheets::book($file->fresh())['styles'][self::cell($sheet, 'B2')['s']];
        $this->assertTrue($look['u']);
        $this->assertTrue($look['x']);
        $this->assertTrue($look['w']);
        $this->assertEquals(16, $look['pt']);
        $this->assertTrue($look['bdt']);
        $this->assertContains('G1:H2', $sheet['merges']);

        // Unmerge and clear formats
        $this->actingAs($user)->postJson("/drive/files/{$file->ref_id}/sheet", ['ops' => [
            ['op' => 'unmerge_cells', 'range' => 'G1:H2'],
            ['op' => 'clear', 'range' => 'B2', 'contents' => false, 'formats' => true],
        ]])->assertOk();

        $sheetAfter = DriveSheets::sheet($file->fresh(), 0);
        $this->assertNotContains('G1:H2', $sheetAfter['merges']);
        // B2 still has its value because contents was false, but format was reset to General
        $this->assertSame('8900000', self::cell($sheetAfter, 'B2')['v']);
    }

    public function test_rows_columns_and_sheets_move_with_their_formulas()
    {
        $user = User::factory()->create();
        $file = $this->inDrive($user, self::workbook(), 'Land.xlsx');

        $this->actingAs($user)->postJson("/drive/files/{$file->ref_id}/sheet", ['ops' => [
            ['op' => 'insert_rows', 'at' => 2, 'count' => 1],
            ['op' => 'delete_cols', 'at' => 'C'],
            ['op' => 'add_sheet', 'name' => 'Notes'],
            ['op' => 'rename_sheet', 'sheet' => 'Terms', 'name' => 'เงื่อนไข'],
            ['op' => 'delete_sheet', 'sheet' => 'Notes'],
        ]])->assertOk()->assertJsonPath('sheets.1.name', 'เงื่อนไข');

        $value = DriveSheets::sheet($file->fresh(), 0);
        $this->assertSame('หนองเรือ', self::cell($value, 'A3')['v']);
        $this->assertSame('=AVERAGE(C3:C4)', self::cell($value, 'C5')['f']);
    }

    public function test_columns_and_rows_are_sized_and_pictures_placed()
    {
        $user = User::factory()->create();
        $picture = tempnam(sys_get_temp_dir(), 'png');
        $image = imagecreatetruecolor(400, 200);
        imagepng($image, $picture);
        $drawn = DriveFile::keep($picture, 'map.png', $user, null, $user);
        $file = $this->inDrive($user, self::workbook(), 'Land.xlsx');

        $this->actingAs($user)->postJson("/drive/files/{$file->ref_id}/sheet", ['ops' => [
            ['op' => 'width', 'at' => 'B', 'count' => 2, 'px' => 180],
            ['op' => 'height', 'at' => 3, 'px' => 40],
            ['op' => 'add_picture', 'file' => $drawn->ref_id, 'at' => 'B8'],
        ]])->assertOk();

        $value = DriveSheets::sheet($file->fresh(), 'Value');
        $this->assertSame([180, 180], [$value['widths'][2], $value['widths'][3]]);
        $this->assertSame(40, $value['heights'][3]);
        $this->assertSame(['n' => 0, 'at' => 'B8', 'x' => 0, 'y' => 0, 'w' => 400, 'h' => 200], array_intersect_key($value['pictures'][0], array_flip(['n', 'at', 'x', 'y', 'w', 'h'])));

        // Moved and made smaller, then the usual width back, then taken away
        $this->actingAs($user)->postJson("/drive/files/{$file->ref_id}/sheet", ['ops' => [
            ['op' => 'picture', 'n' => 0, 'at' => 'D10', 'x' => 12, 'y' => 4, 'w' => 200, 'h' => 100],
            ['op' => 'width', 'at' => 'B', 'px' => null],
        ]])->assertOk();
        $value = DriveSheets::sheet($file->fresh(), 'Value');
        $this->assertSame(['D10', 12, 4, 200, 100], [$value['pictures'][0]['at'], $value['pictures'][0]['x'], $value['pictures'][0]['y'], $value['pictures'][0]['w'], $value['pictures'][0]['h']]);
        $this->assertArrayNotHasKey(2, $value['widths']);
        $this->assertSame('image/png', $this->actingAs($user)->get("/drive/files/{$file->ref_id}/sheet/pictures/{$value['pictures'][0]['file']}")->assertOk()->headers->get('content-type'));

        $this->actingAs($user)->postJson("/drive/files/{$file->ref_id}/sheet", ['ops' => [['op' => 'picture', 'n' => 0, 'remove' => true]]])->assertOk();
        $this->assertSame([], DriveSheets::sheet($file->fresh(), 'Value')['pictures']);

        // Someone else's picture isn't put on it
        $theirs = DriveFile::keep(tap(tempnam(sys_get_temp_dir(), 'png'), fn ($path) => imagepng($image, $path)), 'theirs.png', $other = User::factory()->create(), null, $other);
        $this->actingAs($user)->postJson("/drive/files/{$file->ref_id}/sheet", ['ops' => [['op' => 'add_picture', 'file' => $theirs->ref_id, 'at' => 'A1']]])
            ->assertStatus(422);
    }

    /**
     * A book as Excel leaves one, with what PhpSpreadsheet doesn't write: a
     * picture and a shape on "Value", a text box alone on "Terms", a
     * threaded comment with a reply on Value!A2, SharePoint's properties and
     * an add-in's pane.
     */
    private static function excelsBook(): string
    {
        $book = IOFactory::load(self::workbook());
        $png = tempnam(sys_get_temp_dir(), 'pic').'.png';
        imagepng(imagecreatetruecolor(40, 20), $png);
        $picture = new Drawing;
        $picture->setPath($png);
        $picture->setCoordinates('B8');
        $picture->setCoordinates2('C10');
        $picture->setWorksheet($book->getSheetByName('Value'));
        $book->getSheetByName('Value')->getComment('A2')->setAuthor('tc={T1}')->getText()->createText('[Threaded comment] Your version of Excel allows you to read this threaded comment');
        $path = tempnam(sys_get_temp_dir(), 'excel').'.xlsx';
        (new Xlsx($book))->save($path);
        $book->disconnectWorksheets();

        $opened = new \ZipArchive;
        $opened->open($path);
        // Changed through Package: a part read back from an open ZipArchive after a change is empty
        $zip = new Package($opened);
        $put = fn (string $name, string $xml) => $zip->put($name, '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'."\n".$xml);
        $types = (string) $zip->get('[Content_Types].xml');
        $override = function (string $part, string $mime) use (&$types) {
            $types = str_replace('</Types>', '<Override PartName="/'.$part.'" ContentType="'.$mime.'"/></Types>', $types);
        };
        $rel = function (string $rels, string $id, string $type, string $target) use ($zip, $put) {
            $xml = (string) $zip->get($rels) ?: '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"></Relationships>';
            $xml = (string) preg_replace(['#^<\?xml[^>]*>\s*#', '#<Relationships\b([^>]*?)\s*/>#'], ['', '<Relationships$1></Relationships>'], $xml);
            $put($rels, str_replace('</Relationships>', '<Relationship Id="'.$id.'" Type="'.$type.'" Target="'.$target.'"/></Relationships>', $xml));
        };
        $shape = fn (int $id, string $words, int $row) => '<xdr:twoCellAnchor><xdr:from><xdr:col>3</xdr:col><xdr:colOff>0</xdr:colOff><xdr:row>'.$row.'</xdr:row><xdr:rowOff>0</xdr:rowOff></xdr:from><xdr:to><xdr:col>5</xdr:col><xdr:colOff>0</xdr:colOff><xdr:row>'.($row + 3).'</xdr:row><xdr:rowOff>0</xdr:rowOff></xdr:to><xdr:sp macro="" textlink=""><xdr:nvSpPr><xdr:cNvPr id="'.$id.'" name="TextBox '.$id.'"/><xdr:cNvSpPr txBox="1"/></xdr:nvSpPr><xdr:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="1000000" cy="500000"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></xdr:spPr><xdr:txBody><a:bodyPr/><a:lstStyle/><a:p><a:r><a:t>'.$words.'</a:t></a:r></a:p></xdr:txBody></xdr:sp><xdr:clientData/></xdr:twoCellAnchor>';

        // A shape beside the picture on Value, and a text box alone on Terms
        $drawing = (string) $zip->get('xl/drawings/drawing1.xml');
        // Its place as Excel keeps it: in EMUs, not always a whole pixel (9525)
        $drawing = (string) preg_replace('#<xdr:from><xdr:col>1</xdr:col><xdr:colOff>\d+</xdr:colOff>#', '<xdr:from><xdr:col>1</xdr:col><xdr:colOff>18974</xdr:colOff>', $drawing, 1);
        $zip->put('xl/drawings/drawing1.xml', str_replace('</xdr:wsDr>', $shape(1, 'Keep me', 9).'</xdr:wsDr>', $drawing));
        $put('xl/drawings/drawing9.xml', '<xdr:wsDr xmlns:xdr="http://schemas.openxmlformats.org/drawingml/2006/spreadsheetDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main">'.$shape(2, 'Box on Terms', 2).'</xdr:wsDr>');
        $override('xl/drawings/drawing9.xml', 'application/vnd.openxmlformats-officedocument.drawing+xml');
        $rel('xl/worksheets/_rels/sheet2.xml.rels', 'rId9', 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/drawing', '../drawings/drawing9.xml');
        $terms = (string) $zip->get('xl/worksheets/sheet2.xml');
        $terms = str_contains($terms, 'xmlns:r=') ? $terms : (string) preg_replace('#<worksheet\b#', '<worksheet xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"', $terms, 1);
        $zip->put('xl/worksheets/sheet2.xml', str_replace('</worksheet>', '<drawing r:id="rId9"/></worksheet>', $terms));

        // A threaded comment and its reply, and who wrote them
        $put('xl/persons/person.xml', '<personList xmlns="http://schemas.microsoft.com/office/spreadsheetml/2018/threadedcomments"><person displayName="Ada Lovelace" id="{P1}" userId="ada" providerId="None"/><person displayName="Grace Hopper" id="{P2}" userId="grace" providerId="None"/></personList>');
        $override('xl/persons/person.xml', 'application/vnd.ms-excel.person+xml');
        $rel('xl/_rels/workbook.xml.rels', 'rIdP1', 'http://schemas.microsoft.com/office/2017/10/relationships/person', 'persons/person.xml');
        $put('xl/threadedComments/threadedComment1.xml', '<ThreadedComments xmlns="http://schemas.microsoft.com/office/spreadsheetml/2018/threadedcomments"><threadedComment ref="A2" dT="2026-11-21T10:00:00.00" personId="{P1}" id="{T1}"><text>ราคานี้ถูกไหม</text></threadedComment><threadedComment ref="A2" dT="2026-11-21T11:00:00.00" personId="{P2}" id="{T2}" parentId="{T1}"><text>Checked: right</text></threadedComment></ThreadedComments>');
        $override('xl/threadedComments/threadedComment1.xml', 'application/vnd.ms-excel.threadedcomments+xml');
        $rel('xl/worksheets/_rels/sheet1.xml.rels', 'rIdT1', 'http://schemas.microsoft.com/office/2017/10/relationships/threadedComment', '../threadedComments/threadedComment1.xml');

        // SharePoint's properties and an add-in's pane
        $put('customXml/item1.xml', '<p:properties xmlns:p="http://schemas.microsoft.com/office/2006/metadata/properties"/>');
        $put('customXml/itemProps1.xml', '<ds:datastoreItem ds:itemID="{C1}" xmlns:ds="http://schemas.openxmlformats.org/officeDocument/2006/customXml"/>');
        $put('customXml/_rels/item1.xml.rels', '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/customXmlProps" Target="itemProps1.xml"/></Relationships>');
        $override('customXml/itemProps1.xml', 'application/vnd.openxmlformats-officedocument.customXmlProperties+xml');
        $rel('xl/_rels/workbook.xml.rels', 'rIdC1', 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/customXml', '../customXml/item1.xml');
        $put('xl/webextensions/taskpanes.xml', '<wetp:taskpanes xmlns:wetp="http://schemas.microsoft.com/office/webextensions/taskpanes/2010/11"/>');
        $override('xl/webextensions/taskpanes.xml', 'application/vnd.ms-office.webextensiontaskpanes+xml');
        $rel('_rels/.rels', 'rIdW1', 'http://schemas.microsoft.com/office/2011/relationships/webextensiontaskpanes', 'xl/webextensions/taskpanes.xml');

        $zip->put('[Content_Types].xml', $types);
        $zip->write();
        $opened->close();

        return $path;
    }

    /** @return array<string, string> a package's parts, by name */
    private static function partsOf(string $path): array
    {
        $zip = new \ZipArchive;
        $zip->open($path);
        $parts = [];

        for ($i = 0; $i < $zip->numFiles; $i++) {
            $parts[(string) $zip->getNameIndex($i)] = (string) $zip->getFromIndex($i);
        }

        $zip->close();

        return $parts;
    }

    public function test_a_save_keeps_what_phpspreadsheet_doesnt_write()
    {
        $user = User::factory()->create();
        $file = $this->inDrive($user, self::excelsBook(), 'Excel.xlsx');
        $thread = "Ada Lovelace: ราคานี้ถูกไหม\n↳ Grace Hopper: Checked: right";

        // Read: the thread's words, not the line Excel leaves for versions without threads
        $this->assertSame($thread, self::cell(DriveSheets::sheet($file, 'Value'), 'A2')['c']);

        foreach ([1, 2] as $save) {
            $this->actingAs($user)->postJson("/drive/files/{$file->ref_id}/sheet", ['ops' => [
                ['op' => 'set', 'sheet' => 'Value', 'cell' => 'A9', 'value' => "save {$save}"],
            ]])->assertOk();

            $file->refresh();
            $parts = self::partsOf(Storage::disk(DriveFile::DISK)->path($file->path));
            $drawings = implode("\n", array_intersect_key($parts, array_flip(preg_grep('#^xl/drawings/drawing\d+\.xml$#', array_keys($parts)))));

            $this->assertArrayHasKey('customXml/item1.xml', $parts, "save {$save}");
            $this->assertArrayHasKey('customXml/itemProps1.xml', $parts);
            $this->assertStringContainsString('customXml/item1.xml', $parts['xl/_rels/workbook.xml.rels']);
            $this->assertArrayHasKey('xl/webextensions/taskpanes.xml', $parts);
            $this->assertStringContainsString('webextensions/taskpanes.xml', $parts['_rels/.rels']);
            $this->assertStringContainsString('/customXml/itemProps1.xml', $parts['[Content_Types].xml']);
            // The shape beside the picture, and the text box on a sheet with no picture
            $this->assertStringContainsString('<a:t>Keep me</a:t>', $drawings);
            $this->assertStringContainsString('<a:t>Box on Terms</a:t>', $drawings);
            $this->assertStringContainsString('<xdr:pic>', $drawings);
            // The picture nobody moved, exactly where Excel had it
            $this->assertStringContainsString('<xdr:from><xdr:col>1</xdr:col><xdr:colOff>18974</xdr:colOff>', $drawings);
            // Every part still reads
            foreach ($parts as $name => $xml) {
                if (preg_match('#\.(xml|rels)$#', $name)) {
                    $this->assertNotFalse(simplexml_load_string($xml), $name);
                }
            }

            // The thread's words kept as the cell's note
            $value = DriveSheets::sheet($file, 'Value');
            $this->assertSame($thread, self::cell($value, 'A2')['c'], "save {$save}");
            $this->assertSame("save {$save}", self::cell($value, 'A9')['v']);
            $this->assertCount(1, $value['pictures']);
        }

        // The text box has its own drawing on Terms, which the sheet points at
        $terms = DriveSheets::sheet($file, 'Terms');
        $this->assertSame('Five years', self::cell($terms, 'A1')['v']);
    }

    public function test_everyone_with_it_open_is_told_what_changed()
    {
        Event::fake([SheetChanged::class]);
        $user = User::factory()->create(['name' => 'Ada']);
        $file = $this->inDrive($user, self::workbook(), 'Land.xlsx');

        // An edit in the app: the cells it reached as they show now, a formula's result too
        $this->actingAs($user)->postJson("/drive/files/{$file->ref_id}/sheet", ['ops' => [
            ['op' => 'set', 'sheet' => 'Value', 'cell' => 'B2', 'value' => 9200000],
            ['op' => 'set', 'sheet' => 'Value', 'cell' => 'G2', 'value' => '=B2*2'],
        ]])->assertOk();

        Event::assertDispatched(SheetChanged::class, function ($event) use ($file) {
            $said = $event->broadcastWith();

            return $event->change === 'edited'
                && $event->broadcastOn()->name === "presence-sheets.{$file->ref_id}"
                && $said['by'] === ['id' => $file->user_id, 'name' => 'Ada', 'via' => 'app']
                && $said['cells']['Value']['B2']['v'] === '9,200,000'
                && $said['cells']['Value']['G2']['v'] === '18400000'
                && $said['reload'] === false
                && $said['version'] === DriveSheets::version($file->fresh());
        });

        // By Claude over MCP; rows put in ask the others to read the sheet again
        SheetEdits::apply($file->fresh(), [['op' => 'insert_rows', 'sheet' => 'Value', 'at' => 2]], $user, via: 'claude');
        Event::assertDispatched(SheetChanged::class, fn ($event) => $event->change === 'edited' && $event->broadcastWith()['by']['via'] === 'claude' && $event->broadcastWith()['reload'] === true);

        // Other bytes put in its place: its new version
        $file->fresh()->replaceWith(new UploadedFile(self::workbook(), 'Land.xlsx', null, null, true));
        Event::assertDispatched(SheetChanged::class, fn ($event) => $event->change === 'version' && $event->broadcastWith()['version'] === DriveSheets::version($file->fresh()));
    }

    public function test_an_edit_that_cant_be_made_saves_nothing()
    {
        $user = User::factory()->create();
        $file = $this->inDrive($user, self::workbook(), 'Land.xlsx');
        $path = $file->path;

        $this->actingAs($user)->postJson("/drive/files/{$file->ref_id}/sheet", ['ops' => [
            ['op' => 'set', 'cell' => 'A1', 'value' => 'changed'],
            ['op' => 'delete_sheet', 'sheet' => 'Nowhere'],
        ]])->assertStatus(422)->assertJsonPath('message', 'Edit 2 (delete_sheet): It has no sheet “Nowhere”. Its sheets: Value, Terms.');

        $this->assertSame($path, $file->fresh()->path);
        $this->assertSame(1, DriveFile::count());
    }

    public function test_a_csv_stays_a_csv_written_as_it_was()
    {
        $user = User::factory()->create();
        $path = tempnam(sys_get_temp_dir(), 'csv');
        file_put_contents($path, "name,phone\nสมชาย,0812345678\n");
        $file = $this->inDrive($user, $path, 'people.csv');

        $this->actingAs($user)->postJson("/drive/files/{$file->ref_id}/sheet", ['ops' => [
            ['op' => 'set', 'cell' => 'A3', 'values' => [['สมหญิง', '0899999999']]],
        ]])->assertOk();

        $this->assertSame("name,phone\nสมชาย,0812345678\nสมหญิง,0899999999\n", str_replace('"', '', Storage::disk(DriveFile::DISK)->get($file->fresh()->path)));
        $this->actingAs($user)->postJson("/drive/files/{$file->ref_id}/sheet", ['ops' => [['op' => 'add_sheet', 'name' => 'Two']]])
            ->assertStatus(422);
    }

    public function test_a_table_import_reads_each_sheet_of_a_book_from_the_device_or_the_drive()
    {
        $user = User::factory()->create();
        $table = Table::factory()->for($user)->create();
        $expected = [
            ['ที่ดิน', 'ราคา', 'ไร่', 'ราคาต่อไร่', 'ประกาศ', ''],
            // Numbers plainly, every digit; a date as YYYY-MM-DD
            ['หนองเรือ', '8900000', '5.75', '1547826.0869565217', 'listing', '2026-11-21'],
        ];

        $sent = $this->actingAs($user)->post("/tables/{$table->ref_id}/import-sheet", [
            'file' => new UploadedFile(self::workbook(), 'Land.xlsx', null, null, true),
        ], ['Accept' => 'application/json'])->assertOk();
        $this->assertSame(['Value', 'Terms'], array_column($sent->json('sheets'), 'name'));
        $this->assertSame($expected, array_slice($sent->json('sheets.0.rows'), 0, 2));

        $file = $this->inDrive($user, self::workbook(), 'Land.xlsx');
        $this->actingAs($user)->postJson("/tables/{$table->ref_id}/import-sheet", ['drive' => $file->ref_id])
            ->assertOk()
            ->assertJsonPath('sheets.1.rows', [['Five years']]);

        // Another's Drive file isn't read
        $someone = User::factory()->create();
        $theirs = $this->inDrive($someone, self::workbook(), 'Theirs.xlsx');
        $this->actingAs($user)->postJson("/tables/{$table->ref_id}/import-sheet", ['drive' => $theirs->ref_id])->assertNotFound();
    }

    public function test_a_new_empty_spreadsheet_is_made_in_the_drive()
    {
        $user = User::factory()->create();

        $ref = $this->actingAs($user)->postJson('/sheets', ['name' => 'Budget'])
            ->assertCreated()
            ->assertJsonPath('file.name', 'Budget.xlsx')
            ->json('file.ref_id');

        $file = DriveFile::where('ref_id', $ref)->firstOrFail();
        $this->assertSame([['name' => 'Sheet1', 'rows' => 0]], array_map(fn ($s) => ['name' => $s['name'], 'rows' => $s['rows']], DriveSheets::book($file)['sheets']));
    }
}
