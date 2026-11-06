<?php

namespace Tests\Feature;

use App\Models\Drive\DriveFile;
use App\Models\User;
use App\Support\Drive\PlayableCopy;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\Client\Request;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Facades\URL;
use Tests\TestCase;

/**
 * A video some browsers can't show -- an iPhone's HEVC -- keeps its own
 * bytes and is given a copy beside them that every browser plays, sent to
 * whoever watches it; downloading it, and every service, get the original.
 */
class DrivePlayableCopyTest extends TestCase
{
    use RefreshDatabase;

    // The start of an MP4, as the media service answers with it
    private const COPY = "\x00\x00\x00\x18ftypisom\x00\x00\x00\x00isomavc1";

    private User $user;

    protected function setUp(): void
    {
        parent::setUp();
        Storage::fake(DriveFile::DISK);
        config(['services.media.url' => 'http://media:3000']);
        $this->user = User::factory()->create();
    }

    /** A video in the Drive, its picture coded in `$codec`. */
    private function video(string $codec, string $name = 'beach.mov'): DriveFile
    {
        $path = 'drive/1/'.uniqid().'.mov';
        Storage::disk(DriveFile::DISK)->put($path, self::movie($codec));

        return DriveFile::factory()->for($this->user)->create([
            'name' => $name, 'kind' => 'video', 'mime' => 'video/quicktime', 'ext' => 'mov', 'path' => $path,
        ]);
    }

    public function test_an_hevc_video_is_given_a_copy_that_is_what_is_watched()
    {
        Http::fake(['media:3000/playable' => Http::response(self::COPY)]);
        $file = $this->video('hvc1');
        $original = Storage::disk(DriveFile::DISK)->get($file->path);

        $this->work();

        $file->refresh();
        $this->assertSame(PlayableCopy::READY, $file->play_state);
        $this->assertSame(self::COPY, Storage::disk(DriveFile::DISK)->get($file->play_path));
        $this->assertSame($original, Storage::disk(DriveFile::DISK)->get($file->path));
        $this->assertSame('ready', $file->card()['play']);
        // The service fetched the original by a signed link of the file's own
        Http::assertSent(fn (Request $request) => $request['id'] === "play-{$file->ref_id}" && str_contains((string) $request['video']['url'], 'signature='));

        $watched = $this->actingAs($this->user)->get(route('drive.files.show', $file));
        $watched->assertOk()->assertHeader('Content-Type', 'video/mp4');
        $this->assertSame(self::COPY, $watched->streamedContent());

        // Downloaded, asked for as it came, or fetched by a signed link: the original
        $this->assertSame($original, $this->get(route('drive.files.show', [$file, 'download' => 1]))->streamedContent());
        $this->assertSame($original, $this->get(route('drive.files.show', [$file, 'original' => 1]))->streamedContent());
        $this->assertSame($original, $this->get(URL::temporarySignedRoute('drive.files.signed', now()->addMinute(), ['file' => $file], absolute: false))->streamedContent());
    }

    public function test_a_video_every_browser_plays_is_left_as_it_is()
    {
        Http::fake();
        $file = $this->video('avc1', 'walk.mp4');
        DriveFile::factory()->for($this->user)->create(['kind' => 'video', 'mime' => 'video/mp4', 'name' => 'gone.mp4']);

        $this->work();

        $this->assertNull($file->fresh()->play_state);
        $this->assertNull($file->fresh()->card()['play']);
        Http::assertNothingSent();
    }

    public function test_an_mkv_or_avi_is_a_video_and_watched_from_its_copy()
    {
        Http::fake(['media:3000/playable' => Http::response(self::COPY)]);
        $path = 'drive/1/'.uniqid().'.mkv';
        Storage::disk(DriveFile::DISK)->put($path, 'matroska bytes');
        $file = DriveFile::factory()->for($this->user)->create([
            'name' => 'talk.mkv', 'kind' => 'video', 'mime' => 'video/x-matroska', 'ext' => 'mkv', 'path' => $path,
        ]);

        $this->work();

        $file->refresh();
        $this->assertTrue($file->isVideo());
        $this->assertSame(PlayableCopy::READY, $file->play_state);
        $watched = $this->actingAs($this->user)->get(route('drive.files.show', $file));
        $watched->assertOk()->assertHeader('Content-Type', 'video/mp4');
        $this->assertSame(self::COPY, $watched->streamedContent());
    }

    public function test_one_whose_copy_cannot_be_made_is_said_so_and_watched_as_it_came()
    {
        Http::fake(['media:3000/playable' => Http::response(['error' => 'no decoder'], 500)]);
        $file = $this->video('hvc1');

        $this->work();

        $file->refresh();
        $this->assertSame(PlayableCopy::FAILED, $file->play_state);
        $this->assertNull($file->play_path);
        $this->assertSame(
            Storage::disk(DriveFile::DISK)->get($file->path),
            $this->actingAs($this->user)->get(route('drive.files.show', $file))->streamedContent(),
        );
    }

    public function test_the_copy_goes_with_the_video_and_the_command_makes_those_missing()
    {
        Http::fake(['media:3000/playable' => Http::response(self::COPY)]);
        $file = $this->video('hvc1');
        // As if put in before copies were made
        $file->forceFill(['play_state' => null])->saveQuietly();

        $this->artisan('drive:playable-copies')->assertSuccessful();

        $copy = $file->fresh()->play_path;
        $this->assertNotNull($copy);
        Storage::disk(DriveFile::DISK)->assertExists($copy);

        // Kept while it waits in the trash, gone when it goes for good
        $file->fresh()->delete();
        Storage::disk(DriveFile::DISK)->assertExists($copy);

        DriveFile::withTrashed()->whereKey($file->id)->first()->forceDelete();
        Storage::disk(DriveFile::DISK)->assertMissing($copy);
    }

    public function test_a_copy_made_of_a_video_deleted_meanwhile_is_not_kept()
    {
        // Deleted while the service makes its copy, once there is one to delete
        $deleting = null;
        Http::fake(['media:3000/playable' => function () use (&$deleting) {
            $deleting?->delete();

            return Http::response(self::COPY);
        }]);
        // (its copy made as it was put in let go of first)
        $file = $this->video('hvc1')->refresh();
        PlayableCopy::forget($file);
        $deleting = $file;

        PlayableCopy::make($file);

        $this->assertSame([], array_filter(Storage::disk(DriveFile::DISK)->allFiles(), fn ($path) => str_ends_with($path, '.play.mp4')));
    }
}
