<?php

namespace Tests\Feature;

use App\Jobs\MakeVideoPoster;
use App\Models\Drive\DriveFile;
use App\Models\User;
use App\Support\Media\Media;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Queue;
use Illuminate\Support\Facades\Storage;
use Tests\TestCase;

/**
 * The Drive's videos get their posters by themselves (drive:posters, every
 * ten minutes): a batch at a time, newest first, past the ones that have one
 * and the ones whose poster could not be made today.
 */
class DrivePostersTest extends TestCase
{
    use RefreshDatabase;

    private User $user;

    protected function setUp(): void
    {
        parent::setUp();
        Storage::fake('local');
        config(['services.media.url' => 'http://media:3000']);
        $this->user = User::factory()->create();
    }

    private function video(): DriveFile
    {
        return DriveFile::factory()->for($this->user)->create(['kind' => 'video', 'mime' => 'video/mp4', 'name' => 'clip.mp4']);
    }

    public function test_videos_without_a_poster_are_asked_for_a_batch_at_a_time_newest_first()
    {
        Http::fake(['media:3000/poster' => Http::response("\xFF\xD8\xFF poster")]);
        $posted = $this->video();
        Media::makePoster($posted);
        $older = $this->video();
        $newer = $this->video();
        $newest = $this->video();
        DriveFile::factory()->for($this->user)->create();
        Queue::fake();

        $this->artisan('drive:posters', ['--limit' => 2])->assertSuccessful()
            ->expectsOutput('2 posters asked for; 3 videos were without one.');

        $asked = Queue::pushed(MakeVideoPoster::class)->map(fn (MakeVideoPoster $job) => $job->fileId)->all();
        $this->assertSame([$newest->id, $newer->id], $asked);
        $this->assertNotContains($older->id, $asked);
    }

    public function test_a_dry_run_only_counts()
    {
        $this->video();
        Queue::fake();

        $this->artisan('drive:posters', ['--dry' => true])->assertSuccessful()
            ->expectsOutput('1 videos without a poster.');

        Queue::assertNothingPushed();
    }

    public function test_one_whose_poster_cannot_be_made_waits_a_day()
    {
        Http::fake(['media:3000/poster' => Http::response(['error' => 'no picture'], 500)]);
        $broken = $this->video();

        (new MakeVideoPoster($broken->id))->handle();

        $this->assertFalse(Media::hasPoster($broken));
        $this->assertTrue(Cache::has(MakeVideoPoster::failedKey($broken)));

        Queue::fake();
        $this->artisan('drive:posters')->assertSuccessful();
        Queue::assertNothingPushed();

        // A day on, it is tried again
        $this->travel(25)->hours();
        $this->artisan('drive:posters')->assertSuccessful();
        Queue::assertPushed(MakeVideoPoster::class, fn (MakeVideoPoster $job) => $job->fileId === $broken->id);
    }
}
