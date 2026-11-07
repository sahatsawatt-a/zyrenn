<?php

namespace Tests\Feature;

use App\Jobs\MakeFilmFrames;
use App\Jobs\RunBrowserChecks;
use App\Mcp\Servers\UserServer;
use App\Mcp\Tools\BrowserChecks\GetBrowserRun;
use App\Models\Browser\BrowserRun;
use App\Models\Browser\BrowserSuite;
use App\Models\Drive\DriveFile;
use App\Models\User;
use App\Support\Browser\FilmFrames;
use App\Support\Browser\SuiteRun;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Queue;
use Illuminate\Testing\Fluent\AssertableJson;
use Tests\TestCase;

/**
 * A filmed run's films read at a glance: a picture every few seconds, side
 * by side in one strip kept in the run's Drive folder, each with the caption
 * that was up then -- made on the media queue once the run ends, for older
 * runs when their page is opened, and given over MCP when asked for.
 */
class BrowserFilmFramesTest extends TestCase
{
    use RefreshDatabase;

    private User $user;

    protected function setUp(): void
    {
        parent::setUp();
        config(['services.media.url' => 'http://media:3000']);
        $this->user = User::factory()->create();
    }

    /** A JPEG of `$width` × `$height`, as a data URL, as the media service draws them. */
    private static function picture(int $width, int $height): string
    {
        $image = imagecreatetruecolor($width, $height);
        ob_start();
        imagejpeg($image);

        return 'data:image/jpeg;base64,'.base64_encode((string) ob_get_clean());
    }

    /** A run as a demo leaves it: a check with a captioned step, filmed. */
    private function filmedRun(): BrowserRun
    {
        $suite = (new BrowserSuite(['title' => 'Shop', 'checks' => [['id' => 'c1', 'title' => 'Call a waiter', 'steps' => [
            ['do' => 'open', 'url' => 'https://example.com/'],
            ['do' => 'click', 'target' => 'Call a waiter', 'note' => 'Calling a waiter.'],
            ['do' => 'see', 'target' => 'On the way'],
        ]]]]))->ownedBy($this->user, $this->user);
        $suite->save();
        $film = DriveFile::factory()->for($this->user)->create(['kind' => 'video', 'mime' => 'video/mp4', 'name' => 'Shop.mp4']);

        return BrowserRun::create([
            'suite_id' => $suite->id, 'created_by' => $this->user->id, 'state' => BrowserRun::PASSED,
            'settings' => SuiteRun::settings('steady', captions: true, record: true), 'ended_at' => now(),
            'results' => [[
                'id' => 'c1', 'title' => 'Call a waiter', 'ok' => true, 'planned' => 3, 'refused' => [],
                'steps' => [['ok' => true, 'took' => 500, 'at' => 0], ['ok' => true, 'took' => 3000, 'at' => 4000], ['ok' => true, 'took' => 20, 'at' => 7500]],
                'video' => ['name' => $film->name, 'url' => $film->url(), 'ref_id' => $film->ref_id],
            ]],
        ]);
    }

    public function test_pictures_are_taken_every_few_seconds_at_most_24()
    {
        $this->assertSame([0.5, 3.5, 6.5, 9.5], FilmFrames::times(10));
        $this->assertCount(24, FilmFrames::times(600));
        $this->assertSame(25.5, FilmFrames::times(600)[1]);
        $this->assertSame([], FilmFrames::times(0));
    }

    public function test_a_caption_is_up_from_its_step_until_the_next_one()
    {
        $captions = FilmFrames::captions(
            [['id' => 'c1', 'steps' => [['at' => 0, 'took' => 500], ['at' => 4000, 'took' => 3000], ['at' => 7500, 'took' => 20], ['at' => 9000, 'took' => 4000]]]],
            ['c1' => ['steps' => [[], ['note' => 'Calling a waiter.'], [], ['note' => 'Last.']]]],
        );

        $this->assertNull(FilmFrames::captionAt($captions, 3999));
        $this->assertSame('Calling a waiter.', FilmFrames::captionAt($captions, 4000));
        $this->assertSame('Calling a waiter.', FilmFrames::captionAt($captions, 7499));
        $this->assertNull(FilmFrames::captionAt($captions, 7500));
        // The last step's, for as long as it took
        $this->assertSame('Last.', FilmFrames::captionAt($captions, 12999));
        $this->assertNull(FilmFrames::captionAt($captions, 13000));
    }

    public function test_pictures_are_joined_side_by_side_and_one_not_drawn_left_grey()
    {
        $strip = FilmFrames::joined([self::picture(480, 300), null, self::picture(480, 300)]);
        $image = imagecreatefromstring(base64_decode(substr($strip['data'], strlen('data:image/jpeg;base64,'))));

        $this->assertSame([FilmFrames::WIDTH * 3, 150], [imagesx($image), imagesy($image)]);
        $this->assertSame(150, $strip['height']);
    }

    public function test_a_filmed_run_gets_its_strip_with_the_caption_up_at_each_picture()
    {
        Http::fake([
            'media:3000/probe' => Http::response(['duration' => 10.0, 'width' => 1280, 'height' => 800, 'fps' => 25, 'video' => true, 'audio' => false, 'codec' => 'h264', 'size' => 1]),
            'media:3000/frames' => fn ($request) => Http::response(['frames' => array_map(fn () => self::picture(640, 400), $request->data()['times'])]),
        ]);
        $run = $this->filmedRun();

        $this->assertTrue(FilmFrames::wanted($run));
        (new MakeFilmFrames($run->id))->handle();
        $frames = $run->refresh()->results[0]['frames'];

        $this->assertSame([[0.5, null], [3.5, null], [6.5, 'Calling a waiter.'], [9.5, null]], array_map(fn (array $shot) => [$shot['at'], $shot['caption']], $frames['shots']));
        $this->assertSame([240, 150], [$frames['width'], $frames['height']]);
        $strip = DriveFile::where('ref_id', $frames['ref_id'])->firstOrFail();
        $this->assertSame('Shop - frames.jpg', $strip->name);
        $this->assertFalse(FilmFrames::wanted($run));

        // Over MCP when asked for, and only then
        UserServer::actingAs($this->user)->tool(GetBrowserRun::class, ['ref_id' => $run->ref_id])
            ->assertStructuredContent(fn (AssertableJson $json) => $json->missing('checks.0.frames')->etc());
        UserServer::actingAs($this->user)->tool(GetBrowserRun::class, ['ref_id' => $run->ref_id, 'frames' => true])
            ->assertStructuredContent(fn (AssertableJson $json) => $json
                ->where('checks.0.frames.strip', $strip->url())
                ->where('checks.0.frames.shots.2.caption', 'Calling a waiter.')
                ->etc());
    }

    public function test_made_after_a_filmed_run_and_for_an_older_one_when_its_page_is_opened()
    {
        Queue::fake();
        $run = $this->filmedRun();

        $this->actingAs($this->user)->getJson(route('checks.runs.show', $run))->assertOk();
        Queue::assertPushedOn('media', MakeFilmFrames::class);

        // A test, not filmed: none
        Queue::fake();
        Http::fake(['chrome:3000/check' => fn ($request) => Http::response([
            'steps' => array_map(fn () => ['ok' => true, 'took' => 10], $request->data()['steps']),
            'url' => 'https://example.com/', 'title' => 'Shop', 'refused' => [], 'video' => null,
        ])]);
        $quick = SuiteRun::start($run->suite, $this->user, SuiteRun::settings('quick'));
        (new RunBrowserChecks($quick->id))->handle();
        Queue::assertNotPushed(MakeFilmFrames::class);
    }
}
