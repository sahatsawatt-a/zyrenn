<?php

namespace Tests\Feature;

use App\Mcp\Scopes;
use App\Mcp\Servers\UserServer;
use App\Mcp\Tools\Drive\DownloadLink;
use App\Mcp\Tools\Drive\GetDownload;
use App\Mcp\Tools\Drive\LookAtLink;
use App\Mcp\Tools\Drive\StopDownload;
use App\Models\Downloads\Download;
use App\Models\Drive\DriveFile;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\Client\Request;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Sleep;
use Illuminate\Testing\Fluent\AssertableJson;
use Tests\TestCase;

/**
 * The Downloader over MCP: a link looked at, downloaded into the user's own
 * Drive, waited for, followed and stopped, by the rules the app's page keeps
 * (DownloadsTest). The downloader (docker/video) is faked as it answers.
 */
class McpDownloadsTest extends TestCase
{
    use RefreshDatabase;

    private const URL = 'https://www.youtube.com/watch?v=abc';

    private const DONE = ['status' => 'done', 'percent' => 100, 'stage' => null, 'speed' => null, 'eta' => null, 'size' => 20, 'title' => null, 'error' => null];

    /** @var array<string, mixed> what is at the link */
    private array $at = [
        'kind' => 'video', 'title' => 'Soldering for beginners', 'uploader' => 'Maker Mai', 'duration' => 754,
        'picture' => null, 'site' => 'Youtube', 'url' => self::URL,
        'heights' => [1080, 720], 'sizes' => ['1080' => 90000000, '720' => null, 'audio' => 6000000],
    ];

    /** @var list<array<string, mixed>> the files it makes */
    private array $files = [['name' => 'Soldering for beginners.mp4', 'size' => 20, 'role' => 'video']];

    /** @var array<string, mixed>|null what was asked to be downloaded */
    private ?array $started = null;

    private User $user;

    protected function setUp(): void
    {
        parent::setUp();

        config(['services.video.url' => 'http://video:3000', 'queue.default' => 'database']);
        Storage::fake(DriveFile::DISK);
        $this->user = User::factory()->create();

        // While a tool waits, the media worker does its part and time goes by
        Sleep::fake(syncWithCarbon: true);
        Sleep::whenFakingSleep(fn () => $this->work('media'));

        Http::fake(function (Request $request) {
            $path = (string) parse_url($request->url(), PHP_URL_PATH);

            if ($path === '/jobs') {
                $this->started = $request->data();
            }

            return match (true) {
                $path === '/look' => Http::response($this->at),
                $path === '/jobs' => Http::response(['id' => str_repeat('a', 32)], 201),
                str_contains($path, '/files/') => Http::response("\x00\x00\x00\x18ftypmp42\x00\x00\x00\x00mp42isom"),
                $request->method() === 'DELETE' => Http::response('', 204),
                default => Http::response([...self::DONE, 'name' => $this->files[0]['name'], 'files' => $this->files]),
            };
        });
    }

    public function test_a_link_is_looked_at_with_its_qualities()
    {
        UserServer::actingAs($this->user)->tool(LookAtLink::class, ['url' => self::URL])
            ->assertOk()
            ->assertStructuredContent(fn (AssertableJson $json) => $json
                ->where('kind', 'video')
                ->where('seconds', 754)
                ->where('qualities', [['quality' => '1080', 'bytes' => 90000000], ['quality' => '720', 'bytes' => null], ['quality' => 'audio', 'bytes' => 6000000]])
                ->etc());

        $this->assertSame(0, Download::count());
    }

    public function test_a_video_is_downloaded_at_its_best_and_waited_for()
    {
        UserServer::actingAs($this->user)->tool(DownloadLink::class, ['url' => self::URL])
            ->assertOk()
            ->assertStructuredContent(fn (AssertableJson $json) => $json
                ->where('status', 'done')
                ->where('quality', 'best')
                ->where('folder', 'Downloads')
                ->where('file.name', 'Soldering for beginners.mp4')
                ->where('file.markdown', fn (string $line) => str_starts_with($line, '<video src="/drive/files/'))
                ->missing('percent')
                ->etc());

        $this->assertSame($this->user->id, DriveFile::firstOrFail()->user_id);
    }

    public function test_the_best_the_drive_takes_is_chosen()
    {
        $this->at['sizes']['1080'] = 900 * 1024 * 1024;
        $this->at['sizes']['720'] = 200 * 1024 * 1024;

        UserServer::actingAs($this->user)->tool(DownloadLink::class, ['url' => self::URL])->assertOk();
        $this->assertSame('720', $this->started['quality']);

        $this->at['sizes']['720'] = 600 * 1024 * 1024;
        UserServer::actingAs($this->user)->tool(DownloadLink::class, ['url' => self::URL])
            ->assertHasErrors()
            ->assertSee('"quality": "audio"');
        $this->assertSame(1, Download::count());
    }

    public function test_a_post_comes_whole_into_a_folder_of_its_own()
    {
        $this->at = [...$this->at, 'kind' => 'post', 'title' => 'Post by gina', 'duration' => null, 'heights' => [], 'sizes' => [],
            'items' => [['kind' => 'photo', 'picture' => null], ['kind' => 'photo', 'picture' => null], ['kind' => 'video', 'picture' => null]]];
        $this->files = [['name' => 'Post by gina 01.jpg', 'size' => 20, 'role' => 'photo'], ['name' => 'Post by gina 02.jpg', 'size' => 20, 'role' => 'photo']];

        UserServer::actingAs($this->user)->tool(LookAtLink::class, ['url' => self::URL])
            ->assertStructuredContent(fn (AssertableJson $json) => $json->where('photos', 2)->where('videos', 1)->missing('qualities')->etc());

        // A quality is a video's: a post is whole whatever is asked
        UserServer::actingAs($this->user)->tool(DownloadLink::class, ['url' => self::URL, 'quality' => '720'])
            ->assertOk()
            ->assertStructuredContent(fn (AssertableJson $json) => $json->where('quality', 'post')->where('files', 2)->where('folder', 'Downloads/Post by gina')->etc());
    }

    public function test_one_not_waited_for_is_followed_and_stopped()
    {
        UserServer::actingAs($this->user)->tool(DownloadLink::class, ['url' => self::URL, 'wait' => 0])
            ->assertStructuredContent(fn (AssertableJson $json) => $json->where('status', 'waiting')->where('percent', 0)->etc());
        $first = Download::firstOrFail();

        UserServer::actingAs($this->user)->tool(StopDownload::class, ['ref_id' => $first->ref_id])
            ->assertStructuredContent(fn (AssertableJson $json) => $json->where('status', 'stopped')->etc());

        UserServer::actingAs($this->user)->tool(DownloadLink::class, ['url' => self::URL, 'quality' => 'audio', 'wait' => 0])->assertOk();
        UserServer::actingAs($this->user)->tool(GetDownload::class, ['ref_id' => Download::latest('id')->firstOrFail()->ref_id, 'wait' => 10])
            ->assertStructuredContent(fn (AssertableJson $json) => $json->where('status', 'done')->etc());

        UserServer::actingAs($this->user)->tool(GetDownload::class)
            ->assertStructuredContent(fn (AssertableJson $json) => $json->has('downloads', 2)->where('downloads.1.status', 'stopped'));
    }

    public function test_another_persons_download_and_a_private_address_are_refused()
    {
        UserServer::actingAs($this->user)->tool(DownloadLink::class, ['url' => self::URL, 'wait' => 0])->assertOk();
        $ref = Download::firstOrFail()->ref_id;
        $other = User::factory()->create();

        UserServer::actingAs($other)->tool(GetDownload::class, ['ref_id' => $ref])->assertHasErrors();
        UserServer::actingAs($other)->tool(StopDownload::class, ['ref_id' => $ref])->assertHasErrors();
        $this->assertSame(Download::WAITING, Download::firstOrFail()->status);

        foreach ([LookAtLink::class, DownloadLink::class] as $tool) {
            UserServer::actingAs($other)->tool($tool, ['url' => 'http://10.0.0.5/video.mp4'])->assertHasErrors();
        }
        $this->assertSame(1, Download::count());
    }

    public function test_a_key_allows_them_with_the_drive()
    {
        $this->assertSame(['part' => 'drive', 'changes' => false], Scopes::of(LookAtLink::class));
        $this->assertSame(['part' => 'drive', 'changes' => false], Scopes::of(GetDownload::class));
        $this->assertSame(['part' => 'drive', 'changes' => true], Scopes::of(DownloadLink::class));
        $this->assertSame(['part' => 'drive', 'changes' => true], Scopes::of(StopDownload::class));
    }
}
