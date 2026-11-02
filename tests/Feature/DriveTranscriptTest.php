<?php

namespace Tests\Feature;

use App\Models\Drive\DriveFile;
use App\Models\Drive\Transcript;
use App\Models\Knowledge\KnowledgeBase;
use App\Models\Note\Note;
use App\Models\Project;
use App\Models\User;
use App\Support\Drive\Transcribing;
use App\Support\Knowledge\Sources;
use App\Support\Markdown\TiptapMarkdown;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\Client\ConnectionException;
use Illuminate\Http\Client\Request;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Storage;
use Inertia\Testing\AssertableInertia as Assert;
use Tests\TestCase;

/**
 * A Drive recording transcribed (#76): asked for from the Drive, done by
 * speech-to-text (faked here, streaming as the real one does), kept with
 * where each piece starts, kept as a note, found by search and read by
 * knowledge bases.
 */
class DriveTranscriptTest extends TestCase
{
    use RefreshDatabase;

    /** What the service streams for a short recording in two languages. */
    private const HEARD = [
        ['type' => 'progress', 'pct' => 10, 'backend' => 'cuda'],
        ['type' => 'segment', 'text' => 'Hello, this is the weekly call.', 't' => '00:00:00'],
        ['type' => 'progress', 'pct' => 60, 'backend' => 'cuda'],
        ['type' => 'segment', 'text' => 'สวัสดีครับ ส่งของวันศุกร์', 't' => '00:01:05'],
        ['type' => 'result', 'text' => 'Hello, this is the weekly call. สวัสดีครับ ส่งของวันศุกร์', 'language' => 'th', 'duration_ms' => 70500, 'backend' => 'cuda', 'segments' => [
            ['from' => 0, 'to' => 4000, 'text' => 'Hello, this is the weekly call.'],
            ['from' => 65000, 'to' => 70500, 'text' => 'สวัสดีครับ ส่งของวันศุกร์'],
        ]],
    ];

    private function recording(User|Project $owner, string $name = 'weekly-call.m4a', string $kind = 'audio'): DriveFile
    {
        $path = 'drive/test/'.md5($name.microtime()).'.m4a';
        Storage::disk(DriveFile::DISK)->put($path, 'sound');
        $factory = DriveFile::factory();
        $factory = $owner instanceof Project ? $factory->state(['user_id' => null, 'project_id' => $owner->id]) : $factory->for($owner);

        return $factory->create(['name' => $name, 'path' => $path, 'kind' => $kind, 'mime' => $kind === 'audio' ? 'audio/mp4' : 'video/mp4', 'ext' => 'm4a']);
    }

    public function test_what_it_said_over_is_taken_out()
    {
        $user = User::factory()->create();
        $file = $this->recording($user);
        $this->fakeWhisper([['type' => 'result', 'text' => 'Hello there.Hello there.Shipping is on Friday.Shipping is on Friday.', 'language' => 'en', 'duration_ms' => 9000, 'segments' => [
            ['from' => 0, 'to' => 2000, 'text' => 'Hello there.'],
            ['from' => 2000, 'to' => 4000, 'text' => 'Hello there.'],
            ['from' => 4000, 'to' => 9000, 'text' => 'Shipping is on Friday.Shipping is on Friday.'],
        ]]]);

        Transcribing::start($file, $user);
        $this->work();

        $transcript = $file->transcript()->firstOrFail();
        $this->assertSame("[00:00:00] Hello there.\n[00:00:04] Shipping is on Friday.", $transcript->text);
    }

    public function test_a_recording_is_transcribed_with_where_each_piece_starts()
    {
        $this->fakeWhisper(self::HEARD);
        $user = User::factory()->create();
        $file = $this->recording($user);

        $this->actingAs($user)->postJson(route('drive.files.transcript.store', $file))->assertAccepted();
        $this->work();

        $this->actingAs($user)->getJson(route('drive.files.transcript.show', $file))
            ->assertOk()
            ->assertJsonPath('transcript.state', 'done')
            ->assertJsonPath('transcript.progress', 100)
            ->assertJsonPath('transcript.language', 'th')
            ->assertJsonPath('transcript.duration_ms', 70500)
            ->assertJsonPath('transcript.text', "[00:00:00] Hello, this is the weekly call.\n[00:01:05] สวัสดีครับ ส่งของวันศุกร์");
        // The recording itself was sent, and what to listen for
        Http::assertSent(fn (Request $request) => $request->isMultipart()
            && collect($request->data())->contains(fn ($part) => $part['name'] === 'file' && $part['filename'] === 'weekly-call.m4a')
            && collect($request->data())->contains(fn ($part) => $part['name'] === 'language' && $part['contents'] === 'auto'));
        // The Drive's card says so
        $this->actingAs($user)->get(route('drive.index'))
            ->assertInertia(fn (Assert $page) => $page->where('transcribe', true)->where('files.0.transcript', ['state' => 'done', 'progress' => 100, 'checked' => false]));
    }

    public function test_one_that_could_not_be_says_why_and_can_be_tried_again()
    {
        $user = User::factory()->create();
        $file = $this->recording($user);
        $this->fakeWhisper([['type' => 'progress', 'pct' => 5], ['type' => 'error', 'detail' => 'ffmpeg: Invalid data found when processing input']]);

        $this->actingAs($user)->postJson(route('drive.files.transcript.store', $file))->assertAccepted();
        $this->work();

        $transcript = $file->transcript()->sole();
        $this->assertSame(Transcript::FAILED, $transcript->state);
        $this->assertStringContainsString('Invalid data found', (string) $transcript->error);

        // Not running at all
        Http::fake(['whisper:3000/*' => fn () => throw new ConnectionException('cURL error 7')]);
        $this->actingAs($user)->postJson(route('drive.files.transcript.store', $file))->assertAccepted();
        $this->work();
        $this->assertSame([Transcript::FAILED, 'Speech-to-text is not running.'], [$transcript->fresh()->state, $transcript->fresh()->error]);
    }

    public function test_one_under_way_is_left_to_finish()
    {
        $this->fakeWhisper(self::HEARD);
        $user = User::factory()->create();
        $file = $this->recording($user);
        $file->transcript()->create(['state' => Transcript::WORKING, 'progress' => 40]);

        $this->actingAs($user)->postJson(route('drive.files.transcript.store', $file))
            ->assertConflict()
            ->assertJsonPath('transcript.progress', 40);
        Http::assertNothingSent();
    }

    public function test_only_a_recording_on_a_machine_that_can_by_someone_who_may()
    {
        $user = User::factory()->create();
        $file = $this->recording($user);

        // Off: no Transcribe, and asking is refused
        $this->actingAs($user)->get(route('drive.index'))->assertInertia(fn (Assert $page) => $page->where('transcribe', false));
        $this->actingAs($user)->postJson(route('drive.files.transcript.store', $file))->assertUnprocessable();

        $this->fakeWhisper(self::HEARD);
        $picture = DriveFile::factory()->for($user)->create();
        $this->actingAs($user)->postJson(route('drive.files.transcript.store', $picture))->assertUnprocessable();

        // A project's viewer may read it, not ask for it, nor keep it as a note
        $viewer = User::factory()->create();
        $project = Project::factory()->withMember($user, Project::OWNER)->create();
        $project->members()->attach($viewer, ['role' => Project::VIEWER]);
        $theirs = $this->recording($project);
        $this->actingAs($viewer)->postJson(route('drive.files.transcript.store', $theirs))->assertForbidden();
        Transcribing::start($theirs, $user);
        $this->work();
        $this->actingAs($viewer)->getJson(route('drive.files.transcript.show', $theirs))->assertJsonPath('transcript.state', 'done');
        $this->actingAs($viewer)->postJson(route('drive.files.transcript.note', $theirs))->assertForbidden();
        // And no one else may read it
        $this->actingAs(User::factory()->create())->getJson(route('drive.files.transcript.show', $theirs))->assertForbidden();
    }

    public function test_a_transcript_is_kept_as_a_note_beside_the_recording()
    {
        $this->fakeWhisper(self::HEARD);
        $user = User::factory()->create();
        $project = Project::factory()->withMember($user, Project::OWNER)->create();
        $file = $this->recording($project);
        Transcribing::start($file, $user);
        $this->work();

        $this->actingAs($user)->postJson(route('drive.files.transcript.note', $file))
            ->assertCreated()
            ->assertJsonPath('title', 'Transcript: weekly-call.m4a');

        $note = Note::query()->sole();
        $this->assertSame([$project->id, null], [$note->project_id, $note->user_id]);
        $markdown = TiptapMarkdown::toMarkdown($note->content);
        $this->assertStringContainsString('**00:01:05** สวัสดีครับ ส่งของวันศุกร์', $markdown);
        $this->assertStringContainsString($file->url(), $markdown);
    }

    public function test_words_put_right_by_hand_are_kept_as_its_ground_truth()
    {
        $this->fakeWhisper(self::HEARD);
        $user = User::factory()->create();
        $file = $this->recording($user);
        Transcribing::start($file, $user);
        $this->work();

        // Its words changed, spaces tidied, a piece emptied taken out
        $this->actingAs($user)->patchJson(route('drive.files.transcript.update', $file), [
            'text' => "[00:00:00]   Hello,  this is the\nweekly call.\r\n[00:01:05]   \n",
            'checked' => true,
        ])
            ->assertOk()
            ->assertJsonPath('transcript.text', "[00:00:00] Hello, this is the\nweekly call.");

        $transcript = $file->transcript()->sole();
        $this->assertSame($user->id, $transcript->truth_by);
        $this->assertNotNull($transcript->truth_checked_at);
        // What was heard is kept as it was
        $this->assertStringContainsString('ส่งของวันศุกร์', (string) $transcript->text);

        // A note, search and knowledge bases read the truth
        $this->actingAs($user)->get(route('drive.index', ['q' => 'ส่งของ']))
            ->assertInertia(fn (Assert $page) => $page->count('files', 0));

        // Transcribed again, the truth stays, and the new run is one more
        Transcribing::start($file, $user);
        $this->work();
        $this->assertSame("[00:00:00] Hello, this is the\nweekly call.", $file->transcript()->sole()->truth);
        $this->assertSame(2, $file->transcriptRuns()->count());
    }

    public function test_each_run_is_measured_against_the_ground_truth()
    {
        $this->fakeWhisper(self::HEARD);
        $user = User::factory()->create();
        $file = $this->recording($user);
        Transcribing::start($file, $user);
        $this->work();
        $run = $file->transcriptRuns()->sole();
        $this->assertSame('cuda', $run->backend);
        $this->assertNull($run->measure);

        // The truth: one word heard wrong ("weekly" for "monthly"), the Thai right
        $this->actingAs($user)->patchJson(route('drive.files.transcript.update', $file), [
            'text' => "[00:00:00] Hello, this is the monthly call.\n[00:01:05] สวัสดีครับ ส่งของวันศุกร์",
        ])->assertOk();
        $this->work();

        $measure = $run->refresh()->measure;
        $this->assertSame(1, $measure['word_errors']);
        $this->assertSame(8, $measure['words']);
        $this->assertSame(0.125, $measure['wer']);
        $this->assertGreaterThan(0, $measure['char_errors']);
        $this->assertFalse($measure['checked']);

        $this->actingAs($user)->getJson(route('drive.files.transcript.show', $file))
            ->assertJsonPath('runs.0.measure.word_errors', 1);
        $diff = $this->actingAs($user)->getJson(route('drive.files.transcript.run', [$file, $run]))->assertOk()->json('diff');
        $this->assertContains(['-', 'month'], $diff);
        $this->assertContains(['+', 'week'], $diff);

        // Not another file's run
        $other = $this->recording($user, 'other.m4a');
        $this->actingAs($user)->getJson(route('drive.files.transcript.run', [$other, $run]))->assertNotFound();
    }

    public function test_only_an_editor_puts_right_a_finished_transcript()
    {
        $this->fakeWhisper(self::HEARD);
        $user = User::factory()->create();
        $viewer = User::factory()->create();
        $project = Project::factory()->withMember($user, Project::OWNER)->create();
        $project->members()->attach($viewer, ['role' => Project::VIEWER]);
        $file = $this->recording($project);
        $words = ['text' => '[00:00:00] Hello.'];

        // Not while it is still working
        $file->transcript()->create(['state' => Transcript::WORKING, 'progress' => 40]);
        $this->actingAs($user)->patchJson(route('drive.files.transcript.update', $file), $words)->assertUnprocessable();

        Transcribing::start($file, $user);
        $this->work();
        $this->actingAs($viewer)->patchJson(route('drive.files.transcript.update', $file), $words)->assertForbidden();
        $this->actingAs(User::factory()->create())->patchJson(route('drive.files.transcript.update', $file), $words)->assertForbidden();
        $this->actingAs($user)->patchJson(route('drive.files.transcript.update', $file), ['text' => str_repeat('a', 1_000_001)])
            ->assertUnprocessable();
        $this->assertNull($file->transcript()->sole()->truth_at);
    }

    public function test_in_a_project_its_words_wait_for_an_editor_to_check_them()
    {
        $this->fakeWhisper(self::HEARD);
        $user = User::factory()->create(['name' => 'Ploy']);
        $viewer = User::factory()->create();
        $project = Project::factory()->withMember($user, Project::OWNER)->create();
        $project->members()->attach($viewer, ['role' => Project::VIEWER]);
        $file = $this->recording($project);
        Transcribing::start($file, $user);
        $this->work();
        $run = $file->transcriptRuns()->sole();
        $base = new KnowledgeBase(['title' => 'Calls', 'sources' => [['kind' => 'drive', 'ref' => '']]]);
        $base->ownedBy($project, $user)->save();

        // Someone who can only look sees that it is being checked, and by whom -- not its words
        $this->actingAs($viewer)->getJson(route('drive.files.transcript.show', $file))
            ->assertJsonPath('transcript.held', true)
            ->assertJsonPath('transcript.held_by', 'Ploy')
            ->assertJsonPath('transcript.text', null)
            ->assertJsonPath('runs', []);
        $this->actingAs($viewer)->getJson(route('drive.files.transcript.run', [$file, $run]))->assertForbidden();
        $this->actingAs($viewer)->get(route('projects.drive.index', ['project' => $project, 'q' => 'weekly call']))
            ->assertInertia(fn (Assert $page) => $page->count('files', 0));
        // Nor does what the project answers others with
        $this->assertSame([], iterator_to_array(Sources::documents($base), false));
        // Its editors see it all
        $this->actingAs($user)->getJson(route('drive.files.transcript.show', $file))
            ->assertJsonPath('transcript.held', null)
            ->assertJsonPath('runs.0.id', $run->id);

        // Checked to the end, it is everyone's
        $this->actingAs($user)->patchJson(route('drive.files.transcript.update', $file), [
            'text' => "[00:00:00] Hello, this is the weekly call.\n[00:01:05] สวัสดีครับ ส่งของวันศุกร์",
            'checked' => true,
        ])->assertOk();
        $this->actingAs($viewer)->getJson(route('drive.files.transcript.show', $file))
            ->assertJsonPath('transcript.held', null)
            ->assertJsonPath('transcript.text', "[00:00:00] Hello, this is the weekly call.\n[00:01:05] สวัสดีครับ ส่งของวันศุกร์");
        $this->actingAs($viewer)->get(route('projects.drive.index', ['project' => $project, 'q' => 'weekly call']))
            ->assertInertia(fn (Assert $page) => $page->count('files', 1)->where('files.0.transcript.checked', true));
        $this->assertCount(1, iterator_to_array(Sources::documents($base), false));
    }

    public function test_a_note_of_its_words_can_leave_the_times_out()
    {
        $this->fakeWhisper(self::HEARD);
        $user = User::factory()->create();
        $file = $this->recording($user);
        Transcribing::start($file, $user);
        $this->work();

        $this->actingAs($user)->postJson(route('drive.files.transcript.note', $file), ['times' => false])->assertCreated();

        $markdown = TiptapMarkdown::toMarkdown(Note::query()->sole()->content);
        $this->assertStringContainsString('Hello, this is the weekly call. สวัสดีครับ ส่งของวันศุกร์', $markdown);
        $this->assertStringNotContainsString('00:01:05', $markdown);
    }

    public function test_its_words_go_out_as_a_text_file_once_others_may_read_them()
    {
        $this->fakeWhisper(self::HEARD);
        $user = User::factory()->create();
        $viewer = User::factory()->create();
        $project = Project::factory()->withMember($user, Project::OWNER)->create();
        $project->members()->attach($viewer, ['role' => Project::VIEWER]);
        $file = $this->recording($project);
        Transcribing::start($file, $user);
        $this->work();

        // A line a piece after where it starts, named after the recording
        $timed = $this->actingAs($user)->get(route('drive.files.transcript.text', $file))->assertOk();
        $this->assertStringStartsWith('text/plain', (string) $timed->headers->get('Content-Type'));
        $this->assertStringContainsString('weekly-call.txt', (string) $timed->headers->get('Content-Disposition'));
        $this->assertSame("[00:00:00] Hello, this is the weekly call.\n[00:01:05] สวัสดีครับ ส่งของวันศุกร์\n", $timed->getContent());

        // Or the words alone
        $this->assertSame(
            "Hello, this is the weekly call. สวัสดีครับ ส่งของวันศุกร์\n",
            $this->actingAs($user)->get(route('drive.files.transcript.text', [$file, 'times' => 0]))->assertOk()->getContent(),
        );

        // Not to someone who can only look, until it is checked to the end
        $this->actingAs($viewer)->get(route('drive.files.transcript.text', $file))->assertForbidden();
        $this->actingAs($user)->patchJson(route('drive.files.transcript.update', $file), [
            'text' => "[00:00:00] Hello, this is the weekly call.\n[00:01:05] สวัสดีครับ ส่งของวันศุกร์",
            'checked' => true,
        ])->assertOk();
        $this->actingAs($viewer)->get(route('drive.files.transcript.text', $file))->assertOk();
    }

    public function test_search_and_knowledge_bases_find_a_recording_by_what_it_says()
    {
        $this->fakeWhisper(self::HEARD);
        $user = User::factory()->create();
        $file = $this->recording($user);
        $this->recording($user, 'other.m4a');
        Transcribing::start($file, $user);
        $this->work();

        $this->actingAs($user)->get(route('drive.index', ['q' => 'weekly call']))
            ->assertInertia(fn (Assert $page) => $page->count('files', 1)->where('files.0.name', 'weekly-call.m4a'));
        $this->actingAs($user)->get(route('drive.index', ['q' => 'ส่งของ']))
            ->assertInertia(fn (Assert $page) => $page->count('files', 1));

        $base = new KnowledgeBase(['title' => 'Calls', 'sources' => [['kind' => 'drive', 'ref' => '']]]);
        $base->ownedBy($user, $user)->save();
        $read = iterator_to_array(Sources::documents($base), false);
        $this->assertSame(['weekly-call.m4a'], array_column($read, 'title'));
        $this->assertStringContainsString('[00:01:05] สวัสดีครับ', $read[0]['text']);
    }
}
