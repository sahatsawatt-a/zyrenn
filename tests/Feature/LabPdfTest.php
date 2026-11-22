<?php

namespace Tests\Feature;

use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\Client\Factory;
use Illuminate\Http\Client\Request;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Http;
use Tests\TestCase;

/**
 * The Lab's PDF tab (#77): a digital PDF taken apart as the Drive does it, by
 * the text reader (faked here as it answers), its pictures fetched from the
 * reader's own short-lived copy. Nothing is kept.
 */
class LabPdfTest extends TestCase
{
    use RefreshDatabase;

    private const ID = '0123456789abcdef0123456789abcdef';

    protected function setUp(): void
    {
        parent::setUp();

        config(['services.ocr.url' => 'http://ocr:3000']);
        Http::fake(function (Request $request) {
            $path = (string) parse_url($request->url(), PHP_URL_PATH);

            return match (true) {
                $path === '/extract' => Http::response([
                    'id' => self::ID, 'page_count' => 2, 'kind' => 'mixed', 'ms' => 30,
                    'pages' => [['kind' => 'text', 'text' => 'ใบเสร็จ Receipt'], ['kind' => 'scan', 'text' => '']],
                    'pictures' => [['page' => 1, 'width' => 400, 'height' => 300, 'ext' => 'png']],
                ]),
                $path === '/extracts/'.self::ID.'/pictures/0' => Http::response(base64_decode('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==')),
                default => Http::response(['error' => 'No such picture'], 404),
            };
        });
    }

    private function pdf(): UploadedFile
    {
        return UploadedFile::fake()->createWithContent('Receipt.pdf', "%PDF-1.7\n% a test\n");
    }

    public function test_a_pdf_is_taken_apart_page_by_page_with_its_pictures()
    {
        $user = User::factory()->create();

        $answer = $this->actingAs($user)->post('/lab/pdf', ['document' => $this->pdf()], ['Accept' => 'application/json'])
            ->assertOk()
            ->assertJsonPath('kind', 'mixed')
            ->assertJsonPath('pages.0.text', 'ใบเสร็จ Receipt')
            ->assertJsonPath('pages.1.kind', 'scan')
            ->json();

        $url = $answer['pictures'][0]['url'];
        $this->assertSame('/lab/pdf/'.self::ID.'/pictures/0', $url);
        $picture = $this->actingAs($user)->get($url)->assertOk();
        $this->assertSame('image/png', $picture->headers->get('Content-Type'));
        $this->assertStringStartsWith("\x89PNG", $picture->streamedContent());

        $this->actingAs($user)->get('/lab/pdf/'.self::ID.'/pictures/5')->assertNotFound();
        $this->actingAs($user)->get('/lab/pdf/not-an-id/pictures/0')->assertNotFound();
    }

    public function test_what_the_reader_says_is_shown_and_nothing_is_read_without_it()
    {
        $user = User::factory()->create();
        // The setUp fake would answer first: a fresh one for this test
        Http::swap(new Factory);
        Http::fake(['ocr:3000/*' => Http::response(['error' => 'The PDF is locked with a password'], 422)]);
        $this->actingAs($user)->post('/lab/pdf', ['document' => $this->pdf()], ['Accept' => 'application/json'])
            ->assertStatus(422)->assertJsonPath('message', 'The PDF is locked with a password.');

        config(['services.ocr.url' => null]);
        $this->actingAs($user)->post('/lab/pdf', ['document' => $this->pdf()], ['Accept' => 'application/json'])->assertStatus(422);
        $this->actingAs($user)->get('/lab/pdf/'.self::ID.'/pictures/0')->assertNotFound();
    }
}
