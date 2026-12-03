<?php

namespace Tests\Feature;

use App\Events\Deleted;
use App\Http\Middleware\HandleInertiaRequests;
use App\Models\Board\Board;
use App\Models\Note\Note;
use App\Models\Project;
use App\Models\User;
use App\Support\Live\Collab;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\Client\ConnectionException;
use Illuminate\Http\Client\Factory;
use Illuminate\Http\Client\Request as SentRequest;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Event;
use Illuminate\Support\Facades\Http;
use Inertia\Testing\AssertableInertia;
use Inertia\Testing\AssertableInertia as Assert;
use Tests\TestCase;

/**
 * The app's side of live co-editing: who may open a shared note or board,
 * loading and keeping it for the collaboration server, and changes made
 * elsewhere reaching whoever has it open.
 */
class CollabTest extends TestCase
{
    use RefreshDatabase;

    private const SECRET = 'test-collab-secret';

    protected function setUp(): void
    {
        parent::setUp();

        config(['services.collab.url' => 'http://collab.test', 'services.collab.secret' => self::SECRET]);
        Http::fake(['collab.test/*' => Http::response(['live' => true])]);
        $this->withoutVite();
    }

    private function projectNote(Project $project, array $attributes = ['title' => 'Plan']): Note
    {
        $note = (new Note($attributes))->ownedBy($project, User::factory()->create());
        $note->save();

        return $note;
    }

    private function internal(): array
    {
        return ['X-Collab-Secret' => self::SECRET, 'Accept' => 'application/json'];
    }

    public function test_members_may_open_a_shared_note_and_viewers_only_to_read()
    {
        $project = Project::factory()->create();
        $note = $this->projectNote($project);
        $editor = User::factory()->create(['name' => 'Ada']);
        $viewer = User::factory()->create();
        $project->members()->attach($editor, ['role' => Project::EDITOR]);
        $project->members()->attach($viewer, ['role' => Project::VIEWER]);
        $document = "notes.{$note->ref_id}";
        $build = Collab::build();

        $this->actingAs($editor)
            ->getJson(route('collab.auth', ['document' => $document, 'build' => $build]))
            ->assertOk()
            ->assertExactJson(['user' => ['id' => $editor->id, 'name' => 'Ada'], 'read_only' => false, 'build' => $build]);

        $this->actingAs($viewer)
            ->getJson(route('collab.auth', ['document' => $document, 'build' => $build]))
            ->assertJsonPath('read_only', true);

        $this->actingAs(User::factory()->create())
            ->getJson(route('collab.auth', ['document' => $document]))
            ->assertForbidden();

        $this->actingAs($editor)
            ->getJson(route('collab.auth', ['document' => 'notes.nothere']))
            ->assertNotFound();

        $this->actingAs($editor)
            ->getJson(route('collab.auth', ['document' => 'tables.anything']))
            ->assertNotFound();
    }

    public function test_a_page_from_an_older_build_is_told_to_reload()
    {
        // Its editor would delete the blocks it doesn't know from the shared
        // document, so it may not open one
        $this->app->instance(HandleInertiaRequests::class, new class extends HandleInertiaRequests
        {
            public function version(Request $request): string
            {
                return 'build-2';
            }
        });
        $user = User::factory()->create();
        $note = Note::factory()->for($user)->create();
        $document = "notes.{$note->ref_id}";

        foreach (['build-1', null] as $older) {
            $this->actingAs($user)
                ->getJson(route('collab.auth', ['document' => $document, 'build' => $older]))
                ->assertStatus(409)
                ->assertJsonPath('build', 'build-2');
        }

        $this->actingAs($user)
            ->getJson(route('collab.auth', ['document' => $document, 'build' => 'build-2']))
            ->assertOk()
            ->assertJsonPath('build', 'build-2');
    }

    public function test_the_app_tells_the_collaboration_server_its_build()
    {
        config(['services.collab.url' => 'http://collab:1234', 'services.collab.secret' => 'shh']);
        Http::fake(['collab:1234/*' => Http::response(['live' => true])]);
        $note = Note::factory()->create();

        Collab::flush($note);

        // So anyone in the document on an older build is put out first
        Http::assertSent(fn (SentRequest $request) => $request['build'] === Collab::build());
    }

    public function test_nobody_signed_in_opens_anything()
    {
        $note = Note::factory()->create();

        $this->getJson(route('collab.auth', ['document' => "notes.{$note->ref_id}"]))->assertUnauthorized();
    }

    public function test_only_the_collaboration_server_loads_and_keeps_documents()
    {
        $note = Note::factory()->create(['title' => 'Plan']);
        $document = "notes.{$note->ref_id}";

        $this->getJson(route('collab.show', $document), ['X-Collab-Secret' => 'wrong'])->assertForbidden();
        $this->getJson(route('collab.show', $document))->assertForbidden();

        config(['services.collab.secret' => null]);
        $this->getJson(route('collab.show', $document), $this->internal())->assertNotFound();
    }

    public function test_a_document_opens_from_what_the_app_keeps()
    {
        $note = Note::factory()->create(['title' => 'Plan', 'is_wide' => true]);

        $this->getJson(route('collab.show', "notes.{$note->ref_id}"), $this->internal())
            ->assertOk()
            ->assertJson([
                'state' => null,
                'title' => 'Plan',
                'is_wide' => true,
                'content' => $note->content,
            ]);
    }

    public function test_what_a_document_becomes_is_kept_for_search_and_mcp()
    {
        $editor = User::factory()->create();
        $note = Note::factory()->create(['title' => 'Old']);
        $content = ['type' => 'doc', 'content' => [
            ['type' => 'paragraph', 'content' => [['type' => 'text', 'text' => 'Energy is ']]],
        ]];

        $this->putJson(route('collab.update', "notes.{$note->ref_id}"), [
            'state' => 'c3RhdGU=',
            'content' => $content,
            'title' => 'New',
            'is_wide' => true,
            'updated_by' => $editor->id,
        ], $this->internal())->assertNoContent();

        $note->refresh();
        $this->assertSame('New', $note->title);
        // Whole: the space at the edge of a text node is content, not padding to trim
        $this->assertSame($content, $note->content);
        $this->assertStringContainsString('Energy is', $note->plain_text);
        $this->assertTrue($note->is_wide);
        $this->assertSame('c3RhdGU=', $note->ydoc);
        $this->assertSame($editor->id, $note->updated_by);

        // Keeping it is not a change "from elsewhere": nothing is sent back
        Http::assertNothingSent();
    }

    public function test_words_written_together_are_kept_in_the_notes_history()
    {
        $note = Note::factory()->create(['title' => 'Plan']);
        $content = ['type' => 'doc', 'content' => [['type' => 'paragraph', 'content' => [['type' => 'text', 'text' => 'Together']]]]];

        $this->putJson(route('collab.update', "notes.{$note->ref_id}"), [
            'state' => 'c3RhdGU=',
            'content' => $content,
            'title' => 'Plan',
            'is_wide' => false,
            'updated_by' => null,
        ], $this->internal())->assertNoContent();

        $this->assertSame($content, $note->versions()->sole()->content);
    }

    public function test_opening_a_note_written_elsewhere_is_not_an_edit()
    {
        $reader = User::factory()->create();
        // As MCP writes it: no defaults, no empty paragraph at the end
        $written = ['type' => 'doc', 'content' => [
            ['type' => 'paragraph', 'attrs' => ['id' => 'p1'], 'content' => [['type' => 'text', 'marks' => [['type' => 'bold']], 'text' => 'Stack'], ['type' => 'text', 'marks' => [['type' => 'link', 'attrs' => ['href' => 'https://laravel.com']]], 'text' => 'docs']]],
            ['type' => 'orderedList', 'attrs' => ['id' => 'l1'], 'content' => [
                ['type' => 'listItem', 'attrs' => ['id' => 'i1'], 'content' => [['type' => 'paragraph', 'attrs' => ['id' => 'p2'], 'content' => [['type' => 'text', 'text' => 'Laravel']]]]],
            ]],
            ['type' => 'table', 'attrs' => ['id' => 't1'], 'content' => [
                ['type' => 'tableRow', 'content' => [['type' => 'tableCell', 'content' => [['type' => 'paragraph', 'attrs' => ['id' => 'p3'], 'content' => [['type' => 'text', 'text' => 'Why']]]]]]],
            ]],
        ]];
        // As the editor hands it back, untouched
        $opened = ['type' => 'doc', 'content' => [
            ['type' => 'paragraph', 'attrs' => ['id' => 'p1', 'pdfHidden' => false], 'content' => [['type' => 'text', 'text' => 'Stack', 'marks' => [['type' => 'bold', 'attrs' => []]]], ['type' => 'text', 'text' => 'docs', 'marks' => [['type' => 'link', 'attrs' => ['href' => 'https://laravel.com', 'target' => '_blank', 'rel' => 'noopener noreferrer nofollow', 'class' => null, 'title' => null]]]]]],
            ['type' => 'orderedList', 'attrs' => ['id' => 'l1', 'start' => 1, 'pdfHidden' => false], 'content' => [
                ['type' => 'listItem', 'attrs' => ['id' => 'i1', 'pdfHidden' => false], 'content' => [['type' => 'paragraph', 'attrs' => ['id' => 'p2', 'pdfHidden' => false], 'content' => [['type' => 'text', 'text' => 'Laravel']]]]],
            ]],
            ['type' => 'table', 'attrs' => ['id' => 't1', 'pdfHidden' => false], 'content' => [
                ['type' => 'tableRow', 'content' => [['type' => 'tableCell', 'attrs' => ['colspan' => 1, 'rowspan' => 1, 'colwidth' => null], 'content' => [['type' => 'paragraph', 'attrs' => ['id' => 'p3', 'pdfHidden' => false], 'content' => [['type' => 'text', 'text' => 'Why']]]]]]],
            ]],
            ['type' => 'paragraph', 'attrs' => ['id' => 'p4', 'pdfHidden' => false]],
        ]];
        $note = Note::factory()->create(['title' => 'Plan', 'content' => $written]);
        $note->versions()->delete();
        $this->travel(1)->hour();

        $keep = fn (array $content) => $this->putJson(route('collab.update', "notes.{$note->ref_id}"), [
            'state' => 'c3RhdGU=',
            'content' => $content,
            'title' => 'Plan',
            'is_wide' => false,
            'updated_by' => $reader->id,
        ], $this->internal())->assertNoContent();

        $before = $note->updated_at;
        $keep($opened);

        // Reopened from the new state, but as written, unchanged, by nobody new
        $note->refresh();
        $this->assertSame('c3RhdGU=', $note->ydoc);
        $this->assertSame($written, $note->content);
        $this->assertTrue($before->equalTo($note->updated_at));
        $this->assertNull($note->updated_by);
        $this->assertSame(0, $note->versions()->count());

        // Left out of the PDF is a change, though: kept, and by whom
        $opened['content'][0]['attrs']['pdfHidden'] = true;
        $keep($opened);

        $note->refresh();
        $this->assertSame($opened, $note->content);
        $this->assertSame($reader->id, $note->updated_by);
        $this->assertSame(1, $note->versions()->count());
    }

    public function test_a_note_that_loses_every_block_of_a_kind_is_kept_as_it_was_first()
    {
        $words = fn (string $text) => ['type' => 'paragraph', 'content' => [['type' => 'text', 'text' => $text]]];
        $video = ['type' => 'youtube', 'attrs' => ['id' => 'yt000001', 'video' => 'dQw4w9WgXcQ']];
        $before = ['type' => 'doc', 'content' => [$words('Lesson'), $video]];
        $note = Note::factory()->create(['title' => 'Lesson', 'content' => $before]);
        $note->versions()->delete();
        $store = fn (array $content) => $this->putJson(route('collab.update', "notes.{$note->ref_id}"), [
            'state' => 'c3RhdGU=', 'content' => $content, 'title' => 'Lesson', 'is_wide' => false, 'updated_by' => null,
        ], $this->internal())->assertNoContent();

        // Words changed, the video still there: only the usual version of
        // what it became, nothing kept from before
        $store(['type' => 'doc', 'content' => [$words('Lesson one'), $video]]);
        $this->assertSame('Lesson one', $note->versions()->sole()->content['content'][0]['content'][0]['text']);

        $note->versions()->delete();

        // Its only video gone -- as an editor that didn't know the block
        // would leave it: the note as it was is a version to restore
        $store(['type' => 'doc', 'content' => [$words('Lesson one')]]);
        $this->assertSame([$video], array_values(array_filter(
            $note->versions()->sole()->content['content'],
            fn (array $block) => $block['type'] === 'youtube',
        )));
        // ...and what it became is still kept, as the server asked
        $this->assertSame(['paragraph'], array_column($note->fresh()->content['content'], 'type'));
    }

    public function test_restoring_a_version_reaches_whoever_has_the_note_open()
    {
        $user = User::factory()->create();
        $note = Note::factory()->for($user)->create(['title' => 'Old']);
        $version = $note->snapshot(pinned: true, label: 'First draft');
        $note->forceFill([
            'title' => 'New',
            'content' => ['type' => 'doc', 'content' => [['type' => 'paragraph', 'content' => [['type' => 'text', 'text' => 'Later']]]]],
            'ydoc' => 'c3RhdGU=',
        ])->save();
        Http::fake(['collab.test/*' => Http::response(['live' => true])]);

        $this->actingAs($user)
            ->postJson(route('notes.versions.restore', [$note, $version]))
            ->assertOk();

        // Taken into the shared state as a change; what was kept stays
        $this->assertSame('c3RhdGU=', $note->fresh()->ydoc);
        Http::assertSent(fn (SentRequest $request) => $request->url() === 'http://collab.test/replace'
            && $request['document'] === "notes.{$note->ref_id}"
            && $request['title'] === 'Old'
            && $request['content'] === $version->content);
    }

    public function test_a_board_is_kept_as_its_items()
    {
        $board = Board::factory()->create();
        $items = [['id' => 'a', 'kind' => 'sticky', 'text' => 'Hello', 'x' => 0, 'y' => 0, 'width' => 100, 'height' => 100]];

        $this->putJson(route('collab.update', "boards.{$board->ref_id}"), [
            'state' => 'c3RhdGU=',
            'items' => $items,
            'title' => 'Map',
            'updated_by' => null,
        ], $this->internal())->assertNoContent();

        $board->refresh();
        $this->assertSame(['items' => $items], $board->content);
        $this->assertSame('Hello', $board->plain_text);
        $this->assertSame('Map', $board->title);
    }

    public function test_a_board_kept_again_unchanged_is_not_an_edit()
    {
        $editor = User::factory()->create();
        $items = [['id' => 'a', 'kind' => 'sticky', 'text' => 'Hello', 'x' => 0, 'y' => 0, 'width' => 100, 'height' => 100]];
        $board = Board::factory()->create(['title' => 'Map', 'content' => ['items' => $items]]);
        $board->versions()->delete();
        $this->travel(1)->hour();
        $before = $board->fresh()->updated_at;

        $keep = fn (array $items) => $this->putJson(route('collab.update', "boards.{$board->ref_id}"), [
            'state' => 'c3RhdGU=',
            'items' => $items,
            'title' => 'Map',
            'updated_by' => $editor->id,
        ], $this->internal())->assertNoContent();

        // The same items, their keys in another order, as an open board stores them
        $keep(array_map(fn (array $item) => array_reverse($item, true), $items));

        $board->refresh();
        $this->assertSame('c3RhdGU=', $board->ydoc);
        $this->assertTrue($before->equalTo($board->updated_at));
        $this->assertNull($board->updated_by);
        $this->assertSame(0, $board->versions()->count());

        $items[0]['text'] = 'Bye';
        $keep($items);

        $this->assertSame($editor->id, $board->fresh()->updated_by);
        $this->assertSame(1, $board->versions()->count());
    }

    public function test_a_change_made_elsewhere_reaches_whoever_has_it_open()
    {
        $note = Note::factory()->create(['title' => 'Plan']);
        $note->forceFill(['ydoc' => 'c3RhdGU='])->save();

        // e.g. update-note over MCP
        $note->update(['title' => 'Renamed']);

        // The server makes it a change to the shared state as it was kept --
        // opened from it if nobody has it open -- so a copy held offline
        // merges with it on coming back rather than undoing it
        $this->assertSame('c3RhdGU=', $note->fresh()->ydoc);
        Http::assertSent(fn (SentRequest $request) => $request->url() === 'http://collab.test/replace'
            && $request->header('X-Collab-Secret') === [self::SECRET]
            && $request['document'] === "notes.{$note->ref_id}"
            && $request['title'] === 'Renamed'
            && ! isset($request['content']));
    }

    public function test_a_board_changed_elsewhere_sends_its_items()
    {
        $board = Board::factory()->create(['title' => 'Map']);
        $board->forceFill(['ydoc' => 'c3RhdGU='])->save();
        $items = [['id' => 'mcp1', 'kind' => 'sticky', 'text' => 'From MCP']];

        // e.g. update-board over MCP
        $board->update(['content' => ['items' => $items]]);

        $this->assertSame('c3RhdGU=', $board->fresh()->ydoc);
        Http::assertSent(fn (SentRequest $request) => $request['document'] === "boards.{$board->ref_id}"
            && $request['items'] === $items
            && ! isset($request['title']));
    }

    public function test_a_change_the_server_cannot_take_drops_the_shared_state()
    {
        config(['services.collab.url' => 'http://collab-down.test']);
        Http::fake(['collab-down.test/*' => Http::response('', 500)]);
        $board = Board::factory()->create(['title' => 'Map']);
        $board->forceFill(['ydoc' => 'c3RhdGU='])->save();

        $board->update(['title' => 'Renamed']);

        // It no longer says what was saved: the next open starts afresh from
        // the saved board, as a new epoch a page with an older copy reloads for
        $this->assertNull($board->fresh()->ydoc);
        $this->assertSame('Renamed', $board->fresh()->title);
    }

    public function test_a_new_note_or_board_asks_nothing_of_the_server()
    {
        Note::factory()->create();
        Board::factory()->create();

        // Nobody can hold a copy of what was only just made
        Http::assertNothingSent();
    }

    public function test_moving_a_note_to_a_folder_changes_nothing_anyone_is_editing()
    {
        $note = Note::factory()->create();
        $note->forceFill(['ydoc' => 'c3RhdGU='])->save();

        $note->folder_id = null;
        $note->touch();

        $this->assertSame('c3RhdGU=', $note->fresh()->ydoc);
        Http::assertNothingSent();
    }

    public function test_deleting_a_note_or_board_closes_it_for_whoever_has_it_open()
    {
        Event::fake([Deleted::class]);

        $note = Note::factory()->create();
        $board = Board::factory()->create();
        $note->delete();
        $board->delete();

        Event::assertDispatched(Deleted::class, fn (Deleted $event) => $event->broadcastOn()->name === "presence-notes.{$note->ref_id}");
        Event::assertDispatched(Deleted::class, fn (Deleted $event) => $event->broadcastOn()->name === "presence-boards.{$board->ref_id}");
    }

    public function test_pages_know_whether_editing_is_live()
    {
        $user = User::factory()->create();

        $this->actingAs($user)->get(route('notes.index'))->assertInertia(fn (Assert $page) => $page->where('collab', true));

        config(['services.collab.url' => null]);
        $this->actingAs($user)->get(route('notes.index'))->assertInertia(fn (Assert $page) => $page->where('collab', false));
    }

    public function test_a_board_page_shows_it_as_everyone_has_it_now()
    {
        $user = User::factory()->create();
        $board = (new Board(['title' => 'Map', 'content' => ['items' => [['id' => 'gone', 'kind' => 'sticky', 'text' => 'Taken away']]]]))->ownedBy($user, $user);
        $board->save();

        // The live copy, handed to the app when asked: the sticky was taken away
        Http::swap(new Factory);
        Http::fake(['collab.test/flush' => function () use ($board) {
            Board::query()->whereKey($board->id)->update(['content' => json_encode(['items' => [['id' => 'new', 'kind' => 'sticky', 'text' => 'Added']]])]);

            return Http::response(['live' => true]);
        }]);

        $this->actingAs($user)->get(route('boards.show', $board))
            ->assertOk()
            ->assertInertia(fn (Assert $page) => $page->where('board.content.items.0.id', 'new')->has('board.content.items', 1));

        Http::assertSent(fn (SentRequest $request) => $request->url() === 'http://collab.test/flush'
            && $request['document'] === "boards.{$board->ref_id}");
    }

    public function test_a_board_page_opens_from_what_was_kept_when_the_live_copy_does_not_answer()
    {
        $user = User::factory()->create();
        $board = (new Board(['title' => 'Map', 'content' => ['items' => [['id' => 'kept', 'kind' => 'sticky', 'text' => 'Kept']]]]))->ownedBy($user, $user);
        $board->save();

        Http::swap(new Factory);
        Http::fake(['collab.test/*' => fn () => throw new ConnectionException('Connection refused')]);

        $this->actingAs($user)->get(route('boards.show', $board))
            ->assertOk()
            ->assertInertia(fn (Assert $page) => $page->where('board.content.items.0.id', 'kept'));

        // ...and with live editing off, it is not asked at all
        Http::swap(new Factory);
        Http::fake();
        config(['services.collab.url' => null]);

        $this->actingAs($user)->get(route('boards.show', $board))->assertOk();
        Http::assertNothingSent();
    }

    public function test_a_note_edited_live_is_sent_once()
    {
        $note = Note::factory()->create(['title' => 'Plan', 'content' => ['type' => 'doc', 'content' => [['type' => 'paragraph', 'content' => [['type' => 'text', 'text' => 'Words']]]]]]);
        $note->forceFill(['ydoc' => 'c3RhdGU='])->saveQuietly();

        // Its page leaves them to the shared document, but for one to be printed
        $this->actingAs($note->user)->get(route('notes.show', $note))
            ->assertInertia(fn (AssertableInertia $page) => $page->where('note.content', null));
        $this->get(route('notes.show', ['note' => $note, 'print' => 'simple']))
            ->assertInertia(fn (AssertableInertia $page) => $page->where('note.content.content.0.content.0.text', 'Words'));

        // And the server opens that from its state alone
        $this->getJson(route('collab.show', "notes.{$note->ref_id}"), ['X-Collab-Secret' => config('services.collab.secret')])
            ->assertExactJson(['state' => 'c3RhdGU=']);
    }
}
