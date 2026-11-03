<?php

namespace Tests\Feature;

use App\Models\Drive\DriveFile;
use App\Models\Note\Note;
use App\Models\Project;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Storage;
use Inertia\Testing\AssertableInertia as Assert;
use Tests\TestCase;

/**
 * A note shared with anyone who has its link: read without signing in, the
 * Drive files it shows served through the link -- and nothing else of its
 * owner's -- until sharing is switched off.
 */
class NoteShareTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();

        $this->withoutVite();
        Storage::fake(DriveFile::DISK);
    }

    private function picture(User $user, string $name = 'chart.png'): DriveFile
    {
        return DriveFile::store(UploadedFile::fake()->image($name), $user, null, $user);
    }

    private function note(User $user, DriveFile $picture): Note
    {
        return Note::factory()->for($user)->create([
            'title' => 'CFA practice',
            'content' => ['type' => 'doc', 'content' => [
                ['type' => 'paragraph', 'content' => [['type' => 'text', 'text' => 'Look:']]],
                ['type' => 'image', 'attrs' => ['src' => "/drive/files/{$picture->ref_id}"]],
                ['type' => 'codeBlock', 'attrs' => ['language' => 'quiz'], 'content' => [['type' => 'text', 'text' => "? 1 + 1\n+ 2\n- 3"]]],
            ]],
        ]);
    }

    public function test_whoever_may_change_it_shares_it_and_its_link_reads_it_without_signing_in()
    {
        $owner = User::factory()->create();
        $picture = $this->picture($owner);
        $note = $this->note($owner, $picture);

        $url = $this->actingAs($owner)->postJson(route('notes.share.store', $note))->assertOk()->json('url');
        $token = $note->fresh()->share_token;
        $this->assertStringEndsWith(route('notes.public', $token, false), $url);
        // Asked again: the same link
        $this->actingAs($owner)->postJson(route('notes.share.store', $note))->assertJsonPath('url', $url);
        $this->actingAs($owner)->get(route('notes.show', $note))->assertInertia(fn (Assert $page) => $page->where('note.share_url', $url));

        auth()->logout();
        $this->get($url)
            ->assertOk()
            ->assertHeader('X-Robots-Tag', 'noindex, nofollow')
            ->assertInertia(fn (Assert $page) => $page
                ->component('notes/Public')
                ->where('note.title', 'CFA practice')
                ->where('token', $token)
                // Its picture through the link, its quiz as it is
                ->where('note.content.content.1.attrs.src', "/shared/notes/{$token}/files/{$picture->ref_id}")
                ->where('note.content.content.2.content.0.text', "? 1 + 1\n+ 2\n- 3")
                ->missing('note.ref_id'));
        $this->get("/shared/notes/{$token}/files/{$picture->ref_id}")->assertOk();
    }

    public function test_only_the_files_it_shows_and_its_owners_are_served_through_it()
    {
        $owner = User::factory()->create();
        $note = $this->note($owner, $this->picture($owner));
        $this->actingAs($owner)->postJson(route('notes.share.store', $note));
        $token = $note->fresh()->share_token;
        auth()->logout();

        // Another of the owner's files, not in the note
        $other = $this->picture($owner, 'secret.png');
        $this->get("/shared/notes/{$token}/files/{$other->ref_id}")->assertNotFound();

        // Someone else's file, its ref written into the note
        $theirs = $this->picture(User::factory()->create(), 'theirs.png');
        $note->forceFill(['content' => ['type' => 'doc', 'content' => [['type' => 'image', 'attrs' => ['src' => "/drive/files/{$theirs->ref_id}"]]]]])->save();
        $this->get("/shared/notes/{$token}/files/{$theirs->ref_id}")->assertNotFound();
    }

    public function test_switched_off_its_link_stops_working_and_on_again_it_is_a_new_one()
    {
        $owner = User::factory()->create();
        $note = $this->note($owner, $this->picture($owner));
        $first = $this->actingAs($owner)->postJson(route('notes.share.store', $note))->json('url');

        $this->actingAs($owner)->deleteJson(route('notes.share.destroy', $note))->assertOk()->assertJsonPath('url', null);
        $this->assertNull($note->fresh()->share_token);
        $second = $this->actingAs($owner)->postJson(route('notes.share.store', $note))->json('url');

        auth()->logout();
        $this->get($first)->assertNotFound();
        $this->get($second)->assertOk();
        $this->get('/shared/notes/short')->assertNotFound();
    }

    public function test_only_who_may_change_it_shares_it()
    {
        $owner = User::factory()->create();
        $viewer = User::factory()->create();
        $project = Project::start($owner, 'Course');
        $project->members()->attach($viewer, ['role' => Project::VIEWER]);
        $note = (new Note)->ownedBy($project, $owner);
        $note->title = 'Lesson 1';
        $note->save();

        $this->actingAs($viewer)->postJson(route('notes.share.store', $note))->assertForbidden();
        $this->actingAs(User::factory()->create())->postJson(route('notes.share.store', $note))->assertForbidden();
        $this->actingAs($owner)->postJson(route('notes.share.store', $note))->assertOk();
        $this->actingAs($viewer)->deleteJson(route('notes.share.destroy', $note))->assertForbidden();
    }
}
