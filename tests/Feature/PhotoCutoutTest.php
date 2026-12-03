<?php

namespace Tests\Feature;

use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\Client\Request;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Http;
use Inertia\Testing\AssertableInertia as Assert;
use Tests\TestCase;

/**
 * "Remove background" in the photo editor: the photo handed to the cut-out
 * model (faked), what it keeps handed back, and what is said when its
 * graphics card is taken, it is down, or this machine has none.
 */
class PhotoCutoutTest extends TestCase
{
    use RefreshDatabase;

    private function model(mixed $answer): void
    {
        config(['services.cutout.url' => 'http://cutout:3000']);
        Http::fake(['cutout:3000/cutout' => $answer]);
    }

    private function send(?UploadedFile $photo = null)
    {
        return $this->actingAs(User::factory()->create())
            ->postJson(route('drive.photo-cutouts'), ['photo' => $photo ?? UploadedFile::fake()->image('cat.jpg', 60, 40)]);
    }

    public function test_a_photo_is_answered_with_what_to_keep_of_it()
    {
        $this->model(Http::response('grey png', 200, ['Content-Type' => 'image/png']));
        $photo = UploadedFile::fake()->image('cat.jpg', 60, 40);

        $this->send($photo)->assertOk()->assertHeader('Content-Type', 'image/png')->assertContent('grey png');

        Http::assertSent(fn (Request $request) => $request->body() === $photo->getContent());
    }

    public function test_while_the_card_is_taken_it_says_what_it_waits_for()
    {
        $this->model(Http::response(['busy' => true, 'detail' => 'Another photo is being cut out'], 503));

        $this->send()->assertStatus(202)->assertExactJson(['waiting' => 'Another photo is being cut out']);
    }

    public function test_what_went_wrong_is_said()
    {
        $this->model(Http::response(['detail' => "The graphics card can't be used"], 500));

        $this->send()->assertStatus(502)->assertJson(['message' => "The graphics card can't be used"]);
    }

    public function test_a_service_that_is_down_is_said_so()
    {
        $this->model(Http::failedConnection());

        $this->send()->assertStatus(502)->assertJson(['message' => 'The service that removes backgrounds is not running']);
    }

    public function test_only_a_photo_is_sent_on()
    {
        $this->model(Http::response('never'));

        $this->send(UploadedFile::fake()->create('notes.pdf', 10, 'application/pdf'))->assertJsonValidationErrors('photo');
        $this->send(UploadedFile::fake()->image('wide.png', 4097, 10))->assertJsonValidationErrors('photo');

        Http::assertNothingSent();
    }

    public function test_a_machine_without_the_model_does_not_offer_it()
    {
        $this->send()->assertNotFound();
        $this->get(route('drive.index'))->assertInertia(fn (Assert $page) => $page->where('cutOut', false));

        config(['services.cutout.url' => 'http://cutout:3000']);
        $this->get(route('drive.index'))->assertInertia(fn (Assert $page) => $page->where('cutOut', true));
    }

    public function test_only_someone_signed_in_may_ask()
    {
        $this->model(Http::response('never'));

        $this->postJson(route('drive.photo-cutouts'))->assertUnauthorized();
    }
}
