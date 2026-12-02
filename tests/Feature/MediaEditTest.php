<?php

namespace Tests\Feature;

use App\Mcp\Servers\UserServer;
use App\Mcp\Tools\Media\EditMedia;
use App\Mcp\Tools\Media\GetMedia;
use App\Models\Drive\DriveFile;
use App\Models\Project;
use App\Models\User;
use App\Support\Apps;
use App\Support\Drive\MediaEdit;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\Client\Request;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Storage;
use Illuminate\Testing\Fluent\AssertableJson;
use Illuminate\Validation\ValidationException;
use Inertia\Testing\AssertableInertia as Assert;
use Tests\TestCase;

/**
 * The media editor: videos and sounds in the Drive cut, joined, framed,
 * worded and scored, the edit kept on what is made so it can be changed
 * again from the originals -- made by the media service (docker/media,
 * faked here), from the page, its own app, and MCP.
 */
class MediaEditTest extends TestCase
{
    use RefreshDatabase;

    private User $owner;

    private Project $project;

    protected function setUp(): void
    {
        parent::setUp();

        Storage::fake(DriveFile::DISK);
        config(['services.media.url' => 'http://media:3000']);
        $this->owner = User::factory()->create();
        $this->project = Project::start($this->owner, 'Shop');
    }

    /** A Drive file of the project's, of `$kind`, `$seconds` long as the media service will say. */
    private function media(string $name, string $mime, float $seconds, bool $video = true): DriveFile
    {
        $upload = UploadedFile::fake()->create($name, 20, $mime);
        $file = DriveFile::store($upload, $this->project, null, $this->owner);
        $this->probes[$file->ref_id] = ['duration' => $seconds, 'width' => $video ? 1280 : 0, 'height' => $video ? 720 : 0, 'fps' => 30, 'video' => $video, 'audio' => true, 'codec' => 'h264', 'size' => 20480];

        return $file;
    }

    /** @var array<string, array<string, mixed>> */
    private array $probes = [];

    /** The media service, answering as each file is, and making what it is asked. */
    private function mediaAnswers(string $made = 'video'): void
    {
        Http::fake(function (Request $request) use ($made) {
            $path = parse_url($request->url(), PHP_URL_PATH);

            return match (true) {
                $path === '/probe' => Http::response($this->probes[explode('-', $request->data()['video']['key'])[0]]),
                $path === '/frames' => Http::response(['frames' => array_map(fn () => 'data:image/jpeg;base64,/9j/4AAQ', $request->data()['times'])]),
                $path === '/wave' => Http::response(['wave' => 'data:image/png;base64,iVBORw0KGgo=']),
                $path === '/poster' => Http::response("\xFF\xD8\xFF poster", 200, ['Content-Type' => 'image/jpeg']),
                $path === '/render' => Http::response('made bytes', 200, ['Content-Type' => $made === 'audio' ? 'audio/mp4' : 'video/mp4', 'X-Kind' => $made, 'X-Duration' => '5', 'X-Width' => '720', 'X-Height' => '1280']),
                default => Http::response(['state' => 'unknown', 'done' => 0]),
            };
        });
    }

    public function test_an_edit_is_checked_against_the_media_it_is_made_of()
    {
        $clip = $this->media('Clip.mp4', 'video/mp4', 20);
        $voice = $this->media('Voice.m4a', 'audio/mp4', 8, video: false);
        $this->mediaAnswers();

        ['edit' => $edit, 'kind' => $kind, 'duration' => $duration] = MediaEdit::checked([
            'pieces' => [
                ['source' => $clip->ref_id, 'from' => 2, 'to' => 99],
                ['source' => $voice->ref_id, 'from' => 0, 'to' => 4, 'speed' => 2],
            ],
            'frame' => ['aspect' => '9:16'],
            'texts' => [['text' => ' Hello ', 'from' => 0, 'to' => 60], ['text' => 'Past the end', 'from' => 30, 'to' => 40]],
        ], $this->owner);

        // A piece past its end is cut to it; the words to the edit's length; those wholly past it go
        $this->assertSame(['source' => $clip->ref_id, 'from' => 2.0, 'to' => 20.0, 'speed' => 1.0, 'mute' => false], $edit['pieces'][0]);
        $this->assertSame(20.0, $duration);
        $this->assertSame([['text' => 'Hello', 'from' => 0.0, 'to' => 20.0, 'place' => 'bottom', 'style' => 'caption']], $edit['texts']);
        $this->assertSame('video', $kind);
        $this->assertSame('2 pieces, 0:20 · 9:16 · 1 caption', MediaEdit::say($edit));

        // Sounds alone make a sound, with no words on it
        $sound = MediaEdit::checked(['pieces' => [['source' => $voice->ref_id, 'from' => 1, 'to' => 6]], 'texts' => [['text' => 'x', 'from' => 0, 'to' => 1]]], $this->owner);
        $this->assertSame('audio', $sound['kind']);
        $this->assertSame([], $sound['edit']['texts']);

        // Not there, or not media
        $picture = DriveFile::store(UploadedFile::fake()->image('a.png'), $this->project, null, $this->owner);
        $this->expectExceptionObject(ValidationException::withMessages(['edit.pieces.0.source' => '"a.png" is not a video or a sound.']));
        MediaEdit::checked(['pieces' => [['source' => $picture->ref_id, 'from' => 0, 'to' => 1]]], $this->owner);
    }

    public function test_title_cards_and_films_fitted_whole_on_a_background()
    {
        $wide = $this->media('Desk.mp4', 'video/mp4', 20);
        $this->mediaAnswers();

        ['edit' => $edit, 'kind' => $kind, 'duration' => $duration] = MediaEdit::checked([
            'pieces' => [
                ['card' => ['text' => ' Shop demo '], 'from' => 0, 'to' => 2],
                ['source' => $wide->ref_id, 'from' => 0, 'to' => 5],
                // Longer than a card may be: kept to LONGEST_CARD
                ['card' => ['text' => '2. On a phone'], 'from' => 0, 'to' => 60],
            ],
            'frame' => ['aspect' => '16:9', 'fit' => 'contain', 'background' => '#1E293B'],
        ], $this->owner);

        $this->assertSame(['card' => ['text' => 'Shop demo'], 'from' => 0.0, 'to' => 2.0, 'speed' => 1.0, 'mute' => true], $edit['pieces'][0]);
        $this->assertSame(10.0, $edit['pieces'][2]['to']);
        $this->assertSame(['aspect' => '16:9', 'x' => 0.5, 'y' => 0.5, 'size' => 0, 'fit' => 'contain', 'background' => '#1e293b'], $edit['frame']);
        $this->assertSame(17.0, $duration);
        $this->assertSame('video', $kind);
        $this->assertSame('3 pieces, 0:17 · 16:9 · 2 cards · fitted whole', MediaEdit::say($edit));

        // Cards alone are a video too; one with no words, or a colour that isn't #rrggbb, is refused
        $this->assertSame('video', MediaEdit::checked(['pieces' => [['card' => ['text' => 'Hi'], 'from' => 0, 'to' => 1]]], $this->owner)['kind']);
        $this->assertFalse(validator(['edit' => ['pieces' => [['card' => ['text' => ''], 'from' => 0, 'to' => 1]]]], MediaEdit::rules())->passes());
        $this->assertFalse(validator(['edit' => ['pieces' => [['source' => $wide->ref_id, 'from' => 0, 'to' => 1]], 'frame' => ['background' => 'red']]], MediaEdit::rules())->passes());

        // An edit without them is kept as before: no fit, no background
        $plain = MediaEdit::checked(['pieces' => [['source' => $wide->ref_id, 'from' => 0, 'to' => 5]]], $this->owner)['edit'];
        $this->assertSame(['aspect' => 'original', 'x' => 0.5, 'y' => 0.5, 'size' => 0], $plain['frame']);
    }

    public function test_a_render_with_cards_sends_only_the_films_it_has()
    {
        $wide = $this->media('Desk.mp4', 'video/mp4', 20);
        $this->mediaAnswers();

        $this->actingAs($this->owner)->postJson(route('projects.drive.media-edits.store', $this->project), [
            'file' => $wide->ref_id,
            'as' => 'copy',
            'edit' => [
                'pieces' => [['card' => ['text' => 'Shop demo'], 'from' => 0, 'to' => 2], ['source' => $wide->ref_id, 'from' => 0, 'to' => 5]],
                'frame' => ['fit' => 'contain', 'background' => '#000000'],
            ],
        ])->assertAccepted();

        // In the order given, the card first
        Http::assertSent(fn (Request $request) => str_ends_with($request->url(), '/render')
            && array_keys($request->data()['videos']) === [$wide->ref_id]
            && $request->data()['edit']['pieces'][0]['card'] === ['text' => 'Shop demo']
            && $request->data()['edit']['frame']['fit'] === 'contain');
    }

    public function test_a_piece_beyond_its_media_or_not_theirs_is_turned_away()
    {
        $clip = $this->media('Clip.mp4', 'video/mp4', 5);
        $this->mediaAnswers();

        $this->actingAs($this->owner)->postJson(route('projects.drive.media-edits.store', $this->project), [
            'file' => $clip->ref_id, 'as' => 'copy',
            'edit' => ['pieces' => [['source' => $clip->ref_id, 'from' => 7, 'to' => 9]]],
        ])->assertJsonValidationErrors(['edit.pieces.0' => 'is only 0:05 long']);

        $stranger = User::factory()->create();
        $this->actingAs($stranger)->postJson(route('drive.media-edits.store'), [
            'file' => $clip->ref_id, 'as' => 'copy',
            'edit' => ['pieces' => [['source' => $clip->ref_id, 'from' => 0, 'to' => 2]]],
        ])->assertForbidden();
    }

    public function test_an_edit_is_kept_as_a_copy_beside_the_video_and_opens_again_from_the_originals()
    {
        $clip = $this->media('Clip.mp4', 'video/mp4', 20);
        $more = $this->media('More.mp4', 'video/mp4', 10);
        $music = $this->media('Song.mp3', 'audio/mpeg', 60, video: false);
        $this->mediaAnswers();

        $render = $this->actingAs($this->owner)->postJson(route('projects.drive.media-edits.store', $this->project), [
            'file' => $clip->ref_id,
            'as' => 'copy',
            'edit' => [
                'pieces' => [['source' => $clip->ref_id, 'from' => 1, 'to' => 9], ['source' => $more->ref_id, 'from' => 0, 'to' => 4, 'mute' => true]],
                'frame' => ['aspect' => '9:16', 'x' => 0.3, 'size' => 720],
                'texts' => [['text' => 'Our new menu', 'from' => 0, 'to' => 3, 'place' => 'middle', 'style' => 'title']],
                'sound' => ['own' => 0.8, 'music' => $music->ref_id, 'music_volume' => 0.3],
                'fade' => ['in' => 0.5, 'out' => 1],
            ],
        ])->assertAccepted()->json('render');

        // Made by the media service, from links into the Drive it fetches each by
        Http::assertSent(fn (Request $request) => str_ends_with($request->url(), '/render')
            && $request->data()['edit']['frame'] === ['aspect' => '9:16', 'x' => 0.3, 'y' => 0.5, 'size' => 720]
            && collect($request->data()['videos'])->keys()->sort()->values()->all() === collect([$clip->ref_id, $more->ref_id])->sort()->values()->all()
            && str_contains($request->data()['music']['url'], "/drive/files/{$music->ref_id}/signed"));

        $made = DriveFile::query()->where('name', 'Clip (edited).mp4')->sole();
        $this->assertSame($clip->id, $made->source_id);
        $this->assertSame('video/mp4', $made->mime);
        $this->assertSame('made bytes', Storage::disk(DriveFile::DISK)->get($made->path));
        $this->assertSame($more->ref_id, $made->edit['pieces'][1]['source']);

        // Followed by whoever started it, and only them
        $this->getJson(route('drive.media-edits.show', $render))
            ->assertJsonPath('state', 'done')
            ->assertJsonPath('file.ref_id', $made->ref_id)
            ->assertJsonPath('say', '2 pieces, 0:12 · 9:16 · 720p · 1 caption · music');
        $this->actingAs(User::factory()->create())->getJson(route('drive.media-edits.show', $render))->assertNotFound();

        // Opened again: its edit, and each of the media in it
        $this->actingAs($this->owner)->getJson(route('drive.files.media', $made))
            ->assertOk()
            ->assertJsonPath('edit.texts.0.text', 'Our new menu')
            ->assertJsonPath("media.{$more->ref_id}.info.duration", 10)
            ->assertJsonPath("media.{$music->ref_id}.info.video", false);
    }

    public function test_an_edit_put_in_place_keeps_the_original_and_points_at_it()
    {
        $clip = $this->media('Clip.mp4', 'video/mp4', 20);
        $this->mediaAnswers();
        $bytes = Storage::disk(DriveFile::DISK)->get($clip->path);

        $this->actingAs($this->owner)->postJson(route('projects.drive.media-edits.store', $this->project), [
            'file' => $clip->ref_id, 'as' => 'replace',
            'edit' => ['pieces' => [['source' => $clip->ref_id, 'from' => 2, 'to' => 8]]],
        ])->assertAccepted();

        $clip->refresh();
        $original = DriveFile::query()->whereKey($clip->source_id)->sole();
        $this->assertSame('Clip (original).mp4', $original->name);
        $this->assertSame($bytes, Storage::disk(DriveFile::DISK)->get($original->path));
        $this->assertSame('made bytes', Storage::disk(DriveFile::DISK)->get($clip->path));
        // Its pieces are of the original now, so it is edited again from all of it
        $this->assertSame($original->ref_id, $clip->edit['pieces'][0]['source']);
    }

    public function test_sounds_alone_make_a_sound()
    {
        $voice = $this->media('Voice.m4a', 'audio/mp4', 30, video: false);
        $this->mediaAnswers('audio');

        $this->actingAs($this->owner)->postJson(route('projects.drive.media-edits.store', $this->project), [
            'file' => $voice->ref_id, 'as' => 'copy',
            'edit' => ['pieces' => [['source' => $voice->ref_id, 'from' => 0, 'to' => 5], ['source' => $voice->ref_id, 'from' => 20, 'to' => 30]], 'fade' => ['out' => 2]],
        ])->assertAccepted();

        $made = DriveFile::query()->where('name', 'Voice (edited).m4a')->sole();
        $this->assertSame('audio', $made->kind);

        // In place, a sound stays a sound: a video made of it is a copy
        $clip = $this->media('Clip.mp4', 'video/mp4', 20);
        $this->actingAs($this->owner)->postJson(route('projects.drive.media-edits.store', $this->project), [
            'file' => $voice->ref_id, 'as' => 'replace',
            'edit' => ['pieces' => [['source' => $clip->ref_id, 'from' => 0, 'to' => 5]]],
        ])->assertJsonValidationErrors(['as' => 'keep it as a copy']);
    }

    public function test_media_is_seen_and_edited_over_mcp()
    {
        $clip = $this->media('Clip.mp4', 'video/mp4', 20);
        $voice = $this->media('Voice.m4a', 'audio/mp4', 8, video: false);
        $this->mediaAnswers();

        UserServer::actingAs($this->owner)->tool(GetMedia::class, ['project' => 'Shop', 'ref_id' => $clip->ref_id, 'pictures' => 2])
            ->assertOk()
            ->assertStructuredContent(fn (AssertableJson $json) => $json
                ->where('duration', 20)
                ->where('width', 1280)
                ->where('pictures_at', [5, 15])
                ->where('edit', null)
                ->etc());
        UserServer::actingAs($this->owner)->tool(GetMedia::class, ['project' => 'Shop', 'ref_id' => $voice->ref_id])
            ->assertOk()
            ->assertStructuredContent(fn (AssertableJson $json) => $json->where('sound', true)->missing('width')->etc());

        UserServer::actingAs($this->owner)->tool(EditMedia::class, [
            'project' => 'Shop', 'ref_id' => $clip->ref_id, 'name' => 'Short',
            'pieces' => [['from' => 3, 'to' => 6]],
            'texts' => [['text' => 'สวัสดี', 'from' => 0, 'to' => 2]],
            'wait' => 5,
        ])->assertOk()->assertStructuredContent(fn (AssertableJson $json) => $json
            ->where('state', 'done')
            ->where('edit', '1 piece, 0:03 · 1 caption')
            ->where('file.name', 'Short.mp4')
            ->etc());

        $this->assertSame($clip->ref_id, DriveFile::query()->where('name', 'Short.mp4')->sole()->edit['pieces'][0]['source']);
    }

    public function test_an_edit_with_no_expert_settings_goes_to_the_service_as_ever()
    {
        $clip = $this->media('Clip.mp4', 'video/mp4', 20);
        $this->mediaAnswers();

        // Empty and do-nothing settings count as none, so an old page, or one
        // that opened a fold and changed nothing, sends what it always did
        foreach ([
            [],
            ['export' => [], 'sound' => ['loudness' => null, 'duck' => 0, 'low_cut' => 0, 'noise' => 0]],
        ] as $more) {
            ['edit' => $edit] = MediaEdit::checked([
                'pieces' => [['source' => $clip->ref_id, 'from' => 0, 'to' => 5, 'gain' => 0, 'grade' => ['exposure' => 0, 'gamma' => [1, 1, 1]]]],
                ...$more,
            ], $this->owner);

            $this->assertSame([
                'pieces' => [['source' => $clip->ref_id, 'from' => 0.0, 'to' => 5.0, 'speed' => 1.0, 'mute' => false]],
                'frame' => ['aspect' => 'original', 'x' => 0.5, 'y' => 0.5, 'size' => 0],
                'texts' => [],
                'sound' => ['own' => 1.0, 'music' => null, 'music_volume' => 0.5],
                'fade' => ['in' => 0.0, 'out' => 0.0],
            ], $edit);
            $this->assertSame('1 piece, 0:05', MediaEdit::say($edit));
        }
    }

    public function test_expert_settings_are_kept_and_sent_to_the_service()
    {
        $clip = $this->media('Clip.mp4', 'video/mp4', 20);
        $music = $this->media('Song.mp3', 'audio/mpeg', 60, video: false);
        $this->mediaAnswers();

        $this->actingAs($this->owner)->postJson(route('projects.drive.media-edits.store', $this->project), [
            'file' => $clip->ref_id,
            'as' => 'copy',
            'edit' => [
                'pieces' => [
                    ['source' => $clip->ref_id, 'from' => 0, 'to' => 5, 'gain' => -3.5, 'grade' => ['exposure' => 0.5, 'saturation' => 1, 'lift' => [0.1, 0, 0]], 'transition' => ['kind' => 'wipeleft', 'duration' => 1]],
                    ['source' => $clip->ref_id, 'from' => 5, 'to' => 10, 'transition' => ['kind' => 'fade', 'duration' => 1]],
                ],
                'texts' => [['text' => 'Past the shorter end', 'from' => 8, 'to' => 20]],
                'sound' => ['music' => $music->ref_id, 'loudness' => -16, 'duck' => 12, 'low_cut' => 80, 'noise' => 10],
                'export' => ['codec' => 'hevc', 'crf' => 28, 'preset' => 'slow', 'fps' => 25, 'audio_bitrate' => 192, 'bt709' => true],
            ],
        ])->assertAccepted();

        $kept = DriveFile::query()->where('name', 'Clip (edited).mp4')->sole()->edit;

        $this->assertEquals(['exposure' => 0.5, 'lift' => [0.1, 0, 0]], $kept['pieces'][0]['grade']);
        $this->assertSame(-3.5, $kept['pieces'][0]['gain']);
        $this->assertEquals(['kind' => 'wipeleft', 'duration' => 1], $kept['pieces'][0]['transition']);
        // The last piece has nothing to go into; the words end where the shorter edit does
        $this->assertArrayNotHasKey('transition', $kept['pieces'][1]);
        $this->assertEquals(9, $kept['texts'][0]['to']);
        $this->assertEquals(['own' => 1, 'music' => $music->ref_id, 'music_volume' => 0.5, 'loudness' => -16, 'duck' => 12, 'low_cut' => 80, 'noise' => 10], $kept['sound']);
        $this->assertSame(['codec' => 'hevc', 'crf' => 28, 'preset' => 'slow', 'fps' => 25, 'audio_bitrate' => 192, 'bt709' => true], $kept['export']);

        Http::assertSent(fn (Request $request) => str_ends_with($request->url(), '/render')
            && $request->data()['edit']['export']['codec'] === 'hevc'
            && $request->data()['edit']['pieces'][0]['grade']['exposure'] === 0.5);
        $this->assertSame('2 pieces, 0:09 · 1 caption · music · colour · 1 transition · -16 LUFS · H.265', MediaEdit::say($kept));
    }

    public function test_an_edit_counts_what_its_transitions_overlap()
    {
        $this->assertSame(8.0, MediaEdit::duration([
            ['from' => 0.0, 'to' => 4.0, 'transition' => ['duration' => 1.0]],
            ['from' => 0.0, 'to' => 2.0, 'speed' => 2.0],
            ['from' => 0.0, 'to' => 4.0, 'transition' => ['duration' => 1.0]],
        ]));
        $this->assertSame(10.0, MediaEdit::duration([['from' => 0.0, 'to' => 10.0]]));
    }

    public function test_settings_that_cannot_be_are_refused_saying_why()
    {
        $clip = $this->media('Clip.mp4', 'video/mp4', 20);
        $this->mediaAnswers();
        $store = route('projects.drive.media-edits.store', $this->project);
        $post = fn (array $edit) => $this->actingAs($this->owner)->postJson($store, ['file' => $clip->ref_id, 'as' => 'copy', 'edit' => $edit]);
        $one = fn (float $to, array $more = []) => ['source' => $clip->ref_id, 'from' => 0, 'to' => $to, ...$more];

        // Longer than either piece it joins
        $post(['pieces' => [$one(2, ['transition' => ['kind' => 'fade', 'duration' => 3]]), $one(8)]])
            ->assertJsonValidationErrors(['edit.pieces.0.transition' => 'piece 1 is only 2 s long']);
        $post(['pieces' => [$one(8, ['transition' => ['kind' => 'fade', 'duration' => 3]]), $one(2)]])
            ->assertJsonValidationErrors(['edit.pieces.0.transition' => 'piece 2 is only 2 s long']);
        // At its speed
        $post(['pieces' => [$one(8, ['transition' => ['kind' => 'fade', 'duration' => 3]]), $one(4, ['speed' => 2])]])
            ->assertJsonValidationErrors(['edit.pieces.0.transition' => 'piece 2 is only 2 s long']);
        // Two in one piece that do not fit it
        $post(['pieces' => [$one(8, ['transition' => ['kind' => 'fade', 'duration' => 2]]), $one(3, ['transition' => ['kind' => 'fade', 'duration' => 2]]), $one(8)]])
            ->assertJsonValidationErrors(['edit.pieces.1.transition' => 'take 4 s together']);
        $post(['pieces' => [$one(8, ['transition' => ['kind' => 'spin', 'duration' => 1]]), $one(8)]])
            ->assertJsonValidationErrors(['edit.pieces.0.transition.kind']);

        // A CRF by its codec's range, and not with a bitrate
        $post(['pieces' => [$one(5)], 'export' => ['crf' => 44]])
            ->assertJsonValidationErrors(['edit.export.crf' => 'H264 takes a CRF from 10 to 40']);
        $post(['pieces' => [$one(5)], 'export' => ['crf' => 20, 'bitrate' => 2000]])
            ->assertJsonValidationErrors(['edit.export.crf' => 'not both']);
        $post(['pieces' => [$one(5)], 'export' => ['codec' => 'hevc', 'crf' => 44, 'fps' => 29]])
            ->assertJsonValidationErrors(['edit.export.fps']);
        $post(['pieces' => [$one(5)], 'export' => ['audio_bitrate' => 64]])
            ->assertJsonValidationErrors(['edit.export.audio_bitrate']);

        // A grade's numbers, and only three of them for a colour
        $post(['pieces' => [$one(5, ['grade' => ['gamma' => [1, 1]]])]])
            ->assertJsonValidationErrors(['edit.pieces.0.grade.gamma']);
        $post(['pieces' => [$one(5, ['grade' => ['exposure' => 9]])]])
            ->assertJsonValidationErrors(['edit.pieces.0.grade.exposure']);
        $post(['pieces' => [$one(5)], 'sound' => ['loudness' => -20]])
            ->assertJsonValidationErrors(['edit.sound.loudness']);
    }

    public function test_how_a_loudness_target_came_out_is_said()
    {
        $clip = $this->media('Clip.mp4', 'video/mp4', 20);
        $said = ['target' => -16, 'before' => -30.9, 'after' => -16.0, 'peak' => -2.9, 'mode' => 'dynamic'];
        Http::fake(function (Request $request) use ($said) {
            return match (parse_url($request->url(), PHP_URL_PATH)) {
                '/probe' => Http::response($this->probes[explode('-', $request->data()['video']['key'])[0]]),
                '/render' => Http::response('made bytes', 200, ['X-Kind' => 'video', 'X-Duration' => '5', 'X-Width' => '720', 'X-Height' => '1280', 'X-Loudness' => json_encode($said)]),
                default => Http::response(['state' => 'unknown', 'done' => 0]),
            };
        });

        $render = $this->actingAs($this->owner)->postJson(route('projects.drive.media-edits.store', $this->project), [
            'file' => $clip->ref_id, 'as' => 'copy',
            'edit' => ['pieces' => [['source' => $clip->ref_id, 'from' => 0, 'to' => 5]], 'sound' => ['loudness' => -16]],
        ])->assertAccepted()->json('render');

        $this->getJson(route('drive.media-edits.show', $render))
            ->assertJsonPath('state', 'done')
            ->assertJsonPath('loudness.mode', 'dynamic')
            ->assertJsonPath('loudness.after', -16);
    }

    public function test_expert_settings_go_through_mcp()
    {
        $clip = $this->media('Clip.mp4', 'video/mp4', 20);
        $this->mediaAnswers();

        UserServer::actingAs($this->owner)->tool(EditMedia::class, [
            'project' => 'Shop', 'ref_id' => $clip->ref_id, 'name' => 'Graded',
            'pieces' => [
                ['from' => 0, 'to' => 5, 'gain' => 3, 'grade' => ['contrast' => 1.2, 'gain' => [1.1, 1, 0.9]], 'transition' => ['kind' => 'dissolve', 'duration' => 0.5]],
                ['from' => 5, 'to' => 10],
            ],
            'sound' => ['loudness' => -14, 'low_cut' => 100],
            'export' => ['crf' => 20, 'fps' => 30],
            'wait' => 5,
        ])->assertOk()->assertStructuredContent(fn (AssertableJson $json) => $json
            ->where('state', 'done')
            ->where('edit', '2 pieces, 0:10 · colour · 1 transition · -14 LUFS')
            ->etc());

        $kept = DriveFile::query()->where('name', 'Graded.mp4')->sole()->edit;
        $this->assertSame(['crf' => 20, 'fps' => 30], $kept['export']);
        $this->assertEquals(['contrast' => 1.2, 'gain' => [1.1, 1, 0.9]], $kept['pieces'][0]['grade']);
    }

    public function test_the_media_editor_app_lists_a_spaces_videos_sounds_and_photos()
    {
        $this->media('Clip.mp4', 'video/mp4', 20);
        $this->media('Voice.m4a', 'audio/mp4', 8, video: false);
        DriveFile::store(UploadedFile::fake()->image('Dish.png'), $this->project, null, $this->owner);
        DriveFile::store(UploadedFile::fake()->create('Menu.pdf', 10, 'application/pdf'), $this->project, null, $this->owner);

        $this->actingAs($this->owner)->get(route('projects.media.index', $this->project))
            ->assertOk()->assertInertia(fn (Assert $page) => $page
            ->component('media/Index')
            ->has('files', 3)
            ->where('counts', ['audio' => 1, 'image' => 1, 'video' => 1]));

        $this->get(route('projects.media.index', ['project' => $this->project, 'kind' => 'audio']))
            ->assertInertia(fn (Assert $page) => $page->has('files', 1)->where('files.0.name', 'Voice.m4a'));

        // A video's small picture: a plain frame at once while a worker makes
        // it (here at once) -- the page's request never waits on the service --
        // by one ask that reads only its start -- from the Drive on the
        // service's disk, a signed link only for where it isn't -- then kept
        $clip = DriveFile::query()->where('name', 'Clip.mp4')->sole();
        $this->mediaAnswers();
        $this->get(route('drive.files.poster', $clip))->assertOk()->assertHeader('Content-Type', 'image/svg+xml');
        $this->get(route('drive.files.poster', $clip))->assertOk()->assertHeader('Content-Type', 'image/jpeg');
        $this->get(route('drive.files.poster', $clip))->assertOk();
        Http::assertSentCount(1);
        Http::assertSent(fn (Request $request) => str_ends_with($request->url(), '/poster')
            && $request['video']['path'] === $clip->path
            && str_contains((string) $request['video']['url'], 'signature='));

        // In the sidebar: one's own space and General have it on
        $this->assertFalse(Apps::REGISTRY['media']);
        $this->assertContains('media', Apps::personalTemplate()['on']);
    }

    public function test_each_opens_in_its_editor_on_a_page_of_its_own_with_the_way_back()
    {
        $clip = $this->media('Clip.mp4', 'video/mp4', 20);
        $dish = DriveFile::store(UploadedFile::fake()->image('Dish.png'), $this->project, null, $this->owner);
        $menu = DriveFile::store(UploadedFile::fake()->create('Menu.pdf', 10, 'application/pdf'), $this->project, null, $this->owner);

        // Back to its space's Media app, unless it was opened elsewhere in this app
        $this->actingAs($this->owner)->get(route('media.edit', $dish))
            ->assertOk()->assertInertia(fn (Assert $page) => $page
            ->component('media/Edit')
            ->where('file.ref_id', $dish->ref_id)
            ->where('file.kind', 'image')
            ->where('back', route('projects.media.index', $this->project)));
        $this->get(route('media.edit', ['file' => $clip, 'back' => '/p/'.$this->project->ref_id.'/drive?folder=x']))
            ->assertInertia(fn (Assert $page) => $page->where('back', '/p/'.$this->project->ref_id.'/drive?folder=x'));

        // Never to another site, however it is written
        foreach (['https://evil.example', '//evil.example', '/\\evil.example'] as $elsewhere) {
            $this->get(route('media.edit', ['file' => $clip, 'back' => $elsewhere]))
                ->assertInertia(fn (Assert $page) => $page->where('back', route('projects.media.index', $this->project)));
        }

        // Only what an editor here edits, and only for those who may see it
        $this->get(route('media.edit', $menu))->assertNotFound();
        $this->actingAs(User::factory()->create())->get(route('media.edit', $dish))->assertForbidden();
    }
}
