<?php

namespace Tests\Feature;

use App\Models\Note\Note;
use App\Models\Note\NoteFolder;
use App\Models\Project;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

/**
 * A copy of a note: what it says, beside it in its folder, a note of its
 * own -- not shared, made by whoever copied it -- for someone who may
 * change the note.
 */
class NoteCopyTest extends TestCase
{
    use RefreshDatabase;

    private function doc(string $words): array
    {
        return ['type' => 'doc', 'content' => [
            ['type' => 'heading', 'attrs' => ['level' => 2], 'content' => [['type' => 'text', 'text' => 'Agenda']]],
            ['type' => 'paragraph', 'content' => [['type' => 'text', 'text' => $words]]],
        ]];
    }

    public function test_a_copy_says_what_the_note_does_beside_it_and_opens_and_the_note_is_left_as_it_was()
    {
        $user = User::factory()->create();
        $folder = NoteFolder::factory()->for($user)->create(['name' => 'Meetings']);
        $note = Note::factory()->for($user)->create([
            'title' => 'Weekly', 'content' => $this->doc('Bring the numbers.'), 'is_wide' => true, 'folder_id' => $folder->id,
            'share_token' => 'shared-link-token', 'shared_at' => now(),
        ]);

        $response = $this->actingAs($user)->post(route('notes.copy', $note));

        $copy = Note::query()->where('title', 'Weekly (copy)')->sole();
        $response->assertRedirect(route('notes.show', $copy));
        $this->assertNotSame($note->ref_id, $copy->ref_id);
        $this->assertSame($folder->id, $copy->folder_id);
        $this->assertTrue($copy->is_wide);
        $this->assertSame($user->id, $copy->user_id);
        // What it says, words for words, and found by them
        $this->assertSame(
            array_map(fn (array $block) => $block['content'], $note->fresh()->content['content']),
            array_map(fn (array $block) => $block['content'], $copy->content['content']),
        );
        $this->assertStringContainsString('Bring the numbers.', (string) $copy->plain_text);
        // A note of its own: not shared, its live copy to be made afresh
        $this->assertNull($copy->share_token);
        $this->assertNull($copy->ydoc);
        $this->assertSame('Weekly', $note->fresh()->title);
        $this->assertSame('shared-link-token', $note->fresh()->share_token);

        // Untitled, it says so
        $blank = Note::factory()->for($user)->create(['title' => '']);
        $this->post(route('notes.copy', $blank));
        $this->assertSame(1, Note::query()->where('title', 'Untitled (copy)')->count());
    }

    public function test_a_projects_note_is_copied_into_the_project_by_an_editor_not_a_viewer_or_a_stranger()
    {
        $owner = User::factory()->create();
        $editor = User::factory()->create();
        $viewer = User::factory()->create();
        $project = Project::start($owner, 'Lakeshore');
        $project->members()->attach($editor, ['role' => 'editor']);
        $project->members()->attach($viewer, ['role' => 'viewer']);
        $note = Note::factory()->create(['user_id' => null, 'project_id' => $project->id, 'title' => 'Plan', 'content' => $this->doc('Phase one.')]);

        $this->actingAs($viewer)->post(route('notes.copy', $note))->assertForbidden();
        $this->actingAs(User::factory()->create())->post(route('notes.copy', $note))->assertForbidden();

        $this->actingAs($editor)->post(route('notes.copy', $note))->assertRedirect();
        $copy = Note::query()->where('title', 'Plan (copy)')->sole();
        $this->assertSame($project->id, $copy->project_id);
        $this->assertNull($copy->user_id);
        $this->assertSame($editor->id, $copy->created_by);
    }
}
