<?php

namespace Tests\Feature;

use App\Models\Drive\DriveFile;
use App\Models\Note\Note;
use App\Models\User;
use DOMDocument;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Storage;
use Illuminate\Testing\TestResponse;
use Tests\TestCase;
use ZipArchive;

/**
 * A note as a Word document (NoteDocx, from NoteExport::portable): Word's
 * own styles for what the note shows, its pictures inside it at their size
 * up to the page's width, and every part of it well-formed XML.
 */
class NoteWordTest extends TestCase
{
    use RefreshDatabase;

    /** A PNG as far as its size goes: the signature and its header chunk. */
    private static function png(int $width, int $height): string
    {
        $header = pack('NNCCCCC', $width, $height, 8, 6, 0, 0, 0);

        return "\x89PNG\r\n\x1a\n".pack('N', 13).'IHDR'.$header.pack('N', crc32('IHDR'.$header));
    }

    /**
     * The document's parts, each by its path.
     *
     * @return array<string, string>
     */
    private function parts(TestResponse $response): array
    {
        $path = tempnam(sys_get_temp_dir(), 'docx-test-');
        file_put_contents($path, $response->getContent());
        $zip = new ZipArchive;
        $this->assertTrue($zip->open($path));
        $parts = [];

        for ($at = 0; $at < $zip->numFiles; $at++) {
            $parts[(string) $zip->getNameIndex($at)] = (string) $zip->getFromIndex($at);
        }

        $zip->close();
        unlink($path);

        return $parts;
    }

    private function words(string $text, array ...$marks): array
    {
        return ['type' => 'text', 'text' => $text, ...($marks === [] ? [] : ['marks' => $marks])];
    }

    private function line(string ...$texts): array
    {
        return ['type' => 'paragraph', 'content' => array_map(fn (string $text) => $this->words($text), $texts)];
    }

    public function test_a_note_goes_out_as_word_with_its_styles_lists_table_and_pictures_inside()
    {
        Storage::fake('local');
        Http::fake(['chrome:3000/shots' => Http::response(['shots' => ['circ0001' => base64_encode(self::png(1800, 900))], 'finalUrl' => 'http://web:8080/notes/x'])]);
        $user = User::factory()->create();
        $photo = DriveFile::factory()->for($user)->create(['name' => 'Wiring photo.png']);
        Storage::disk('local')->put($photo->path, self::png(400, 300));

        $note = Note::factory()->for($user)->create(['title' => 'Lab & notes', 'content' => ['type' => 'doc', 'content' => [
            ['type' => 'heading', 'attrs' => ['level' => 2], 'content' => [$this->words('Wiring')]],
            ['type' => 'paragraph', 'content' => [
                $this->words('Plain, '),
                $this->words('bold', ['type' => 'bold']),
                $this->words(' and '),
                $this->words('a link', ['type' => 'link', 'attrs' => ['href' => 'https://example.com/?a=1&b=2']]),
                ['type' => 'hardBreak'],
                $this->words('x', ['type' => 'italic']),
                $this->words('2', ['type' => 'superscript']),
            ]],
            ['type' => 'bulletList', 'content' => [
                ['type' => 'listItem', 'content' => [$this->line('Red to 5V'), ['type' => 'orderedList', 'attrs' => ['start' => 3], 'content' => [
                    ['type' => 'listItem', 'content' => [$this->line('Third')]],
                ]]]],
            ]],
            ['type' => 'taskList', 'content' => [
                ['type' => 'taskItem', 'attrs' => ['checked' => true], 'content' => [$this->line('Soldered')]],
                ['type' => 'taskItem', 'attrs' => ['checked' => false], 'content' => [$this->line('Tested')]],
            ]],
            ['type' => 'table', 'content' => [
                ['type' => 'tableRow', 'content' => [
                    ['type' => 'tableHeader', 'content' => [$this->line('Part')]],
                    ['type' => 'tableHeader', 'content' => [$this->line('Ohms')]],
                ]],
                ['type' => 'tableRow', 'content' => [
                    ['type' => 'tableCell', 'content' => [$this->line('R1')]],
                    ['type' => 'tableCell', 'content' => [$this->line('10k')]],
                ]],
            ]],
            ['type' => 'codeBlock', 'attrs' => ['language' => 'cpp'], 'content' => [$this->words("void setup() {\n  pinMode(13, OUTPUT);\n}")]],
            ['type' => 'callout', 'attrs' => ['icon' => '⚠️'], 'content' => [$this->line('Unplug it first.')]],
            ['type' => 'image', 'attrs' => ['src' => '/drive/files/'.$photo->ref_id, 'alt' => 'wiring']],
            ['type' => 'codeBlock', 'attrs' => ['id' => 'circ0001', 'language' => 'circuit'], 'content' => [$this->words('R1 1 2 10k')]],
            ['type' => 'image', 'attrs' => ['src' => 'https://example.org/far.png', 'alt' => 'far away']],
            ['type' => 'horizontalRule'],
        ]]]);

        $response = $this->actingAs($user)->get(route('notes.word', $note))
            ->assertOk()
            ->assertHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document')
            ->assertHeaderMissing('X-Export-Warning');
        $this->assertStringContainsString("filename*=utf-8''Lab%20%26%20notes.docx", (string) $response->headers->get('Content-Disposition'));

        $parts = $this->parts($response);

        // Every part is XML a reader can open
        foreach ($parts as $path => $xml) {
            if (str_ends_with($path, '.xml') || str_ends_with($path, '.rels')) {
                $this->assertTrue((new DOMDocument)->loadXML($xml), "{$path} is well-formed");
            }
        }

        $body = $parts['word/document.xml'];
        $this->assertStringContainsString('<w:pStyle w:val="Title"/></w:pPr><w:r><w:t xml:space="preserve">Lab &amp; notes</w:t>', $body);
        $this->assertStringContainsString('<w:pStyle w:val="Heading2"/></w:pPr><w:r><w:t xml:space="preserve">Wiring</w:t>', $body);
        $this->assertStringContainsString('<w:rPr><w:b/></w:rPr><w:t xml:space="preserve">bold</w:t>', $body);
        $this->assertStringContainsString('<w:vertAlign w:val="superscript"/>', $body);
        $this->assertStringContainsString('<w:r><w:br/></w:r>', $body);

        // The link goes out of the document, its & kept whole
        $this->assertMatchesRegularExpression('#<w:hyperlink r:id="(rId\d+)"#', $body);
        $this->assertStringContainsString('Target="https://example.com/?a=1&amp;b=2" TargetMode="External"', $parts['word/_rels/document.xml.rels']);

        // A bullet, and in it a list counting from 3, a level in
        $this->assertStringContainsString('<w:numPr><w:ilvl w:val="0"/><w:numId w:val="1"/></w:numPr></w:pPr><w:r><w:t xml:space="preserve">Red to 5V', $body);
        $this->assertStringContainsString('<w:numPr><w:ilvl w:val="1"/><w:numId w:val="3"/></w:numPr></w:pPr><w:r><w:t xml:space="preserve">Third', $body);
        $this->assertStringContainsString('<w:num w:numId="3"><w:abstractNumId w:val="1"/><w:lvlOverride w:ilvl="1"><w:startOverride w:val="3"/>', $parts['word/numbering.xml']);
        $this->assertStringContainsString('<w:pStyle w:val="ListParagraph"/><w:ind w:left="720"/></w:pPr><w:r><w:t xml:space="preserve">☑ </w:t></w:r><w:r><w:t xml:space="preserve">Soldered', $body);
        $this->assertStringNotContainsString('<w:lvlText w:val="%2."/><w:lvlJc w:val="left"/><w:pPr><w:ind w:left="1440" w:hanging="360"/></w:pPr></w:lvl><w:lvl w:ilvl="2"><w:start w:val="1"/><w:numFmt w:val="lowerRoman"', $parts['word/numbering.xml']);
        $this->assertStringNotContainsString('lowerLetter', $parts['word/numbering.xml']);
        $this->assertStringContainsString('☐ ', $body);

        // The table, its header shaded and bold
        $this->assertSame(1, substr_count($body, '<w:tbl>'));
        $this->assertSame(2, substr_count($body, 'w:fill="F2F2F2"/></w:tcPr>'));
        $this->assertStringContainsString('<w:rPr><w:b/></w:rPr><w:t xml:space="preserve">Ohms</w:t>', $body);

        // Code a line a paragraph, its spaces kept; the callout a quote with its icon
        $this->assertSame(3, substr_count($body, '<w:pStyle w:val="Code"/>'), 'three lines of code, and the circuit is a picture, not code');
        $this->assertStringContainsString('<w:t xml:space="preserve">  pinMode(13, OUTPUT);</w:t>', $body);
        $this->assertStringContainsString('<w:pStyle w:val="Quote"/></w:pPr><w:r><w:t xml:space="preserve">⚠️ </w:t>', $body);

        // The photo at its size; the circuit's picture down to the page's width
        $this->assertSame(self::png(400, 300), $parts['word/media/image1.png']);
        $this->assertSame(self::png(1800, 900), $parts['word/media/image2.png']);
        $this->assertStringContainsString('<wp:extent cx="3810000" cy="2857500"/>', $body);
        $this->assertStringContainsString('<wp:extent cx="5486400" cy="2743200"/>', $body);
        $this->assertStringContainsString('<Default Extension="png" ContentType="image/png"/>', $parts['[Content_Types].xml']);

        // One on the web is a link to it, never fetched
        $this->assertStringContainsString('Target="https://example.org/far.png" TargetMode="External"', $parts['word/_rels/document.xml.rels']);
        Http::assertNotSent(fn ($request) => str_contains($request->url(), 'example.org'));

        $this->assertStringContainsString('<dc:title>Lab &amp; notes</dc:title>', $parts['docProps/core.xml']);
    }

    public function test_a_diagram_that_could_not_be_pictured_stays_as_code_with_a_warning_and_only_readers_get_it()
    {
        Http::fake(['chrome:3000/shots' => Http::response(['shots' => [], 'finalUrl' => 'http://web:8080/notes/x'])]);
        $user = User::factory()->create();
        $note = Note::factory()->for($user)->create(['title' => 'Wired', 'content' => ['type' => 'doc', 'content' => [
            ['type' => 'codeBlock', 'attrs' => ['id' => 'circ0001', 'language' => 'circuit'], 'content' => [$this->words('R1 1 2 10k')]],
        ]]]);

        $response = $this->actingAs($user)->get(route('notes.word', $note))
            ->assertOk()
            ->assertHeader('X-Export-Warning', 'One diagram could not be pictured and is left as its code.');
        $this->assertStringContainsString('<w:pStyle w:val="Code"/></w:pPr><w:r><w:t xml:space="preserve">R1 1 2 10k</w:t>', $this->parts($response)['word/document.xml']);

        $this->actingAs(User::factory()->create())->get(route('notes.word', $note))->assertForbidden();
    }

    public function test_the_notes_own_header_and_footer_go_in_with_the_pages_counted_by_word()
    {
        $this->travelTo(now()->setDate(2026, 11, 7));
        $user = User::factory()->create();
        $note = Note::factory()->for($user)->create(['title' => 'Lab & notes', 'content' => ['type' => 'doc', 'content' => [$this->line('Hi')]]]);

        $parts = $this->parts($this->actingAs($user)->get(route('notes.word', ['note' => $note, 'header' => 'Draft <1>', 'footer' => '{title} · {date} · page {page} of {pages}']))->assertOk());

        foreach (['word/header1.xml', 'word/footer1.xml', 'word/document.xml', 'word/_rels/document.xml.rels', '[Content_Types].xml'] as $path) {
            $this->assertTrue((new DOMDocument)->loadXML($parts[$path]), "{$path} is well-formed");
        }

        $this->assertStringContainsString('<w:t xml:space="preserve">Draft &lt;1&gt;</w:t>', $parts['word/header1.xml']);
        $footer = $parts['word/footer1.xml'];
        $this->assertStringContainsString('Lab &amp; notes</w:t>', $footer);
        $this->assertStringContainsString('7 November 2026</w:t>', $footer);
        // Its own words, then the corner numbers: Word's fields, so each page says its own
        $this->assertSame(2, substr_count($footer, '<w:fldSimple w:instr=" PAGE ">'));
        $this->assertSame(2, substr_count($footer, '<w:fldSimple w:instr=" NUMPAGES ">'));
        $this->assertStringContainsString('<w:headerReference w:type="default" r:id="rId3"/><w:footerReference w:type="default" r:id="rId4"/><w:pgSz', $parts['word/document.xml']);
        $this->assertStringContainsString('Target="header1.xml"', $parts['word/_rels/document.xml.rels']);
        $this->assertStringContainsString('PartName="/word/footer1.xml"', $parts['[Content_Types].xml']);

        // Asked for nothing: page numbers alone, as on the PDF
        $usual = $this->parts($this->actingAs($user)->get(route('notes.word', $note))->assertOk());
        $this->assertArrayNotHasKey('word/header1.xml', $usual);
        $this->assertSame(1, substr_count($usual['word/footer1.xml'], 'w:instr=" PAGE "'));

        // Numbers off and nothing written: no header or footer at all
        $bare = $this->parts($this->actingAs($user)->get(route('notes.word', ['note' => $note, 'numbers' => 0]))->assertOk());
        $this->assertArrayNotHasKey('word/footer1.xml', $bare);
        $this->assertStringNotContainsString('footerReference', $bare['word/document.xml']);

        $this->actingAs($user)->getJson(route('notes.word', ['note' => $note, 'header' => str_repeat('x', 201)]))->assertUnprocessable();
    }
}
