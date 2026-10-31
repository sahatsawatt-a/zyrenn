<?php

namespace Tests\Feature;

use App\Mcp\Servers\UserServer;
use App\Mcp\Tools\Notes\CreateNote;
use App\Mcp\Tools\Notes\EditNote;
use App\Mcp\Tools\Notes\EditNotes;
use App\Mcp\Tools\Notes\GetNote;
use App\Mcp\Tools\Notes\UpdateNote;
use App\Models\Note\Note;
use App\Models\User;
use App\Support\Markdown\TiptapMarkdown;
use App\Support\Note\NoteBlocks;
use App\Support\Note\PageLinks;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Testing\Fluent\AssertableJson;
use Tests\TestCase;

/**
 * Changing a note over MCP for what the change costs (#116): a table's rows
 * and cells, a few words in a block, finding where words are, links that
 * connect once their page is made, and one change across several notes.
 */
class McpNoteEditsTest extends TestCase
{
    use RefreshDatabase;

    private User $user;

    private const MENU = "Our menu.\n\n| Name | Price |\n|---|---|\n| Tea | 40 |\n| Cake | 90 |";

    protected function setUp(): void
    {
        parent::setUp();

        $this->user = User::factory()->create();
    }

    private function note(string $markdown, string $title = 'Menu'): Note
    {
        return Note::factory()->for($this->user)->create(['title' => $title, 'content' => TiptapMarkdown::toDoc($markdown)]);
    }

    /**
     * @param  list<array<string, mixed>>  $changes
     */
    private function edit(Note $note, array $changes): void
    {
        UserServer::actingAs($this->user)->tool(EditNote::class, ['ref_id' => $note->ref_id, 'changes' => $changes])->assertOk();
    }

    private function markdown(Note $note): string
    {
        return TiptapMarkdown::toMarkdown($note->fresh()->content);
    }

    private function tableOf(Note $note): string
    {
        return NoteBlocks::outline($note->fresh()->content)[1]['id'];
    }

    public function test_a_tables_rows_are_changed_by_their_first_cell_or_number_without_sending_the_table()
    {
        $note = $this->note(self::MENU);
        $table = $this->tableOf($note);

        $this->edit($note, [
            ['op' => 'replace_row', 'block' => $table, 'row' => 'tea', 'markdown' => '| Green tea | 45 |'],
            ['op' => 'insert_row', 'block' => $table, 'after' => 'Green tea', 'markdown' => '| **Pie** | 70 |'],
            ['op' => 'insert_row', 'block' => $table, 'markdown' => '| Juice |'],
            ['op' => 'delete_row', 'block' => $table, 'row' => 4],
            ['op' => 'replace_cell', 'block' => $table, 'row' => 'Juice', 'column' => 'price', 'markdown' => '*35*'],
        ]);

        $this->assertSame("Our menu.\n\n| Name | Price |\n| --- | --- |\n| Green tea | 45 |\n| **Pie** | 70 |\n| Juice | *35* |\n", $this->markdown($note));
        // Still the same table, by its id
        $this->assertSame($table, $this->tableOf($note));
    }

    public function test_a_row_that_cannot_be_found_or_does_not_fit_says_what_there_is()
    {
        $note = $this->note(self::MENU);
        $table = $this->tableOf($note);
        $paragraph = NoteBlocks::outline($note->content)[0]['id'];

        foreach ([
            [['op' => 'delete_row', 'block' => $table, 'row' => 'Coffee'], '1 "Name", 2 "Tea", 3 "Cake"'],
            [['op' => 'replace_row', 'block' => $table, 'row' => 'Tea', 'markdown' => '| a | b | c |'], '3 cells, and the table 2 columns'],
            [['op' => 'replace_cell', 'block' => $table, 'row' => 'Tea', 'column' => 'Size', 'markdown' => 'L'], '1 "Name", 2 "Price"'],
            [['op' => 'replace_row', 'block' => $paragraph, 'row' => 1, 'markdown' => '| a |'], 'not a table'],
        ] as [$change, $said]) {
            UserServer::actingAs($this->user)->tool(EditNote::class, ['ref_id' => $note->ref_id, 'changes' => [$change]])->assertHasErrors([$said]);
        }

        $this->assertSame(TiptapMarkdown::toMarkdown($note->content), $this->markdown($note));
    }

    public function test_words_in_a_block_are_replaced_when_they_are_there_once()
    {
        $note = $this->note("Open **every day** from 9.\n\n- Tea on Friday\n- Cake on Friday");
        [$open, $list] = array_column(NoteBlocks::outline($note->content), 'id');
        $items = array_column(NoteBlocks::present([$note->content['content'][1]])[0]['items'], 'id');

        // The words as read, not their Markdown
        UserServer::actingAs($this->user)->tool(EditNote::class, ['ref_id' => $note->ref_id, 'changes' => [
            ['op' => 'replace_text', 'block' => $open, 'find' => 'day** from', 'with' => 'x'],
        ]])->assertHasErrors(['Markdown marks like ** are not part of the words']);

        $this->edit($note, [
            // Across marks: in those the first of the words had
            ['op' => 'replace_text', 'block' => $open, 'find' => 'every day from', 'with' => 'weekdays from'],
            ['op' => 'replace_text', 'block' => $items[1], 'find' => 'Friday', 'with' => 'Saturday'],
        ]);
        $this->assertSame("Open **weekdays from** 9.\n\n- Tea on Friday\n- Cake on Saturday\n", $this->markdown($note));

        UserServer::actingAs($this->user)->tool(EditNote::class, ['ref_id' => $note->ref_id, 'changes' => [
            ['op' => 'replace_text', 'block' => $list, 'find' => 'on ', 'with' => 'at '],
        ]])->assertHasErrors(['is in the block 2 times']);
    }

    public function test_get_note_finds_where_words_are_and_gives_ids_alone()
    {
        $note = $this->note("# Payments\n\nWe take PromptPay.\n\n- cash\n- PromptPay QR\n\n| Name | Fee |\n|---|---|\n| PromptPay | 0 |\n\n# Delivery\n\nGrab.");
        [$heading, $paragraph, $list, $table] = array_column(NoteBlocks::outline($note->content), 'id');

        UserServer::actingAs($this->user)->tool(GetNote::class, ['ref_id' => $note->ref_id, 'find' => 'promptpay'])->assertOk()
            ->assertStructuredContent(fn (AssertableJson $json) => $json
                ->has('found', 3)
                ->where('found.0.id', $paragraph)
                ->where('found.1.in', $list)
                ->where('found.1.type', 'listItem')
                ->where('found.2.in', $table)
                ->where('found.2.row', 2)
                ->missing('markdown')
                ->etc());

        UserServer::actingAs($this->user)->tool(GetNote::class, ['ref_id' => $note->ref_id, 'section' => 'Payments', 'only_ids' => true])->assertOk()
            ->assertStructuredContent(fn (AssertableJson $json) => $json
                ->has('blocks', 4)
                ->where('blocks.0.id', $heading)
                ->missing('blocks.0.markdown')
                ->etc());
    }

    public function test_a_link_to_a_note_not_made_yet_connects_when_it_is_made_or_renamed()
    {
        UserServer::actingAs($this->user)->tool(CreateNote::class, ['title' => 'Overview', 'markdown' => 'See [[Pricing]] and [[Staff]].'])->assertOk();
        $overview = Note::where('title', 'Overview')->sole();
        $this->assertSame(['Pricing', 'Staff'], PageLinks::missing($overview->content));

        UserServer::actingAs($this->user)->tool(CreateNote::class, ['title' => 'Pricing', 'markdown' => 'Prices.'])->assertOk();
        $this->assertSame(['Staff'], PageLinks::missing($overview->fresh()->content));

        $people = $this->note('Who works here.', 'People');
        UserServer::actingAs($this->user)->tool(UpdateNote::class, ['ref_id' => $people->ref_id, 'title' => 'Staff'])->assertOk();
        $this->assertSame([], PageLinks::missing($overview->fresh()->content));
        $this->assertSame([['kind' => 'note', 'ref' => Note::where('title', 'Pricing')->sole()->ref_id], ['kind' => 'note', 'ref' => $people->ref_id]], PageLinks::found($overview->fresh()->content));

        // Someone else's note of that name connects nothing
        $other = Note::factory()->for(User::factory())->create(['title' => 'Overview2', 'content' => TiptapMarkdown::toDoc('[[Kitchen]]')]);
        $this->note('Pans.', 'Kitchen');
        $this->assertSame(['Kitchen'], PageLinks::missing($other->fresh()->content));
    }

    public function test_one_change_across_notes_is_written_in_all_of_them_or_none()
    {
        $a = $this->note('Ask the Old Name team.', 'A');
        $b = $this->note('The Old Name team said yes.', 'B');
        $block = fn (Note $note) => NoteBlocks::outline($note->content)[0]['id'];
        $rename = fn (Note $note, string $find = 'Old Name') => ['ref_id' => $note->ref_id, 'changes' => [['op' => 'replace_text', 'block' => $block($note), 'find' => $find, 'with' => 'New Name']]];

        // One can't be made: none is
        UserServer::actingAs($this->user)->tool(EditNotes::class, ['notes' => [$rename($a), $rename($b, 'Gone Name')]])
            ->assertHasErrors(['Nothing was written', $b->ref_id]);
        $this->assertStringContainsString('Old Name', $a->fresh()->plain_text);

        // One changed since it was read: none is
        $version = $this->answer(GetNote::class, ['ref_id' => $b->ref_id])['version'];
        $this->travel(1)->minutes();
        $b->fresh()->update(['title' => 'B, renamed']);
        UserServer::actingAs($this->user)->tool(EditNotes::class, ['notes' => [$rename($a), [...$rename($b), 'base' => $version]]])
            ->assertHasErrors(['Nothing was written', 'changed since']);
        $this->assertStringContainsString('Old Name', $a->fresh()->plain_text);

        UserServer::actingAs($this->user)->tool(EditNotes::class, ['notes' => [$rename($a), $rename($b)]])->assertOk()
            ->assertStructuredContent(fn (AssertableJson $json) => $json->has('notes', 2)->etc());
        $this->assertStringContainsString('New Name', $a->fresh()->plain_text);
        $this->assertStringContainsString('New Name', $b->fresh()->plain_text);
    }

    /**
     * @param  array<string, mixed>  $arguments
     * @return array<string, mixed>
     */
    private function answer(string $tool, array $arguments): array
    {
        $answer = [];

        UserServer::actingAs($this->user)->tool($tool, $arguments)->assertOk()
            ->assertStructuredContent(function (AssertableJson $json) use (&$answer) {
                $answer = $json->toArray();
                $json->etc();
            });

        return $answer;
    }
}
