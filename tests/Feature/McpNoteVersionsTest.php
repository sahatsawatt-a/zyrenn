<?php

namespace Tests\Feature;

use App\Mcp\Servers\UserServer;
use App\Mcp\Tools\Notes\EditNote;
use App\Mcp\Tools\Notes\GetNote;
use App\Mcp\Tools\Notes\ListNoteVersions;
use App\Mcp\Tools\Notes\UpdateNote;
use App\Models\Note\Note;
use App\Models\User;
use App\Support\Markdown\TiptapMarkdown;
use App\Support\Note\NoteBlocks;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Testing\Fluent\AssertableJson;
use Tests\TestCase;

/**
 * What changed in a note since an MCP session read it, in few words: the
 * version each reading gives, "since" it, a note's history, and a write
 * refused when it was made from an out-of-date reading (#114).
 */
class McpNoteVersionsTest extends TestCase
{
    use RefreshDatabase;

    private User $user;

    protected function setUp(): void
    {
        parent::setUp();

        $this->user = User::factory()->create(['name' => 'Ada']);
    }

    private function note(string $markdown): Note
    {
        $note = Note::factory()->for($this->user)->create(['title' => 'Plan', 'content' => TiptapMarkdown::toDoc($markdown)]);
        $note->versions()->delete();

        return $note;
    }

    /**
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

    /**
     * @return list<string>
     */
    private function ids(Note $note): array
    {
        return array_column(NoteBlocks::outline($note->fresh()->content), 'id');
    }

    public function test_a_note_read_again_since_its_version_says_in_one_line_that_nothing_changed()
    {
        $note = $this->note("# Goals\n\nShip it.");

        $version = $this->answer(GetNote::class, ['ref_id' => $note->ref_id])['version'];

        // The same reading gives the same version: nothing more is kept
        $this->assertSame($version, $this->answer(GetNote::class, ['ref_id' => $note->ref_id])['version']);
        $this->assertSame(1, $note->versions()->count());

        $since = $this->answer(GetNote::class, ['ref_id' => $note->ref_id, 'since' => $version]);
        $this->assertSame($version, $since['version']);
        $this->assertStringStartsWith('No changes since', $since['unchanged']);
        $this->assertArrayNotHasKey('changed', $since);
    }

    public function test_since_gives_only_the_blocks_that_changed_and_who_changed_them()
    {
        $note = $this->note("# Goals\n\nShip it.\n\nTest it.\n\nTell them.");
        [$heading, $ship, $test, $tell] = $this->ids($note);
        $version = $this->answer(GetNote::class, ['ref_id' => $note->ref_id])['version'];

        UserServer::actingAs($this->user)->tool(EditNote::class, ['ref_id' => $note->ref_id, 'changes' => [
            ['op' => 'replace', 'block' => $ship, 'markdown' => 'Ship it on Friday.'],
            ['op' => 'delete', 'block' => $test],
            ['op' => 'move', 'block' => $tell, 'before' => $heading],
            ['op' => 'append', 'markdown' => 'Done.'],
        ]])->assertOk();

        $since = $this->answer(GetNote::class, ['ref_id' => $note->ref_id, 'since' => $version]);

        $this->assertSame([['id' => $ship, 'type' => 'paragraph', 'markdown' => 'Ship it on Friday.']], $since['changed']);
        $this->assertSame([$test], $since['removed']);
        $this->assertSame([['id' => $tell, 'after' => null]], $since['moved']);
        $this->assertSame('Done.', $since['added'][0]['markdown']);
        $this->assertSame($ship, $since['added'][0]['after']);
        // The rest of the note is not sent again
        $this->assertStringNotContainsString('Goals', json_encode($since));

        // Who saved it, and how: the version now, over MCP, four blocks
        $this->assertSame([['version' => $since['version'], 'at' => $since['saves'][0]['at'], 'by' => 'Ada', 'via' => 'mcp', 'blocks' => 4]], $since['saves']);
        $this->assertNotSame($version, $since['version']);
    }

    public function test_a_list_that_changed_gives_just_its_items_that_did()
    {
        $note = $this->note("- milk\n- eggs\n- bread");
        $version = $this->answer(GetNote::class, ['ref_id' => $note->ref_id])['version'];
        $items = array_column(NoteBlocks::present([$note->content['content'][0]])[0]['items'], 'id');

        UserServer::actingAs($this->user)->tool(EditNote::class, ['ref_id' => $note->ref_id, 'changes' => [
            ['op' => 'replace', 'block' => $items[1], 'markdown' => '- a dozen eggs'],
        ]])->assertOk();

        $changed = $this->answer(GetNote::class, ['ref_id' => $note->ref_id, 'since' => $version])['changed'];

        $this->assertSame('bulletList', $changed[0]['type']);
        $this->assertSame([['id' => $items[1], 'markdown' => '- a dozen eggs']], $changed[0]['items']['changed']);
        $this->assertArrayNotHasKey('markdown', $changed[0]);
    }

    public function test_since_takes_the_time_a_reading_gave_too()
    {
        $note = $this->note('Ship it.');
        $read = $this->answer(GetNote::class, ['ref_id' => $note->ref_id]);
        $this->travel(5)->minutes();

        UserServer::actingAs($this->user)->tool(UpdateNote::class, ['ref_id' => $note->ref_id, 'title' => 'Plans', 'markdown' => 'Ship it today.'])->assertOk();

        $since = $this->answer(GetNote::class, ['ref_id' => $note->ref_id, 'since' => $read['updated_at']]);

        $this->assertSame($read['version'], $since['since']['version']);
        $this->assertSame(['from' => 'Plan', 'to' => 'Plans'], $since['title']);
        $this->assertSame('Ship it today.', ($since['changed'] ?? $since['added'])[0]['markdown']);
    }

    public function test_since_the_updated_at_a_write_answered_with_is_the_note_as_it_is()
    {
        $note = $this->note("Ship it.\n\nTest it.");
        [$ship] = $this->ids($note);
        $this->answer(GetNote::class, ['ref_id' => $note->ref_id]);
        $this->travel(1)->minutes();

        // Within the stretch of the version just kept: no version of its own
        $wrote = $this->answer(EditNote::class, ['ref_id' => $note->ref_id, 'changes' => [
            ['op' => 'replace', 'block' => $ship, 'markdown' => 'Ship it now.'],
        ]]);

        $since = $this->answer(GetNote::class, ['ref_id' => $note->ref_id, 'since' => $wrote['updated_at']]);

        $this->assertStringStartsWith('No changes since', $since['unchanged']);
    }

    public function test_since_what_is_not_kept_says_so()
    {
        $note = $this->note('Ship it.');

        UserServer::actingAs($this->user)->tool(GetNote::class, ['ref_id' => $note->ref_id, 'since' => 'zzzzzzzzzz'])
            ->assertHasErrors(['neither a version of this note nor a time']);
        UserServer::actingAs($this->user)->tool(GetNote::class, ['ref_id' => $note->ref_id, 'since' => '2001-01-01T00:00:00Z'])
            ->assertHasErrors(['read it again']);
    }

    public function test_a_write_from_an_out_of_date_reading_is_refused_and_says_what_changed()
    {
        $note = $this->note("Ship it.\n\nTest it.");
        [$ship, $test] = $this->ids($note);
        $version = $this->answer(GetNote::class, ['ref_id' => $note->ref_id])['version'];

        // Someone else changes it in the meantime
        $note->fresh()->update(['content' => NoteBlocks::apply($note->fresh()->content, [['op' => 'replace', 'block' => $test, 'markdown' => 'Test it twice.']])['doc']]);

        UserServer::actingAs($this->user)->tool(EditNote::class, ['ref_id' => $note->ref_id, 'base' => $version, 'changes' => [
            ['op' => 'replace', 'block' => $ship, 'markdown' => 'Ship it now.'],
        ]])->assertHasErrors(['nothing was written', 'Test it twice.']);
        UserServer::actingAs($this->user)->tool(UpdateNote::class, ['ref_id' => $note->ref_id, 'base' => $version, 'markdown' => 'Gone.'])
            ->assertHasErrors(['nothing was written']);

        $this->assertStringContainsString('Ship it.', $note->fresh()->plain_text);

        // From the note as it is now, it is written
        $now = $this->answer(GetNote::class, ['ref_id' => $note->ref_id])['version'];
        UserServer::actingAs($this->user)->tool(EditNote::class, ['ref_id' => $note->ref_id, 'base' => $now, 'changes' => [
            ['op' => 'replace', 'block' => $ship, 'markdown' => 'Ship it now.'],
        ]])->assertOk();

        $this->assertStringContainsString('Ship it now.', $note->fresh()->plain_text);
    }

    public function test_the_history_says_who_saved_each_version_how_and_how_much_it_changed()
    {
        $note = $this->note("Ship it.\n\nTest it.");
        [, $test] = $this->ids($note);
        $this->answer(GetNote::class, ['ref_id' => $note->ref_id]);
        $this->travel(11)->minutes();

        UserServer::actingAs($this->user)->tool(EditNote::class, ['ref_id' => $note->ref_id, 'changes' => [
            ['op' => 'replace', 'block' => $test, 'markdown' => 'Test it twice.'],
        ]])->assertOk();

        $history = $this->answer(ListNoteVersions::class, ['ref_id' => $note->ref_id]);

        $this->assertCount(2, $history['versions']);
        $this->assertSame(['Ada', 'mcp', 1], [$history['versions'][0]['by'], $history['versions'][0]['via'], $history['versions'][0]['blocks']]);
        $this->assertArrayNotHasKey('unsaved', $history);

        // Saved again within the minutes between versions: said as unsaved
        $this->travel(1)->minutes();
        UserServer::actingAs($this->user)->tool(EditNote::class, ['ref_id' => $note->ref_id, 'changes' => [
            ['op' => 'append', 'markdown' => 'Done.'],
        ]])->assertOk();

        $history = $this->answer(ListNoteVersions::class, ['ref_id' => $note->ref_id]);
        $this->assertCount(2, $history['versions']);
        $this->assertSame(['by' => 'Ada', 'blocks' => 1], array_intersect_key($history['unsaved'], ['by' => 1, 'blocks' => 1]));
    }
}
