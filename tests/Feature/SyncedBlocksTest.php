<?php

namespace Tests\Feature;

use App\Mcp\Servers\UserServer;
use App\Mcp\Tools\Notes\CreateNote;
use App\Mcp\Tools\Notes\EditNote;
use App\Mcp\Tools\Notes\GetNote;
use App\Mcp\Tools\Notes\ListNotes;
use App\Mcp\Tools\Notes\UpdateNote;
use App\Models\Drive\DriveFile;
use App\Models\Note\Note;
use App\Models\Project;
use App\Models\User;
use App\Support\Markdown\TiptapMarkdown;
use App\Support\Note\PageLinks;
use App\Support\Note\SyncedBlocks;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Inertia\Testing\AssertableInertia;
use Tests\TestCase;

/**
 * Words shown in several notes at once: kept as a note no list shows, held by
 * reference, and read in their place by everything that reads a note.
 */
class SyncedBlocksTest extends TestCase
{
    use RefreshDatabase;

    private User $user;

    protected function setUp(): void
    {
        parent::setUp();

        // Whatever the app being served was built with
        config(['app.serve_built' => false]);
        $this->user = User::factory()->create();
    }

    private function synced(string $markdown, ?User $user = null): Note
    {
        return SyncedBlocks::make($user ?? $this->user, ($user ?? $this->user)->id, TiptapMarkdown::toDoc($markdown)['content']);
    }

    private function noteWith(Note $synced, string $title = 'Plan', ?User $user = null): Note
    {
        return Note::factory()->for($user ?? $this->user)->create(['title' => $title, 'content' => ['type' => 'doc', 'content' => [
            ['type' => 'paragraph', 'content' => [['type' => 'text', 'text' => "{$title} says"]]],
            ['type' => 'synced', 'attrs' => ['ref' => $synced->ref_id]],
        ]]]);
    }

    public function test_some_of_a_notes_blocks_become_one_that_other_notes_can_show()
    {
        $note = Note::factory()->for($this->user)->create();

        $ref = $this->actingAs($this->user)->postJson(route('notes.synced-blocks.store', $note), [
            'content' => TiptapMarkdown::toDoc("## Contact\n\nCall 02 123 4567")['content'],
        ])->assertCreated()->assertJsonPath('can_edit', true)->assertJsonPath('name', 'Contact')->json('ref');

        $synced = Note::where('ref_id', $ref)->sole();
        $this->assertTrue($synced->synced);
        $this->noteWith($synced, 'One');
        $this->noteWith($synced, 'Two');

        $this->getJson(route('synced-blocks.show', $synced))
            ->assertOk()
            ->assertJsonPath('from', null)
            ->assertJsonPath('used_in.notes.*.title', ['One', 'Two']);
        $this->getJson(route('notes.synced-blocks.index', [$note, 'q' => '123']))
            ->assertJsonPath('blocks.0.ref', $ref)
            ->assertJsonPath('blocks.0.notes', 2);
    }

    public function test_one_without_a_title_is_called_by_its_first_words_in_any_language()
    {
        foreach (['迷家青年酒店', 'ฤๅษีในป่า'] as $name) {
            $synced = $this->synced("### {$name}\n\nOpen all night.");

            $this->actingAs($this->user)->getJson(route('synced-blocks.show', $synced))->assertOk()->assertJsonPath('name', $name);
        }
    }

    public function test_it_is_not_one_of_the_notes()
    {
        $synced = $this->synced('Only in others');
        $this->noteWith($synced);

        $this->assertSame(['Plan'], $this->user->notes()->pluck('title')->all());
        $this->actingAs($this->user)->get(route('notes.index'))->assertInertia(fn (AssertableInertia $page) => $page->has('notes', 1));
        UserServer::actingAs($this->user)->tool(ListNotes::class)->assertDontSee($synced->ref_id);
        $this->assertSame([], PageLinks::search($this->user, 'Only'));
    }

    public function test_changed_in_one_place_every_note_that_shows_it_says_so_but_one_unsynced()
    {
        $synced = $this->synced('Open until five');
        $one = $this->noteWith($synced, 'One');
        $two = $this->noteWith($synced, 'Two');
        $edited = $one->refresh()->updated_at;

        // Unsynced in a third: its own words, as they were
        $own = Note::factory()->for($this->user)->create(['content' => $synced->content]);

        $this->travel(1)->hours();
        $synced->update(['content' => TiptapMarkdown::toDoc('Open until **nine**')]);

        $this->assertStringContainsString('Open until **nine**', $one->refresh()->plain_text);
        $this->assertStringContainsString('Open until **nine**', $two->refresh()->plain_text);
        $this->assertStringContainsString('Open until five', $own->refresh()->plain_text);
        // Found by its words, though nobody edited that note
        $this->assertEquals($edited, $one->updated_at);
        $this->actingAs($this->user)->get(route('notes.index', ['q' => 'nine']))->assertInertia(fn (AssertableInertia $page) => $page->has('notes', 2));
    }

    public function test_a_page_linked_to_in_it_is_linked_from_the_notes_showing_it()
    {
        $budget = Note::factory()->for($this->user)->create(['title' => 'Budget']);
        $synced = $this->synced('See [[Budget]]');
        $this->noteWith($synced, 'One');

        $this->assertSame(['One'], array_column(PageLinks::linkedFrom($budget, $this->user), 'title'));
        $this->actingAs($this->user)->getJson(route('notes.linked-from', $synced))->assertJsonPath('notes.*.title', ['One']);
    }

    public function test_whoever_reads_the_note_without_editing_it_reads_its_words_in_place()
    {
        $file = DriveFile::factory()->for($this->user)->create();
        $synced = $this->synced("Shared words\n\n![Plan](/drive/files/{$file->ref_id})");
        $note = $this->noteWith($synced);
        $note->content = ['type' => 'doc', 'content' => [...$note->content['content'], ['type' => 'synced', 'attrs' => ['ref' => $synced->ref_id]]]];
        $note->save();

        // To be printed: in place, twice, every block with an id of its own
        $this->actingAs($this->user)->get(route('notes.show', ['note' => $note, 'print' => 'simple']))
            ->assertInertia(function (AssertableInertia $page) {
                $blocks = collect($page->toArray()['props']['note']['content']['content']);
                $this->assertSame(['paragraph', 'paragraph', 'image', 'paragraph', 'image'], $blocks->pluck('type')->all());
                $this->assertCount(5, $blocks->pluck('attrs.id')->filter()->unique());
            });
        // To be edited: as the reference it is
        $this->get(route('notes.show', $note))->assertInertia(fn (AssertableInertia $page) => $page->where('note.content.content.1.type', 'synced'));
        $this->get(route('notes.text', $note))->assertSee('Shared words');

        // Through its public link, its pictures with it
        $note->share(true);
        $this->app['auth']->logout();
        $this->get(route('notes.public', $note->share_token))->assertSee('Shared words');
        $this->assertTrue($note->shows($file->ref_id));
    }

    public function test_it_is_seen_only_by_those_who_may_see_it()
    {
        $project = Project::factory()->create();
        $project->members()->attach($this->user, ['role' => Project::OWNER]);
        $member = User::factory()->create();
        $project->members()->attach($member, ['role' => Project::EDITOR]);
        $mine = $this->synced('My own words');
        $note = Note::factory()->create(['user_id' => null, 'project_id' => $project->id, 'content' => ['type' => 'doc', 'content' => [['type' => 'synced', 'attrs' => ['ref' => $mine->ref_id]]]]]);

        // Kept for everyone in the project: without them
        $this->assertStringNotContainsString('My own words', (string) $note->refresh()->plain_text);
        $this->assertStringContainsString('My own words', (string) json_encode($note->openedContent($this->user)));
        $this->assertStringNotContainsString('My own words', (string) json_encode($note->openedContent($member)));

        $this->actingAs($member)->getJson(route('synced-blocks.show', $mine))->assertForbidden();
        $this->actingAs($this->user)->getJson(route('synced-blocks.show', ['synced' => $mine, 'in' => $note->ref_id]))->assertJsonPath('from', 'your own notes');
    }

    public function test_one_that_holds_itself_ends()
    {
        $synced = $this->synced('Round');
        $synced->update(['content' => ['type' => 'doc', 'content' => [...$synced->content['content'], ['type' => 'synced', 'attrs' => ['ref' => $synced->ref_id]]]]]);

        $this->assertSame("One says\n\nRound\n", $this->noteWith($synced, 'One')->plain_text);
    }

    public function test_unsynced_everywhere_each_note_keeps_the_words_as_its_own()
    {
        $synced = $this->synced("Words\n\n- [ ] Do it");
        $one = $this->noteWith($synced, 'One');
        $two = $this->noteWith($synced, 'Two');

        $this->actingAs($this->user)->postJson(route('synced-blocks.unsync', $synced))->assertOk();

        $this->assertModelMissing($synced);
        $ids = [];

        foreach ([$one, $two] as $note) {
            $blocks = $note->refresh()->content['content'];
            $this->assertSame(['paragraph', 'paragraph', 'taskList'], array_column($blocks, 'type'));
            $this->assertStringContainsString('- [ ] Do it', $note->plain_text);
            $ids[] = $blocks[1]['attrs']['id'];
        }

        $this->assertNotSame($ids[0], $ids[1]);
    }

    public function test_it_is_deleted_only_once_no_note_shows_it()
    {
        $synced = $this->synced('Words');
        $note = $this->noteWith($synced);

        $this->actingAs($this->user)->deleteJson(route('synced-blocks.destroy', $synced))->assertConflict();
        // Not a way to delete, or read, an ordinary note
        $this->deleteJson(route('synced-blocks.destroy', $note))->assertNotFound();
        $this->getJson(route('synced-blocks.show', $note))->assertNotFound();

        $note->delete();
        $this->deleteJson(route('synced-blocks.destroy', $synced))->assertOk();
        $this->assertModelMissing($synced);
    }

    public function test_a_to_do_in_it_is_one_to_do_on_the_dashboard()
    {
        $synced = $this->synced('- [ ] Book the hall');
        $this->noteWith($synced, 'One');
        $this->noteWith($synced, 'Two');

        $this->actingAs($this->user)->get(route('dashboard'))->assertInertia(fn (AssertableInertia $page) => $page
            ->where('todos.total', 1)
            ->where('todos.items.0.text', 'Book the hall'));
    }

    public function test_an_mcp_client_makes_one_shows_it_elsewhere_and_changes_it_once()
    {
        $as = UserServer::actingAs($this->user);
        $as->tool(CreateNote::class, ['title' => 'One', 'markdown' => "Before\n\n:::synced\nOpen until five\n\n:::callout 💡\nRing first\n:::\n:::\n\nAfter"])->assertOk();

        $one = Note::where('title', 'One')->sole();
        $synced = Note::where('synced', true)->sole();
        $this->assertSame(['paragraph', 'synced', 'paragraph'], array_column($one->content['content'], 'type'));
        $this->assertArrayNotHasKey('content', $one->content['content'][1]);
        $this->assertSame(['paragraph', 'callout'], array_column($synced->content['content'], 'type'));

        $as->tool(CreateNote::class, ['title' => 'Two', 'markdown' => ":::synced {$synced->ref_id}\n:::"])->assertOk();
        $as->tool(GetNote::class, ['ref_id' => $synced->ref_id])->assertOk()->assertSee(['used_in', 'One', 'Two']);

        $written = ":::synced {$synced->ref_id}\nOpen until five";
        $as->tool(GetNote::class, ['ref_id' => $one->ref_id])->assertSee('Open until five')->assertSee($synced->ref_id);

        // Written back as it was read: the same one still
        $read = TiptapMarkdown::toMarkdown(SyncedBlocks::shown($one->content, $this->user));
        $this->assertStringContainsString($written, $read);
        $as->tool(UpdateNote::class, ['ref_id' => $one->ref_id, 'markdown' => $read."\nMore"])->assertOk();
        $this->assertSame(1, Note::where('synced', true)->count());
        $this->assertStringContainsString('More', $one->refresh()->plain_text);

        // Other words under it are refused, and nothing is written
        $as->tool(UpdateNote::class, ['ref_id' => $one->ref_id, 'markdown' => ":::synced {$synced->ref_id}\nOpen until six\n:::"])->assertHasErrors(['changed in all of them at its own ref_id']);
        $as->tool(UpdateNote::class, ['ref_id' => $one->ref_id, 'markdown' => ":::synced nosuchone1\n:::"])->assertHasErrors(['There is no synced block nosuchone1']);
        $this->assertStringContainsString('More', $one->refresh()->plain_text);

        // Named by a block inside it, told where to change it
        $inside = $synced->content['content'][0]['attrs']['id'];
        $as->tool(EditNote::class, ['ref_id' => $one->ref_id, 'changes' => [['op' => 'replace', 'block' => $inside, 'markdown' => 'x']]])->assertHasErrors(["edit-note with ref_id \"{$synced->ref_id}\""]);
        $as->tool(EditNote::class, ['ref_id' => $synced->ref_id, 'changes' => [['op' => 'replace', 'block' => $inside, 'markdown' => 'Open until nine']]])->assertOk();

        $this->assertStringContainsString('Open until nine', $one->refresh()->plain_text);
        $this->assertStringContainsString('Open until nine', Note::where('title', 'Two')->sole()->plain_text);
    }

    public function test_an_mcp_edit_puts_a_new_one_in_a_note_once()
    {
        $note = Note::factory()->for($this->user)->create(['content' => TiptapMarkdown::toDoc('Hello')]);

        UserServer::actingAs($this->user)->tool(EditNote::class, ['ref_id' => $note->ref_id, 'changes' => [['op' => 'append', 'markdown' => ":::synced\nTogether\n:::"]]])->assertOk();

        $synced = Note::where('synced', true)->sole();
        $this->assertSame($synced->ref_id, $note->refresh()->content['content'][1]['attrs']['ref']);
        $this->assertSame("Together\n", $synced->plain_text);
        $this->assertSame($this->user->id, $synced->created_by);
    }

    public function test_one_from_another_space_arrives_in_markdown_as_its_words()
    {
        $theirs = $this->synced('Their words', User::factory()->create());

        UserServer::actingAs($this->user)->tool(CreateNote::class, ['title' => 'Copied', 'markdown' => ":::synced {$theirs->ref_id}\nTheir words\n:::"])->assertOk();

        $this->assertSame(['paragraph'], array_column(Note::where('title', 'Copied')->sole()->content['content'], 'type'));
    }
}
