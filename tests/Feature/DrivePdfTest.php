<?php

namespace Tests\Feature;

use App\Models\Drive\DriveFile;
use App\Models\Drive\PdfExtract;
use App\Models\Knowledge\KnowledgeBase;
use App\Models\User;
use App\Support\Drive\PdfExtracting;
use App\Support\Knowledge\Sources;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\Client\Request;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Storage;
use Inertia\Testing\AssertableInertia as Assert;
use Tests\TestCase;

/**
 * A digital PDF in the Drive taken apart (#77): each page's own text and the
 * pictures it holds, by the text reader (docker/ocr's /extract, faked here as
 * it answers) when it comes in -- no OCR, a scanned page said to be one -- then
 * found by search, read by knowledge bases, and its pictures kept as files.
 */
class DrivePdfTest extends TestCase
{
    use RefreshDatabase;

    private const ID = '0123456789abcdef0123456789abcdef';

    /** What the reader says of a PDF: a digital page, a scanned one, and two pictures. */
    private const READ = [
        'id' => self::ID, 'page_count' => 2, 'kind' => 'mixed', 'ms' => 40,
        'pages' => [
            ['kind' => 'text', 'text' => "คู่มือเครื่องรดน้ำ\nThe pump runs for 30 seconds."],
            ['kind' => 'scan', 'text' => ''],
        ],
        'pictures' => [
            ['page' => 1, 'width' => 640, 'height' => 480, 'ext' => 'jpg'],
            ['page' => 2, 'width' => 300, 'height' => 300, 'ext' => 'png'],
        ],
    ];

    /** @var list<string> what was asked of the reader: "POST /extract" */
    private array $asked = [];

    private ?\Closure $instead = null;

    protected function setUp(): void
    {
        parent::setUp();

        config(['services.ocr.url' => 'http://ocr:3000', 'queue.default' => 'database']);
        Storage::fake(DriveFile::DISK);
        Storage::fake('local');
        Http::fake(function (Request $request) {
            $path = (string) parse_url($request->url(), PHP_URL_PATH);
            $this->asked[] = $request->method().' '.$path;

            if ($this->instead !== null) {
                return ($this->instead)($path);
            }

            return match (true) {
                $path === '/extract' => Http::response(self::READ),
                str_contains($path, '/pictures/') => Http::response('picture '.basename($path)),
                default => Http::response('', 204),
            };
        });
    }

    private function pdf(User $owner, string $name = 'Watering manual.pdf'): DriveFile
    {
        $temp = tempnam(sys_get_temp_dir(), 'pdf');
        file_put_contents($temp, "%PDF-1.7\n% a test PDF\n");

        return DriveFile::keep($temp, $name, $owner, null, $owner);
    }

    public function test_a_pdf_coming_in_is_taken_apart_page_by_page_with_its_pictures()
    {
        $user = User::factory()->create();
        $file = $this->pdf($user);
        $this->assertSame(PdfExtract::WAITING, $file->pdfExtract->state);

        $this->work('media');

        $extract = $file->pdfExtract()->firstOrFail();
        $this->assertSame([PdfExtract::DONE, 'mixed', 2], [$extract->state, $extract->kind, $extract->page_count]);
        $this->assertSame(['text', 'scan'], array_column($extract->pages, 'kind'));
        // Only the digital page's own words: nothing is read off the scan
        $this->assertSame("คู่มือเครื่องรดน้ำ\nThe pump runs for 30 seconds.", $extract->text);
        $this->assertSame('picture 0', Storage::disk('local')->get(PdfExtracting::pictureAt($file, 0, 'jpg')));
        $this->assertSame('picture 1', Storage::disk('local')->get(PdfExtracting::pictureAt($file, 1, 'png')));
        // Let go of on the reader once taken
        $this->assertContains('DELETE /extracts/'.self::ID, $this->asked);
    }

    public function test_its_text_and_pictures_are_shown_to_whoever_may_see_the_file()
    {
        $user = User::factory()->create();
        $file = $this->pdf($user);
        $this->work('media');

        $this->actingAs($user)->getJson("/drive/files/{$file->ref_id}/pdf")
            ->assertOk()
            ->assertJsonPath('on', true)
            ->assertJsonPath('pdf.kind', 'mixed')
            ->assertJsonPath('pdf.pages.1.kind', 'scan')
            ->assertJsonPath('pdf.pictures.1.ext', 'png');

        $picture = $this->actingAs($user)->get("/drive/files/{$file->ref_id}/pdf/pictures/1")->assertOk();
        $this->assertSame('image/png', $picture->headers->get('Content-Type'));
        $this->actingAs($user)->get("/drive/files/{$file->ref_id}/pdf/pictures/7")->assertNotFound();

        $someone = User::factory()->create();
        $this->actingAs($someone)->getJson("/drive/files/{$file->ref_id}/pdf")->assertForbidden();
        $this->actingAs($someone)->get("/drive/files/{$file->ref_id}/pdf/pictures/0")->assertForbidden();
    }

    public function test_search_and_knowledge_bases_find_a_pdf_by_its_words()
    {
        $user = User::factory()->create();
        $this->pdf($user);
        $this->work('media');
        // Another PDF, a scan: nothing of its own to find
        $this->instead = fn (string $path) => $path === '/extract'
            ? Http::response([...self::READ, 'pages' => [['kind' => 'scan', 'text' => '']], 'pictures' => [], 'kind' => 'scanned'])
            : Http::response('', 204);
        $this->pdf($user, 'Other.pdf');
        $this->work('media');

        $this->actingAs($user)->get(route('drive.index', ['q' => 'pump runs']))
            ->assertInertia(fn (Assert $page) => $page->count('files', 1)->where('files.0.name', 'Watering manual.pdf'));
        $this->actingAs($user)->get(route('drive.index', ['q' => 'เครื่องรดน้ำ']))
            ->assertInertia(fn (Assert $page) => $page->count('files', 1));

        $base = new KnowledgeBase(['title' => 'Manuals', 'sources' => [['kind' => 'drive', 'ref' => '']]]);
        $base->ownedBy($user, $user)->save();
        $read = iterator_to_array(Sources::documents($base), false);
        $this->assertSame(['Watering manual.pdf'], array_column($read, 'title'));
        $this->assertStringContainsString('The pump runs for 30 seconds.', $read[0]['text']);
    }

    public function test_it_is_read_again_on_asking_but_not_twice_at_once()
    {
        $user = User::factory()->create();
        $file = $this->pdf($user);

        $this->actingAs($user)->postJson("/drive/files/{$file->ref_id}/pdf")->assertStatus(409);
        $this->work('media');
        $this->actingAs($user)->postJson("/drive/files/{$file->ref_id}/pdf")->assertStatus(202)->assertJsonPath('pdf.state', 'waiting');

        $temp = tempnam(sys_get_temp_dir(), 'txt');
        file_put_contents($temp, 'plain words');
        $text = DriveFile::keep($temp, 'notes.txt', $user, null, $user);
        $this->actingAs($user)->postJson("/drive/files/{$text->ref_id}/pdf")->assertStatus(422);
    }

    public function test_its_pictures_go_into_the_drive_in_a_folder_beside_it()
    {
        $user = User::factory()->create();
        $file = $this->pdf($user);
        $this->work('media');

        $this->actingAs($user)->postJson("/drive/files/{$file->ref_id}/pdf/pictures")
            ->assertCreated()
            ->assertJsonPath('folder.name', 'Watering manual pictures')
            ->assertJsonPath('count', 2);

        $kept = $user->driveFiles()->whereHas('folder', fn ($q) => $q->where('name', 'Watering manual pictures'))->orderBy('name')->pluck('name')->all();
        $this->assertSame(['Watering manual 01 (page 1).jpg', 'Watering manual 02 (page 2).png'], $kept);
        // The extract keeps its own
        $this->assertTrue(Storage::disk('local')->exists(PdfExtracting::pictureAt($file, 0, 'jpg')));
    }

    public function test_what_went_wrong_is_said_and_its_pictures_go_with_the_file()
    {
        $user = User::factory()->create();
        $locked = $this->pdf($user, 'Locked.pdf');
        $this->instead = fn () => Http::response(['error' => 'The PDF is locked with a password'], 422);
        $this->work('media');
        $this->assertSame('The PDF is locked with a password', $locked->pdfExtract()->firstOrFail()->error);

        $this->instead = null;
        $file = $this->pdf($user);
        $this->work('media');
        $this->assertTrue(Storage::disk('local')->exists(PdfExtracting::pictureAt($file, 0, 'jpg')));

        $file->forceDelete();
        $this->assertFalse(Storage::disk('local')->exists(PdfExtracting::DIR.'/'.$file->ref_id));
    }

    public function test_nothing_is_read_where_the_reader_isnt_set_up()
    {
        config(['services.ocr.url' => null]);
        $user = User::factory()->create();
        $file = $this->pdf($user);

        $this->assertNull($file->pdfExtract);
        $this->actingAs($user)->getJson("/drive/files/{$file->ref_id}/pdf")->assertJsonPath('on', false)->assertJsonPath('pdf', null);
        $this->actingAs($user)->postJson("/drive/files/{$file->ref_id}/pdf")->assertStatus(422);
        $this->assertSame([], $this->asked);
    }
}
