<?php

namespace Tests\Feature;

use App\Jobs\JoinFilms;
use App\Jobs\RenderMedia;
use App\Models\Browser\BrowserRun;
use App\Models\Browser\BrowserSuite;
use App\Models\Drive\DriveFile;
use App\Models\User;
use App\Support\Browser\FilmJoin;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\Client\Request;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Queue;
use Illuminate\Support\Facades\Storage;
use Tests\TestCase;

/**
 * A demo's films joined into one video: each check's latest film in the
 * suite's order -- re-filming one check changes just that part -- with an
 * opening card, a card per check, every film fitted whole; asked for from a
 * run's page, prepared on the media queue, and followed until made.
 */
class BrowserFilmJoinTest extends TestCase
{
    use RefreshDatabase;

    private User $user;

    private BrowserSuite $suite;

    protected function setUp(): void
    {
        parent::setUp();
        Storage::fake(DriveFile::DISK);
        config(['services.media.url' => 'http://media:3000']);
        $this->user = User::factory()->create();
        $this->suite = (new BrowserSuite(['title' => 'OMS demo', 'checks' => [
            ['id' => 'in', 'title' => 'Sign in', 'steps' => [['do' => 'open', 'url' => 'https://example.com/']]],
            ['id' => 'c1', 'title' => 'Order', 'steps' => [['do' => 'open', 'url' => 'https://example.com/']]],
            ['id' => 'c2', 'title' => 'Call a waiter', 'steps' => [['do' => 'open', 'url' => 'https://example.com/']]],
            ['id' => 'c3', 'title' => 'Pay', 'steps' => [['do' => 'open', 'url' => 'https://example.com/']]],
        ]]))->ownedBy($this->user, $this->user);
        $this->suite->save();
    }

    private function film(string $name): DriveFile
    {
        return DriveFile::store(UploadedFile::fake()->create($name, 20, 'video/mp4'), $this->user, null, $this->user);
    }

    /** @param  array<string, DriveFile|null>  $films  by check id */
    private function runOf(array $films): BrowserRun
    {
        return BrowserRun::create([
            'suite_id' => $this->suite->id, 'created_by' => $this->user->id, 'state' => BrowserRun::PASSED,
            'settings' => ['record' => true, 'captions' => true, 'speed' => 'steady', 'checks' => []], 'ended_at' => now(),
            'results' => array_map(fn (string $id) => [
                'id' => $id, 'title' => collect($this->suite->checks)->firstWhere('id', $id)['title'], 'ok' => true, 'steps' => [],
                ...($id === 'in' ? ['sign_in' => 'local'] : []),
                'video' => $films[$id] ? ['name' => $films[$id]->name, 'url' => $films[$id]->url(), 'ref_id' => $films[$id]->ref_id] : null,
            ], array_keys($films)),
        ]);
    }

    public function test_each_checks_latest_film_in_the_suites_order_sign_ins_left_out()
    {
        [$order, $call, $call2] = [$this->film('Order.mp4'), $this->film('Call.mp4'), $this->film('Call again.mp4')];
        $first = $this->runOf(['in' => $this->film('Sign in.mp4'), 'c2' => $call, 'c1' => $order, 'c3' => null]);
        // Call a waiter filmed again, alone
        $second = $this->runOf(['c2' => $call2]);

        $this->assertSame([['title' => 'Order', 'film' => $order->ref_id], ['title' => 'Call a waiter', 'film' => $call2->ref_id]], FilmJoin::films($second));
        $this->assertSame([['title' => 'Order', 'film' => $order->ref_id], ['title' => 'Call a waiter', 'film' => $call->ref_id]], FilmJoin::films($first));
    }

    public function test_the_edit_is_an_opening_card_then_a_card_and_a_film_each_fitted_whole()
    {
        $edit = FilmJoin::edit('OMS demo', [['title' => 'Order', 'film' => 'aaa'], ['title' => 'Pay', 'film' => 'bbb']]);

        $this->assertSame([
            ['card' => ['text' => 'OMS demo'], 'from' => 0, 'to' => FilmJoin::OPENING],
            ['card' => ['text' => '1. Order'], 'from' => 0, 'to' => FilmJoin::CARD],
            ['source' => 'aaa', 'from' => 0, 'to' => 3600],
            ['card' => ['text' => '2. Pay'], 'from' => 0, 'to' => FilmJoin::CARD],
            ['source' => 'bbb', 'from' => 0, 'to' => 3600],
        ], $edit['pieces']);
        $this->assertSame(['aspect' => '16:9', 'fit' => 'contain', 'background' => '#0f172a', 'size' => 720], $edit['frame']);
        // A title already numbered is left as it is, not numbered twice
        $this->assertSame(['6. Pay', '2. Order'], array_column(array_column(array_slice(FilmJoin::edit('X', [['title' => '6. Pay', 'film' => 'a'], ['title' => 'Order', 'film' => 'b']])['pieces'], 1), 'card'), 'text'));
        // One film alone: no card of its own
        $this->assertCount(2, FilmJoin::edit('One', [['title' => 'Only', 'film' => 'aaa']])['pieces']);
    }

    public function test_asked_for_from_a_run_prepared_on_the_media_queue_and_followed()
    {
        Queue::fake();
        $run = $this->runOf(['c1' => $this->film('Order.mp4')]);

        $join = $this->actingAs($this->user)->postJson(route('checks.runs.join', $run))->assertAccepted()->json('join');
        Queue::assertPushedOn('media', JoinFilms::class);
        $this->getJson(route('checks.joins.show', $join))->assertJsonPath('state', 'preparing');

        // Only for whoever may change the suite, and followed only by whoever asked
        $stranger = User::factory()->create();
        $this->actingAs($stranger)->postJson(route('checks.runs.join', $run))->assertForbidden();
        $this->actingAs($stranger)->getJson(route('checks.joins.show', $join))->assertNotFound();
    }

    public function test_prepared_it_starts_a_render_of_the_cards_and_films()
    {
        Queue::fake();
        $films = ['c1' => $this->film('Order.mp4'), 'c2' => $this->film('Call.mp4')];
        $run = $this->runOf($films);
        Http::fake(fn (Request $request) => match (parse_url($request->url(), PHP_URL_PATH)) {
            '/probe' => Http::response(['duration' => 6.0, 'width' => 1280, 'height' => 800, 'fps' => 25, 'video' => true, 'audio' => false, 'codec' => 'h264', 'size' => 1]),
            default => Http::response(['state' => 'making', 'done' => 0.5]),
        });

        FilmJoin::prepare($run, $this->user, 'join-1');
        Queue::assertPushed(RenderMedia::class, fn (RenderMedia $job) => $job->edit['pieces'][2]['source'] === $films['c1']->ref_id);
        $this->actingAs($this->user);
        $state = FilmJoin::state('join-1', $this->user);
        $this->assertSame('making', $state['state']);
        $this->assertSame(2, $state['films']);
        $this->assertStringContainsString('5 pieces', $state['say']);

        // A suite never filmed: said so
        $this->suite = (new BrowserSuite(['title' => 'Unfilmed', 'checks' => [['id' => 'c3', 'title' => 'Pay', 'steps' => [['do' => 'open', 'url' => 'https://example.com/']]]]]))->ownedBy($this->user, $this->user);
        $this->suite->save();
        FilmJoin::prepare($this->runOf(['c3' => null]), $this->user, 'join-2');
        $this->assertSame(['state' => 'failed', 'error' => 'This run, and those before it, have no films to join.'], FilmJoin::state('join-2', $this->user));
    }
}
