<?php

namespace Tests\Feature;

use App\Mcp\Servers\UserServer;
use App\Mcp\Tools\Notes\GetNote;
use App\Mcp\Tools\Notes\ListNotes;
use App\Mcp\Tools\Notes\SetNoteOrder;
use App\Models\Note\Note;
use App\Models\Note\NoteFolder;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Testing\Fluent\AssertableJson;
use Inertia\Testing\AssertableInertia as Assert;
use Tests\TestCase;

/**
 * A folder's notes in an order of their own, to be read one after another
 * (#117): set from the list or over MCP, followed by each note's previous
 * and next, by new and moved notes, and by the folder's list.
 */
class NoteOrderTest extends TestCase
{
    use RefreshDatabase;

    private User $user;

    private NoteFolder $folder;

    protected function setUp(): void
    {
        parent::setUp();

        $this->withoutVite();
        $this->user = User::factory()->create();
        $this->folder = NoteFolder::factory()->for($this->user)->create(['name' => 'Course']);
    }

    private function lesson(string $title, int $minutesAgo = 0): Note
    {
        $note = Note::factory()->for($this->user)->create(['title' => $title, 'folder_id' => $this->folder->id]);
        Note::whereKey($note->id)->update(['updated_at' => now()->subMinutes($minutesAgo)]);

        return $note->fresh();
    }

    public function test_a_folder_put_in_order_lists_that_way_and_each_note_knows_its_neighbours()
    {
        [$a, $b, $c] = [$this->lesson('A', 30), $this->lesson('B', 20), $this->lesson('C', 10)];

        $this->actingAs($this->user)->putJson(route('notes.order'), ['folder' => $this->folder->ref_id, 'notes' => [$b->ref_id, $a->ref_id]])
            ->assertOk()->assertJson(['ordered' => true]);

        // B, A in place; C, never placed, after them
        $this->get(route('notes.index', ['folder' => $this->folder->ref_id]))->assertInertia(fn (Assert $page) => $page
            ->where('filters.sort', 'order')
            ->where('order.ordered', true)
            ->where('notes.0.title', 'B')
            ->where('notes.1.title', 'A')
            ->where('notes.2.title', 'C'));

        $this->get(route('notes.show', $a))->assertInertia(fn (Assert $page) => $page
            ->where('sequence.position', 2)
            ->where('sequence.total', 3)
            ->where('sequence.folder.name', 'Course')
            ->where('sequence.previous.title', 'B')
            ->where('sequence.next.title', 'C'));

        // Nothing about the notes changed but their places
        $this->assertTrue($a->updated_at->equalTo($a->fresh()->updated_at));
    }

    public function test_a_folder_never_ordered_lists_as_ever_and_shows_no_neighbours()
    {
        $a = $this->lesson('A', 30);

        $this->actingAs($this->user)->get(route('notes.index', ['folder' => $this->folder->ref_id]))
            ->assertInertia(fn (Assert $page) => $page->where('filters.sort', 'edited')->where('order.ordered', false));
        $this->get(route('notes.show', $a))->assertInertia(fn (Assert $page) => $page->where('sequence', null));
    }

    public function test_a_note_made_or_moved_into_an_ordered_folder_goes_last_and_one_moved_out_leaves_it()
    {
        [$a, $b] = [$this->lesson('A'), $this->lesson('B')];
        $this->actingAs($this->user)->putJson(route('notes.order'), ['folder' => $this->folder->ref_id, 'notes' => [$a->ref_id, $b->ref_id]]);

        $this->post(route('notes.store'), ['folder' => $this->folder->ref_id]);
        $this->assertSame(3, Note::latest('id')->first()->position);

        $outside = Note::factory()->for($this->user)->create(['title' => 'Outside']);
        $outside->folder_id = $this->folder->id;
        $outside->save();
        $this->assertSame(4, $outside->fresh()->position);

        $moved = $a->fresh();
        $moved->folder_id = null;
        $moved->save();
        $this->assertNull($moved->fresh()->position);
    }

    public function test_mcp_sets_the_order_in_one_call_and_lists_and_reads_by_it()
    {
        [$a, $b, $c] = [$this->lesson('A'), $this->lesson('B'), $this->lesson('C')];
        $elsewhere = Note::factory()->for($this->user)->create(['title' => 'Elsewhere']);

        UserServer::actingAs($this->user)->tool(SetNoteOrder::class, ['folder' => 'Course', 'notes' => [$c->ref_id, $elsewhere->ref_id]])
            ->assertHasErrors(['Not in that folder: '.$elsewhere->ref_id]);

        UserServer::actingAs($this->user)->tool(SetNoteOrder::class, ['folder' => 'Course', 'notes' => [$c->ref_id, $a->ref_id]])->assertOk()
            ->assertStructuredContent(fn (AssertableJson $json) => $json
                ->where('ordered', [['position' => 1, 'ref_id' => $c->ref_id, 'title' => 'C'], ['position' => 2, 'ref_id' => $a->ref_id, 'title' => 'A']])
                ->where('after', 1)
                ->etc());

        UserServer::actingAs($this->user)->tool(ListNotes::class, ['folder' => 'Course'])->assertOk()
            ->assertStructuredContent(fn (AssertableJson $json) => $json
                ->where('notes.0.title', 'C')
                ->where('notes.0.position', 1)
                ->where('notes.1.title', 'A')
                ->where('notes.2.title', 'B')
                ->missing('notes.2.position')
                ->etc());

        UserServer::actingAs($this->user)->tool(GetNote::class, ['ref_id' => $a->ref_id])->assertOk()
            ->assertStructuredContent(fn (AssertableJson $json) => $json
                ->where('sequence.position', 2)
                ->where('sequence.previous.ref_id', $c->ref_id)
                ->where('sequence.next.ref_id', $b->ref_id)
                ->etc());

        // [] takes the order away
        UserServer::actingAs($this->user)->tool(SetNoteOrder::class, ['folder' => 'Course', 'notes' => []])->assertOk();
        $this->assertSame(0, Note::whereNotNull('position')->count());
    }

    public function test_only_who_may_add_notes_puts_them_in_order()
    {
        $a = $this->lesson('A');

        $this->actingAs(User::factory()->create())->putJson(route('notes.order'), ['folder' => $this->folder->ref_id, 'notes' => [$a->ref_id]])
            ->assertUnprocessable();
        $this->assertNull($a->fresh()->position);
    }
}
