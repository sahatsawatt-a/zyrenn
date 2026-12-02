<?php

namespace Tests\Feature;

use App\Models\Downloads\Download;
use App\Models\Drive\DriveFile;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\Client\Request;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Storage;
use Inertia\Testing\AssertableInertia as Assert;
use Tests\TestCase;

/**
 * The Downloader app (#185, #199; the Lab's Videos tab before): a link looked
 * at, then downloaded through the downloader (docker/video, faked here as it
 * answers) into its person's Drive, in Downloads -- a video, with its cover
 * picture when asked, or a post's photos into a folder of their own --
 * followed a moment at a time on the media queue, stopped from the page, and
 * each person's own.
 */
class DownloadsTest extends TestCase
{
    use RefreshDatabase;

    private const ID = '0123456789abcdef0123456789abcdef';

    private const LOOKED = [
        'kind' => 'video', 'title' => 'Soldering for beginners', 'uploader' => 'Maker Mai', 'duration' => 754,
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
                str_contains($path, '/files/') => Http::response('fake bytes of file '.basename($path)),
                str_ends_with($path, '/stop') => Http::response(['status' => 'downloading']),
                $request->method() === 'DELETE' => Http::response('', 204),
                default => Http::response(count($this->there) > 1 ? array_shift($this->there) : $this->there[0]),
            };
        });
    }

    private function saying(string $status, array $more = []): array
    {
        return ['status' => $status, 'percent' => 0, 'stage' => 'video', 'speed' => null, 'eta' => null, 'name' => null, 'size' => null, 'title' => null, 'error' => null, 'files' => [], ...$more];
    }

    public function test_a_link_is_looked_at_with_the_qualities_it_comes_in()
    {
        $this->actingAs(User::factory()->create())
            ->postJson('/downloads/look', ['url' => 'https://www.youtube.com/watch?v=abc'])
            ->assertOk()
            ->assertJsonPath('title', 'Soldering for beginners')
            ->assertJsonPath('heights', [1080, 720, 360]);

        $this->assertSame(['POST /look'], $this->asked);
    }

    public function test_a_link_off_the_public_internet_is_refused_without_asking_the_downloader()
    {
        $user = User::factory()->create();

        foreach (['http://10.0.0.5/video.mp4', 'file:///etc/passwd', 'not a link'] as $url) {
            $this->actingAs($user)->postJson('/downloads/look', ['url' => $url])->assertJsonValidationErrors('url');
            $this->actingAs($user)->postJson('/downloads', ['url' => $url, 'quality' => 'best'])->assertJsonValidationErrors('url');
        }

        $this->assertSame([], $this->asked);
        $this->assertSame(0, Download::count());
    }

    public function test_what_the_site_says_is_shown_as_it_is()
    {
        $this->instead = fn () => Http::response(['error' => 'Video unavailable'], 422);

        $this->actingAs(User::factory()->create())
            ->postJson('/downloads/look', ['url' => 'https://www.youtube.com/watch?v=gone'])
            ->assertJsonValidationErrors(['url' => 'Video unavailable']);
    }

    public function test_it_downloads_a_moment_at_a_time_into_the_drive_downloads_folder()
    {
        $user = User::factory()->create();
        $this->there = [
            $this->saying('downloading', ['percent' => 40, 'speed' => 2500000, 'eta' => 12, 'title' => 'Soldering for beginners']),
            $this->saying('done', ['percent' => 100, 'name' => 'Soldering for beginners.mp4', 'size' => 16, 'files' => [['name' => 'Soldering for beginners.mp4', 'size' => 16, 'role' => 'video']]]),
        ];

        $ref = $this->actingAs($user)->postJson('/downloads', ['url' => 'https://www.youtube.com/watch?v=abc', 'quality' => '720', 'title' => 'Soldering for beginners'])
            ->assertCreated()
            ->assertJsonPath('download.status', 'waiting')
            ->json('download.ref_id');

        // Started there, then asked again a moment later
        $this->work('media');
        $download = Download::where('ref_id', $ref)->firstOrFail();
        $this->assertSame([Download::DOWNLOADING, self::ID], [$download->status, $download->job]);
        $this->assertContains('POST /jobs', $this->asked);

        $this->travel(2)->seconds();
        $this->work('media');
        $this->actingAs($user)->getJson('/downloads/list')
            ->assertJsonPath('downloads.0.percent', 40)
            ->assertJsonPath('downloads.0.speed', 2500000)
            ->assertJsonPath('downloads.0.eta', 12);

        $this->travel(2)->seconds();
        $this->work('media');
        $download->refresh();
        $file = $download->driveFile;
        $this->assertSame(Download::DONE, $download->status);
        $this->assertNull($download->job);
        $this->assertSame('Soldering for beginners.mp4', $file->name);
        $this->assertSame('Downloads', $file->folder->name);
        $this->assertSame($user->id, $file->user_id);
        $this->assertSame('fake bytes of file 0', Storage::disk(DriveFile::DISK)->get($file->path));
        // Let go of there once kept
        $this->assertContains('DELETE /jobs/'.self::ID, $this->asked);

        $this->actingAs($user)->getJson('/downloads/list')
            ->assertJsonPath('downloads.0.status', 'done')
            ->assertJsonPath('downloads.0.file.ref_id', $file->ref_id)
            ->assertJsonPath('downloads.0.file.folder', $file->folder->ref_id);
    }

    public function test_what_went_wrong_there_is_said_on_the_download()
    {
        $user = User::factory()->create();
        $this->there = [$this->saying('failed', ['error' => 'It\'s bigger than the Drive takes. Pick a lower quality, or sound only.'])];

        $this->actingAs($user)->postJson('/downloads', ['url' => 'https://www.youtube.com/watch?v=abc', 'quality' => 'best'])->assertCreated();
        $this->work('media');
        $this->travel(2)->seconds();
        $this->work('media');

        $download = Download::firstOrFail();
        $this->assertSame(Download::FAILED, $download->status);
        $this->assertStringContainsString('lower quality', $download->error);
        $this->assertSame(0, DriveFile::count());
    }

    public function test_stopped_from_the_page_it_stops_there_and_is_followed_no_more()
    {
        $user = User::factory()->create();
        $this->there = [$this->saying('downloading', ['percent' => 10])];

        $ref = $this->actingAs($user)->postJson('/downloads', ['url' => 'https://www.youtube.com/watch?v=abc', 'quality' => 'audio'])->json('download.ref_id');
        $this->work('media');

        $this->actingAs($user)->postJson("/downloads/{$ref}/stop")->assertOk()->assertJsonPath('download.status', 'stopped');
        $this->assertContains('POST /jobs/'.self::ID.'/stop', $this->asked);
        $this->assertContains('DELETE /jobs/'.self::ID, $this->asked);

        // The next look finds it stopped and asks nothing more
        $asked = count($this->asked);
        $this->travel(2)->seconds();
        $this->work('media');
        $this->assertCount($asked, $this->asked);
        $this->assertSame(Download::STOPPED, Download::firstOrFail()->status);
    }

    public function test_a_downloader_that_restarted_meanwhile_fails_it_plainly()
    {
        $this->instead = fn (string $path) => $path === '/jobs'
            ? Http::response(['id' => self::ID], 201)
            : Http::response(['error' => 'No such download.'], 404);
        $user = User::factory()->create();

        $this->actingAs($user)->postJson('/downloads', ['url' => 'https://www.youtube.com/watch?v=abc', 'quality' => 'best']);
        $this->work('media');
        $this->travel(2)->seconds();
        $this->work('media');

        $this->assertSame('The downloader restarted before it finished. Try again.', Download::firstOrFail()->error);
    }

    public function test_each_person_sees_and_changes_only_their_own()
    {
        $mine = User::factory()->create();
        $theirs = User::factory()->create();
        $ref = $this->actingAs($mine)->postJson('/downloads', ['url' => 'https://www.youtube.com/watch?v=abc', 'quality' => 'best'])->json('download.ref_id');

        $this->actingAs($theirs)->getJson('/downloads/list')->assertJsonCount(0, 'downloads');
        $this->actingAs($theirs)->postJson("/downloads/{$ref}/stop")->assertNotFound();
        $this->actingAs($theirs)->deleteJson("/downloads/{$ref}")->assertNotFound();

        $this->actingAs($mine)->deleteJson("/downloads/{$ref}")->assertNoContent();
        $this->assertSame(0, Download::count());
    }

    public function test_the_page_says_when_the_downloader_isnt_set_up()
    {
        config(['services.video.url' => null]);
        $user = User::factory()->create();

        $this->actingAs($user)->get('/downloads')
            ->assertInertia(fn (Assert $page) => $page->component('downloads/Index')->where('on', false));
        $this->actingAs($user)->postJson('/downloads', ['url' => 'https://www.youtube.com/watch?v=abc', 'quality' => 'best'])->assertStatus(422);
        $this->assertSame(0, Download::count());
    }

    public function test_the_lab_s_old_videos_tab_opens_the_downloader()
    {
        $this->actingAs(User::factory()->create())->get('/lab?tab=videos')->assertRedirect('/downloads');
    }

    public function test_a_post_is_looked_at_with_its_pieces()
    {
        $this->instead = fn () => Http::response([
            'kind' => 'post', 'title' => 'Post by gina', 'uploader' => 'Gina', 'duration' => null, 'picture' => 'https://cdn.example.com/1.jpg',
            'site' => 'Instagram', 'url' => 'https://www.instagram.com/p/abc/', 'heights' => [], 'sizes' => [],
            'items' => [['kind' => 'photo', 'picture' => 'https://cdn.example.com/1.jpg'], ['kind' => 'video', 'picture' => 'https://cdn.example.com/2.jpg']],
        ]);

        $this->actingAs(User::factory()->create())
            ->postJson('/downloads/look', ['url' => 'https://www.instagram.com/p/abc/'])
            ->assertOk()
            ->assertJsonPath('kind', 'post')
            ->assertJsonPath('items.1.kind', 'video');
    }

    public function test_a_post_s_photos_are_kept_in_order_in_a_folder_of_its_own_in_downloads()
    {
        $user = User::factory()->create();
        $photos = [
            ['name' => 'Post by gina 01.jpg', 'size' => 20, 'role' => 'photo'],
            ['name' => 'Post by gina 02.jpg', 'size' => 20, 'role' => 'photo'],
            ['name' => 'Post by gina 03.mp4', 'size' => 20, 'role' => 'video'],
        ];
        $this->there = [$this->saying('done', ['percent' => 100, 'title' => 'Post by gina', 'name' => $photos[0]['name'], 'size' => 20, 'files' => $photos])];

        $ref = $this->actingAs($user)->postJson('/downloads', ['url' => 'https://www.instagram.com/p/abc/', 'quality' => 'post', 'title' => 'Post by gina/Shanghai', 'cover' => true])
            ->assertCreated()
            ->json('download.ref_id');
        $this->work('media');
        $this->travel(2)->seconds();
        $this->work('media');

        $download = Download::where('ref_id', $ref)->firstOrFail();
        $this->assertSame(Download::DONE, $download->status);
        // A post has no cover of its own to keep: its photos are it
        $this->assertFalse($download->cover);
        $this->assertSame(3, $download->file_count);
        $this->assertSame(60, $download->bytes);
        // "/" would be a folder in a folder
        $this->assertSame('Post by gina-Shanghai', $download->driveFolder->name);
        $this->assertSame('Downloads', $download->driveFolder->parent->name);
        $kept = DriveFile::where('folder_id', $download->drive_folder_id)->orderBy('id')->get();
        $this->assertSame(['Post by gina 01.jpg', 'Post by gina 02.jpg', 'Post by gina 03.mp4'], $kept->pluck('name')->all());
        $this->assertSame('fake bytes of file 2', Storage::disk(DriveFile::DISK)->get($kept[2]->path));
        $this->assertSame($kept[0]->id, $download->drive_file_id);
        foreach ([0, 1, 2] as $n) {
            $this->assertContains('GET /jobs/'.self::ID.'/files/'.$n, $this->asked);
        }

        $this->actingAs($user)->getJson('/downloads/list')
            ->assertJsonPath('downloads.0.files', 3)
            ->assertJsonPath('downloads.0.bytes', 60)
            ->assertJsonPath('downloads.0.folder.ref_id', $download->driveFolder->ref_id)
            ->assertJsonPath('downloads.0.folder.name', 'Post by gina-Shanghai');
    }

    public function test_a_video_s_cover_picture_is_asked_for_and_kept_beside_it()
    {
        $user = User::factory()->create();
        $sent = null;
        $this->instead = function (string $path) {
            return match (true) {
                $path === '/jobs' => Http::response(['id' => self::ID], 201),
                str_contains($path, '/files/') => Http::response('fake bytes of file '.basename($path)),
                default => Http::response($this->saying('done', ['percent' => 100, 'name' => 'Reel.mp4', 'size' => 20, 'files' => [
                    ['name' => 'Reel.mp4', 'size' => 20, 'role' => 'video'],
                    ['name' => 'Reel - cover.jpg', 'size' => 20, 'role' => 'cover'],
                ]])),
            };
        };
        Http::fake(function (Request $request) use (&$sent) {
            $path = (string) parse_url($request->url(), PHP_URL_PATH);
            $this->asked[] = $request->method().' '.$path;
            $sent = $path === '/jobs' ? json_decode($request->body(), true) : $sent;

            return ($this->instead)($path);
        });

        $this->actingAs($user)->postJson('/downloads', ['url' => 'https://www.instagram.com/reel/abc/', 'quality' => '720', 'cover' => true])
            ->assertCreated()
            ->assertJsonPath('download.cover', true);
        $this->work('media');
        $this->travel(2)->seconds();
        $this->work('media');

        $this->assertTrue($sent['cover']);
        $download = Download::firstOrFail();
        $this->assertSame(Download::DONE, $download->status);
        $this->assertSame('Downloads', $download->driveFolder->name);
        $this->assertSame(['Reel.mp4', 'Reel - cover.jpg'], DriveFile::where('folder_id', $download->drive_folder_id)->orderBy('id')->pluck('name')->all());
    }

    public function test_sound_alone_has_no_cover()
    {
        $this->actingAs(User::factory()->create())
            ->postJson('/downloads', ['url' => 'https://www.youtube.com/watch?v=abc', 'quality' => 'audio', 'cover' => true])
            ->assertCreated()
            ->assertJsonPath('download.cover', false);
    }
}
