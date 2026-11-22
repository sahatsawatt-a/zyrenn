<?php

namespace Tests\Feature;

use App\Models\Drive\DriveFile;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\Client\Request;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Storage;
use Inertia\Testing\AssertableInertia as Assert;
use Tests\TestCase;

/**
 * The Lab (#79): DINO, Whisper and Tesseract tried plainly on a file
 * uploaded or picked from the Drive, keeping nothing. Every service faked.
 */
class LabTest extends TestCase
{
    use RefreshDatabase;

    public function test_the_lab_says_which_models_this_machine_has()
    {
        $user = User::factory()->create();

        $this->actingAs($user)->get(route('lab.index', ['tab' => 'speech']))
            ->assertOk()
            ->assertInertia(fn (Assert $page) => $page->component('lab/Index')
                ->where('tab', 'speech')
                ->where('on', ['pictures' => false, 'speech' => false, 'text' => false, 'documents' => false, 'pdf' => false, 'voice' => false, 'videos' => false, 'live' => true, 'hands' => true, 'animation' => true]));

        config(['services.dino.url' => 'http://dino:3000', 'services.ocr.url' => 'http://ocr:3000']);
        $this->actingAs($user)->get(route('lab.index', ['tab' => 'nonsense']))
            ->assertInertia(fn (Assert $page) => $page->where('tab', 'pictures')->where('on', ['pictures' => true, 'speech' => false, 'text' => true, 'documents' => false, 'pdf' => true, 'voice' => false, 'videos' => false, 'live' => true, 'hands' => true, 'animation' => true]));

        // Live reads the camera in the browser, so is there on any machine
        $this->actingAs($user)->get(route('lab.index', ['tab' => 'live']))
            ->assertInertia(fn (Assert $page) => $page->where('tab', 'live')->where('on.live', true));

        // Off, a tool refuses; and the Lab is in one's own sidebar
        $this->actingAs($user)->post(route('lab.speech'), ['recording' => UploadedFile::fake()->create('a.mp3', 10)], ['Accept' => 'application/json'])->assertUnprocessable();
        $this->actingAs($user)->get(route('lab.index'))->assertInertia(fn (Assert $page) => $page->where('sidebar.groups', fn ($groups) => collect($groups)->pluck('apps')->flatten()->contains('lab')));
    }

    public function test_dino_shows_where_it_looks_and_how_alike_two_pictures_are()
    {
        $this->fakeDino(['first' => [1.0, 0.0, 0.0], 'second' => [1.0, 1.0, 0.0]]);
        Http::fake(['dino:3000/attention' => Http::response(['over' => 'data:image/jpeg;base64,b3Zlcg==', 'map' => 'data:image/jpeg;base64,bWFw', 'grid' => [32, 24], 'device' => 'cuda'])]);
        $user = User::factory()->create();
        Storage::disk(DriveFile::DISK)->put('drive/test/second.png', 'second');
        $second = DriveFile::factory()->for($user)->create(['name' => 'second.png', 'path' => 'drive/test/second.png']);

        $this->actingAs($user)->postJson(route('lab.pictures'), [
            'first' => UploadedFile::fake()->createWithContent('first.png', 'first'),
            'second_drive' => $second->ref_id,
        ])
            ->assertOk()
            ->assertJsonPath('pictures.0.name', 'first.png')
            ->assertJsonPath('pictures.1.name', 'second.png')
            ->assertJsonPath('pictures.0.device', 'cuda')
            ->assertJsonPath('pictures.0.grid', [32, 24])
            ->assertJsonPath('alike', 0.7071)
            ->assertJsonPath('says', 'Very alike: most likely the same kind of thing');

        // Nothing was kept
        $this->assertSame(1, DriveFile::query()->count());
        // Another's picture can't be picked
        $theirs = DriveFile::factory()->create();
        $this->actingAs($user)->postJson(route('lab.pictures'), ['first_drive' => $theirs->ref_id])->assertForbidden();
        $this->actingAs($user)->postJson(route('lab.pictures'), [])->assertJsonValidationErrors('first');
    }

    public function test_whisper_streams_the_words_as_they_come()
    {
        config(['services.whisper.url' => 'http://whisper:3000']);
        Http::fake(['whisper:3000/transcribe' => Http::response(implode("\n", array_map(json_encode(...), [
            ['type' => 'progress', 'pct' => 40],
            ['type' => 'segment', 'text' => 'Please mind the gap.', 't' => '00:00:01'],
            ['type' => 'result', 'text' => 'Please mind the gap.', 'language' => 'en', 'duration_ms' => 6660, 'backend' => 'cuda', 'segments' => [['from' => 1000, 'to' => 3000, 'text' => 'Please mind the gap.']]],
        ]))."\n")]);
        $user = User::factory()->create();

        $response = $this->actingAs($user)->post(route('lab.speech'), [
            'recording' => UploadedFile::fake()->createWithContent('mrt.ogg', 'sound'),
            'language' => 'th',
        ]);

        $response->assertOk()->assertHeader('Content-Type', 'application/x-ndjson');
        $lines = array_map(fn (string $line) => json_decode($line, true), array_filter(explode("\n", $response->streamedContent())));
        $this->assertSame(['progress', 'segment', 'result'], array_column($lines, 'type'));
        $this->assertSame(['Please mind the gap.', 'en', 'cuda'], [$lines[2]['text'], $lines[2]['language'], $lines[2]['backend']]);
        $this->assertIsInt($lines[2]['ms']);
        Http::assertSent(fn (Request $request) => collect($request->data())->contains(fn ($part) => $part['name'] === 'language' && $part['contents'] === 'th'));
    }

    public function test_tesseract_reads_a_picture_or_a_pdf()
    {
        config(['services.ocr.url' => 'http://ocr:3000']);
        // A picture called broken.png is one it can't read
        Http::fake(['ocr:3000/read' => fn (Request $request) => collect($request->data())->firstWhere('name', 'file')['filename'] === 'broken.png'
            ? Http::response(['error' => 'Not a picture this can read'], 422)
            : Http::response([
                'kind' => 'pdf', 'lang' => 'tha+eng', 'page_count' => 1, 'ms' => 900,
                'pages' => [['width' => 2480, 'height' => 3508, 'text' => 'ใบเสร็จ Receipt', 'confidence' => 91.5, 'words' => [['text' => 'Receipt', 'conf' => 96.0, 'box' => [10, 20, 300, 60]]], 'picture' => 'data:image/jpeg;base64,cGFnZQ==', 'embedded' => '', 'embedded_quality' => 1.0]],
            ])]);
        $user = User::factory()->create();

        $this->actingAs($user)->postJson(route('lab.text'), [
            'document' => UploadedFile::fake()->createWithContent('receipt.pdf', '%PDF-1.4'),
            'lang' => 'eng',
        ])
            ->assertOk()
            ->assertJsonPath('pages.0.text', 'ใบเสร็จ Receipt')
            ->assertJsonPath('pages.0.words.0.box', [10, 20, 300, 60]);
        Http::assertSent(fn (Request $request) => collect($request->data())->contains(fn ($part) => $part['name'] === 'lang' && $part['contents'] === 'eng'));

        $this->actingAs($user)->postJson(route('lab.text'), ['document' => UploadedFile::fake()->create('a.pdf', 10), 'lang' => 'klingon'])->assertJsonValidationErrors('lang');

        $this->actingAs($user)->postJson(route('lab.text'), ['document' => UploadedFile::fake()->create('broken.png', 1)])
            ->assertStatus(502)
            ->assertJsonPath('message', 'Not a picture this can read.');
    }
}
