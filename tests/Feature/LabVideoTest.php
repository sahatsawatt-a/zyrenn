<?php

namespace Tests\Feature;

use App\Models\Drive\DriveFile;
use App\Models\Lab\VideoDownload;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\Client\Request;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Storage;
use Inertia\Testing\AssertableInertia as Assert;
use Tests\TestCase;

/**
 * The Lab's Videos tab (#185): a link looked at, then downloaded through the
 * downloader (docker/video, faked here as it answers) into its person's
 * Drive, in Downloads -- followed a moment at a time on the media queue,
 * stopped from the page, and each person's own.
 */
class LabVideoTest extends TestCase
{
    use RefreshDatabase;

    private const ID = '0123456789abcdef0123456789abcdef';

    private const LOOKED = [
        'title' => 'Soldering for beginners', 'uploader' => 'Maker Mai', 'duration' => 754,
        'picture' => 'https://i.ytimg.com/vi/abc/hq.jpg', 'site' => 'Youtube', 'url' => 'https://www.youtube.com/watch?v=abc',
        'heights' => [1080, 720, 360], 'sizes' => ['1080' => 90000000, '720' => 40000000, '360' => 12000000, 'audio' => 6000000],
    ];

    /** @var list<array<string, mixed>> what the downloader says of the download, in turn */
    private array $there = [];

    /** @var list<string> what was asked of it: "POST /jobs" */
    private array $asked = [];

    /** A test's own answers in place of the usual ones, given the path asked */
    private ?\Closure $instead = null;

    protected function setUp(): void
    {
        parent::setUp();

        config(['services.video.url' => 'http://video:3000', 'queue.default' => 'database']);
        Storage::fake(DriveFile::DISK);
        Http::fake(function (Request $request) {
            $path = (string) parse_url($request->url(), PHP_URL_PATH);
            $this->asked[] = $request->method().' '.$path;

            if ($this->instead !== null) {
                return ($this->instead)($path);
            }

            return match (true) {
                $path === '/look' => Http::response(self::LOOKED),
                $path === '/jobs' => Http::response(['id' => self::ID], 201),
                str_ends_with($path, '/file') => Http::response('fake video bytes'),
                str_ends_with($path, '/stop') => Http::response(['status' => 'downloading']),
                $request->method() === 'DELETE' => Http::response('', 204),
                default => Http::response(count($this->there) > 1 ? array_shift($this->there) : $this->there[0]),
            };
        });
    }

    private function saying(string $status, array $more = []): array
    {
        return ['status' => $status, 'percent' => 0, 'stage' => 'video', 'speed' => null, 'eta' => null, 'name' => null, 'size' => null, 'title' => null, 'error' => null, ...$more];
    }

    public function test_a_link_is_looked_at_with_the_qualities_it_comes_in()
    {
        $this->actingAs(User::factory()->create())
            ->postJson('/lab/videos/look', ['url' => 'https://www.youtube.com/watch?v=abc'])
            ->assertOk()
            ->assertJsonPath('title', 'Soldering for beginners')
            ->assertJsonPath('heights', [1080, 720, 360]);

        $this->assertSame(['POST /look'], $this->asked);
    }

    public function test_a_link_off_the_public_internet_is_refused_without_asking_the_downloader()
    {
        $user = User::factory()->create();

        foreach (['http://10.0.0.5/video.mp4', 'file:///etc/passwd', 'not a link'] as $url) {
            $this->actingAs($user)->postJson('/lab/videos/look', ['url' => $url])->assertJsonValidationErrors('url');
            $this->actingAs($user)->postJson('/lab/videos', ['url' => $url, 'quality' => 'best'])->assertJsonValidationErrors('url');
        }

        $this->assertSame([], $this->asked);
        $this->assertSame(0, VideoDownload::count());
    }

    public function test_what_the_site_says_is_shown_as_it_is()
    {
        $this->instead = fn () => Http::response(['error' => 'Video unavailable'], 422);

        $this->actingAs(User::factory()->create())
            ->postJson('/lab/videos/look', ['url' => 'https://www.youtube.com/watch?v=gone'])
            ->assertJsonValidationErrors(['url' => 'Video unavailable']);
    }

    public function test_it_downloads_a_moment_at_a_time_into_the_drive_downloads_folder()
    {
        $user = User::factory()->create();
        $this->there = [
            $this->saying('downloading', ['percent' => 40, 'speed' => 2500000, 'eta' => 12, 'title' => 'Soldering for beginners']),
            $this->saying('done', ['percent' => 100, 'name' => 'Soldering for beginners.mp4', 'size' => 16]),
        ];

        $ref = $this->actingAs($user)->postJson('/lab/videos', ['url' => 'https://www.youtube.com/watch?v=abc', 'quality' => '720', 'title' => 'Soldering for beginners'])
            ->assertCreated()
            ->assertJsonPath('download.status', 'waiting')
            ->json('download.ref_id');

        // Started there, then asked again a moment later
        $this->work('media');
        $download = VideoDownload::where('ref_id', $ref)->firstOrFail();
        $this->assertSame([VideoDownload::DOWNLOADING, self::ID], [$download->status, $download->job]);
        $this->assertContains('POST /jobs', $this->asked);

        $this->travel(2)->seconds();
        $this->work('media');
        $this->actingAs($user)->getJson('/lab/videos')
            ->assertJsonPath('downloads.0.percent', 40)
            ->assertJsonPath('downloads.0.speed', 2500000)
            ->assertJsonPath('downloads.0.eta', 12);

        $this->travel(2)->seconds();
        $this->work('media');
        $download->refresh();
        $file = $download->driveFile;
        $this->assertSame(VideoDownload::DONE, $download->status);
        $this->assertNull($download->job);
        $this->assertSame('Soldering for beginners.mp4', $file->name);
        $this->assertSame('Downloads', $file->folder->name);
        $this->assertSame($user->id, $file->user_id);
        $this->assertSame('fake video bytes', Storage::disk(DriveFile::DISK)->get($file->path));
        // Let go of there once kept
        $this->assertContains('DELETE /jobs/'.self::ID, $this->asked);

        $this->actingAs($user)->getJson('/lab/videos')
            ->assertJsonPath('downloads.0.status', 'done')
            ->assertJsonPath('downloads.0.file.ref_id', $file->ref_id)
            ->assertJsonPath('downloads.0.file.folder', $file->folder->ref_id);
    }

    public function test_what_went_wrong_there_is_said_on_the_download()
    {
        $user = User::factory()->create();
        $this->there = [$this->saying('failed', ['error' => 'It\'s bigger than the Drive takes. Pick a lower quality, or sound only.'])];

        $this->actingAs($user)->postJson('/lab/videos', ['url' => 'https://www.youtube.com/watch?v=abc', 'quality' => 'best'])->assertCreated();
        $this->work('media');
        $this->travel(2)->seconds();
        $this->work('media');

        $download = VideoDownload::firstOrFail();
        $this->assertSame(VideoDownload::FAILED, $download->status);
        $this->assertStringContainsString('lower quality', $download->error);
        $this->assertSame(0, DriveFile::count());
    }

    public function test_stopped_from_the_page_it_stops_there_and_is_followed_no_more()
    {
        $user = User::factory()->create();
        $this->there = [$this->saying('downloading', ['percent' => 10])];

        $ref = $this->actingAs($user)->postJson('/lab/videos', ['url' => 'https://www.youtube.com/watch?v=abc', 'quality' => 'audio'])->json('download.ref_id');
        $this->work('media');

        $this->actingAs($user)->postJson("/lab/videos/{$ref}/stop")->assertOk()->assertJsonPath('download.status', 'stopped');
        $this->assertContains('POST /jobs/'.self::ID.'/stop', $this->asked);
        $this->assertContains('DELETE /jobs/'.self::ID, $this->asked);

        // The next look finds it stopped and asks nothing more
        $asked = count($this->asked);
        $this->travel(2)->seconds();
        $this->work('media');
        $this->assertCount($asked, $this->asked);
        $this->assertSame(VideoDownload::STOPPED, VideoDownload::firstOrFail()->status);
    }

    public function test_a_downloader_that_restarted_meanwhile_fails_it_plainly()
    {
        $this->instead = fn (string $path) => $path === '/jobs'
            ? Http::response(['id' => self::ID], 201)
            : Http::response(['error' => 'No such download.'], 404);
        $user = User::factory()->create();

        $this->actingAs($user)->postJson('/lab/videos', ['url' => 'https://www.youtube.com/watch?v=abc', 'quality' => 'best']);
        $this->work('media');
        $this->travel(2)->seconds();
        $this->work('media');

        $this->assertSame('The downloader restarted before it finished. Try again.', VideoDownload::firstOrFail()->error);
    }

    public function test_each_person_sees_and_changes_only_their_own()
    {
        $mine = User::factory()->create();
        $theirs = User::factory()->create();
        $ref = $this->actingAs($mine)->postJson('/lab/videos', ['url' => 'https://www.youtube.com/watch?v=abc', 'quality' => 'best'])->json('download.ref_id');

        $this->actingAs($theirs)->getJson('/lab/videos')->assertJsonCount(0, 'downloads');
        $this->actingAs($theirs)->postJson("/lab/videos/{$ref}/stop")->assertNotFound();
        $this->actingAs($theirs)->deleteJson("/lab/videos/{$ref}")->assertNotFound();

        $this->actingAs($mine)->deleteJson("/lab/videos/{$ref}")->assertNoContent();
        $this->assertSame(0, VideoDownload::count());
    }

    public function test_the_tab_says_when_the_downloader_isnt_set_up()
    {
        config(['services.video.url' => null]);
        $user = User::factory()->create();

        $this->actingAs($user)->get('/lab?tab=videos')
            ->assertInertia(fn (Assert $page) => $page->where('tab', 'videos')->where('on.videos', false));
        $this->actingAs($user)->postJson('/lab/videos', ['url' => 'https://www.youtube.com/watch?v=abc', 'quality' => 'best'])->assertStatus(422);
        $this->assertSame(0, VideoDownload::count());
    }
}
