<?php

namespace Tests\Feature;

use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\Client\Request;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\File;
use Illuminate\Support\Facades\Http;
use Inertia\Testing\AssertableInertia as Assert;
use Tests\TestCase;

/**
 * The Lab's Documents tab (#86): the document-layout test's example pages,
 * each method's reading of them with its scores, and a page of your own read
 * live by one method at a time. The test run and the service are faked.
 */
class LabDocumentsTest extends TestCase
{
    use RefreshDatabase;

    private string $dir;

    protected function setUp(): void
    {
        parent::setUp();
        $this->dir = storage_path('framework/testing/lab-documents-'.uniqid());
        config(['services.layout.examples' => $this->dir]);
    }

    protected function tearDown(): void
    {
        File::deleteDirectory($this->dir);
        parent::tearDown();
    }

    /** A run as docker/layout's run.py and score.py leave it, of two pages and two methods. */
    private function aRun(string $at): void
    {
        File::ensureDirectoryExists("$at/set");
        File::put("$at/set/made-form.png", 'png');
        File::put("$at/set/thai-a.jpg", 'jpg');
        File::put("$at/manifest.json", json_encode([
            ['id' => 'made-form', 'set' => 'made', 'scenario' => 'made Thai · form', 'lang' => 'th', 'image' => 'made-form.png', 'pdf' => 'made-form.pdf',
                'answer' => ['text' => 'แบบคำขอ', 'regions' => [['kind' => 'title', 'box' => [0, 0, 10, 10], 'text' => 'แบบคำขอ', 'order' => 0]]]],
            ['id' => 'thai-a', 'set' => 'thai', 'scenario' => 'table parsing · medical', 'lang' => 'th', 'image' => 'thai-a.jpg', 'answer' => ['tables' => ['<table></table>']]],
        ]));
        foreach (['tesseract.psm3' => ['tesseract', 'psm3', 'Tesseract'], 'typhoon' => ['typhoon', null, 'Typhoon OCR 1.5']] as $key => [$method, $variant, $name]) {
            File::ensureDirectoryExists("$at/results/$key");
            File::put("$at/results/$key/_about.json", json_encode(['key' => $method, 'variant' => $variant, 'name' => $name, 'about' => "$name reads."]));
            File::put("$at/results/$key/made-form.json", json_encode(['regions' => [['kind' => 'title', 'box' => [0, 0, 10, 10], 'text' => 'แบบคำขอ', 'order' => 0]], 'text' => 'แบบคำขอ', 'ms' => 900, 'trace' => 'kept back']));
        }
        File::put("$at/results/typhoon/thai-a.json", json_encode(['error' => 'HTTPError: 500', 'trace' => 'x']));
        File::put("$at/results/scores.json", json_encode([
            'tesseract.psm3' => ['made-form' => ['cer' => 0.2, 'regions' => 1.0, 'ms' => 900]],
            'typhoon' => ['made-form' => ['cer' => 0.0, 'ms' => 20000], 'thai-a' => ['error' => 'HTTPError: 500']],
        ]));
    }

    public function test_a_kept_run_shows_its_pages_methods_and_scores()
    {
        $user = User::factory()->create();
        $this->actingAs($user)->get(route('lab.index', ['tab' => 'documents']))->assertInertia(fn (Assert $page) => $page->where('tab', 'documents')->where('on.documents', false));

        $from = storage_path('framework/testing/lab-run-'.uniqid());
        $this->aRun($from);
        $this->artisan('lab:documents', ['from' => $from])->expectsOutputToContain('2 pages and 2 methods kept')->assertSuccessful();
        File::deleteDirectory($from);

        $this->actingAs($user)->get(route('lab.index', ['tab' => 'documents']))->assertInertia(fn (Assert $page) => $page->where('on.documents', true));
        $listed = $this->actingAs($user)->getJson(route('lab.documents'))
            ->assertOk()
            ->assertJsonPath('pages.0.id', 'made-form')
            ->assertJsonPath('pages.0.pdf', true)
            ->assertJsonMissingPath('pages.0.answer')
            ->assertJsonPath('methods.0.key', 'tesseract.psm3')
            ->assertJsonPath('methods.0.variant', 'psm3')
            ->assertJsonPath('summary.typhoon.all.cer', 0)
            ->assertJsonPath('summary.typhoon.errors', 1)
            ->assertJsonPath('live', []);
        $this->assertEqualsWithDelta(1.0, $listed->json('summary')['tesseract.psm3']['made']['regions'], 0.0001);

        // One page: its answer, and each method's reading with its scores, the trace kept back
        $one = $this->actingAs($user)->getJson(route('lab.documents.page', 'made-form'))
            ->assertOk()
            ->assertJsonPath('page.answer.text', 'แบบคำขอ')
            ->assertJsonPath('results.typhoon.scores.cer', 0)
            ->assertJsonMissingPath('results.typhoon.trace');
        $this->assertSame(900, $one->json('results')['tesseract.psm3']['ms']);
        $this->actingAs($user)->getJson(route('lab.documents.page', 'thai-a'))->assertJsonPath('results.typhoon.error', 'HTTPError: 500');
        $this->actingAs($user)->get(route('lab.documents.picture', 'made-form'))->assertOk();
        $this->actingAs($user)->getJson(route('lab.documents.page', 'nothing'))->assertNotFound();
        $this->actingAs($user)->get(route('lab.documents.picture', 'nothing'))->assertNotFound();
    }

    public function test_a_page_of_your_own_is_read_by_the_method_chosen()
    {
        config(['services.layout.url' => 'http://layout:3000']);
        Http::fake([
            'layout:3000/health' => Http::response(['ok' => true, 'methods' => [['key' => 'ppstructure', 'name' => 'PP-StructureV3', 'about' => 'Reads.', 'variants' => []]]]),
            'layout:3000/read' => Http::sequence()
                ->push(['regions' => [['kind' => 'table', 'box' => [1, 2, 3, 4], 'text' => 'ก', 'order' => 0]], 'text' => 'ก', 'markdown' => '<table></table>', 'tables' => ['<table></table>'], 'ms' => 1200, 'width' => 800, 'height' => 1100])
                ->push(['error' => 'CUDA out of memory'], 500),
        ]);
        $user = User::factory()->create();

        $this->actingAs($user)->getJson(route('lab.documents'))->assertJsonPath('live.0.key', 'ppstructure');
        $this->actingAs($user)->postJson(route('lab.documents.read'), ['document' => UploadedFile::fake()->createWithContent('bill.png', 'png'), 'method' => 'ppstructure', 'lang' => 'tha+eng'])
            ->assertOk()
            ->assertJsonPath('regions.0.kind', 'table')
            ->assertJsonPath('width', 800);
        Http::assertSent(fn (Request $r) => $r->url() === 'http://layout:3000/read' && collect($r->data())->contains(fn ($part) => ($part['name'] ?? '') === 'method' && ($part['contents'] ?? '') === 'ppstructure'));

        // Only a method it offers
        $this->actingAs($user)->postJson(route('lab.documents.read'), ['document' => UploadedFile::fake()->createWithContent('bill.png', 'png'), 'method' => 'mineru'])
            ->assertJsonValidationErrors('method');

        // A method that could not, said
        $this->actingAs($user)->postJson(route('lab.documents.read'), ['document' => UploadedFile::fake()->createWithContent('bill.png', 'png'), 'method' => 'ppstructure'])
            ->assertStatus(502)
            ->assertJsonPath('message', 'CUDA out of memory.');
    }
}
