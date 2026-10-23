<?php

namespace Tests\Feature;

use App\Events\ChatMessagePosted;
use App\Mcp\Servers\UserServer;
use App\Mcp\Tools\Tickets\CommentOnTicket;
use App\Mcp\Tools\Tickets\GetTicket;
use App\Models\Drive\DriveFile;
use App\Models\Project;
use App\Models\Ticket\Ticket;
use App\Models\User;
use Illuminate\Broadcasting\BroadcastEvent;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Bus;
use Illuminate\Testing\Fluent\AssertableJson;
use Tests\TestCase;

/**
 * A ticket's updates over MCP: said in its discussion, where everyone in it
 * sees them at once, while its description stays what it is about.
 */
class McpTicketCommentsTest extends TestCase
{
    use RefreshDatabase;

    private Project $project;

    private User $owner;

    private Ticket $ticket;

    protected function setUp(): void
    {
        parent::setUp();

        $this->owner = User::factory()->create(['name' => 'Ada']);
        $this->project = Project::factory()->withMember($this->owner)->create(['name' => 'Lakeshore']);
        $this->ticket = Ticket::file($this->project, $this->owner, ['type' => Ticket::FEATURE, 'title' => 'Comments', 'body' => 'What, why, and what counts as done.']);
    }

    private function picture(string $kind = 'image'): DriveFile
    {
        return DriveFile::factory()->create(['user_id' => null, 'project_id' => $this->project->id, 'kind' => $kind]);
    }

    public function test_a_comment_starts_the_discussion_and_is_told_to_it_at_once()
    {
        Bus::fake([BroadcastEvent::class]);
        $member = User::factory()->create();
        $this->project->members()->attach($member, ['role' => Project::VIEWER]);

        // Anyone in the project may talk it over, a viewer too
        UserServer::actingAs($member)
            ->tool(CommentOnTicket::class, ['project' => 'Lakeshore', 'number' => 1, 'words' => 'Built the tool. **Next:** the page.'])
            ->assertOk()
            ->assertStructuredContent(fn (AssertableJson $json) => $json
                ->where('ticket', 1)
                ->where('said', 1)
                ->where('discussion.messages', 1)
                ->where('discussion.latest.0.who', $member->name)
                ->where('discussion.latest.0.words', 'Built the tool. **Next:** the page.')
                ->etc());

        $room = $this->ticket->fresh()->room;
        $this->assertNotNull($room);
        $this->assertTrue($room->members()->whereKey($member->id)->exists());
        $this->assertSame('What, why, and what counts as done.', $this->ticket->fresh()->body);

        // Drawn as Markdown, as a note is
        $message = $room->messages()->sole();
        $this->assertSame('bold', $message->toChat()['doc']['content'][0]['content'][1]['marks'][0]['type']);

        Bus::assertDispatched(BroadcastEvent::class, fn (BroadcastEvent $job) => $job->event instanceof ChatMessagePosted
            && $job->event->broadcastWith()['room'] === $room->ref_id);

        // A second goes into the same discussion
        UserServer::actingAs($this->owner)
            ->tool(CommentOnTicket::class, ['project' => 'Lakeshore', 'number' => 1, 'words' => 'Thanks.'])
            ->assertOk();
        $this->assertSame($room->id, $this->ticket->fresh()->room?->id);
        $this->assertSame(2, $room->messages()->count());
    }

    public function test_pictures_and_videos_from_the_drive_go_under_the_words()
    {
        $picture = $this->picture();
        $film = $this->picture('video');

        UserServer::actingAs($this->owner)
            ->tool(CommentOnTicket::class, ['project' => 'Lakeshore', 'number' => 1, 'words' => 'Seen working:', 'pictures' => [
                "/drive/files/{$picture->ref_id}",
                "https://example.test/drive/files/{$film->ref_id}",
            ]])
            ->assertOk()
            ->assertStructuredContent(fn (AssertableJson $json) => $json->where('said', 2)->etc());

        $said = $this->ticket->fresh()->room->messages()->reorder()->oldest('id')->get();
        $this->assertSame(['Seen working:', ''], $said->pluck('content')->all());
        $this->assertSame([$picture->ref_id, $film->ref_id], $said->pluck('meta.file')->all());

        // Only pictures alone, too
        UserServer::actingAs($this->owner)
            ->tool(CommentOnTicket::class, ['project' => 'Lakeshore', 'number' => 1, 'pictures' => ["/drive/files/{$picture->ref_id}"]])
            ->assertOk();
    }

    public function test_it_refuses_what_it_cannot_show_or_where_it_cannot_say_it()
    {
        $theirs = DriveFile::factory()->create();

        UserServer::actingAs($this->owner)
            ->tool(CommentOnTicket::class, ['project' => 'Lakeshore', 'number' => 1, 'words' => 'Look', 'pictures' => ["/drive/files/{$theirs->ref_id}"]])
            ->assertHasErrors(['is not a file in Lakeshore\'s Drive']);

        UserServer::actingAs($this->owner)
            ->tool(CommentOnTicket::class, ['project' => 'Lakeshore', 'number' => 1])
            ->assertHasErrors(['Say something in "words"']);

        UserServer::actingAs($this->owner)
            ->tool(CommentOnTicket::class, ['project' => 'Lakeshore', 'number' => 9, 'words' => 'Hi'])
            ->assertHasErrors(['has no ticket #9']);

        UserServer::actingAs(User::factory()->create())
            ->tool(CommentOnTicket::class, ['project' => 'Lakeshore', 'number' => 1, 'words' => 'Hi'])
            ->assertHasErrors();

        // Nothing was said, so no discussion was started
        $this->assertNull($this->ticket->fresh()->room);
    }

    public function test_get_ticket_shows_the_latest_of_its_discussion()
    {
        UserServer::actingAs($this->owner)
            ->tool(GetTicket::class, ['project' => 'Lakeshore', 'number' => 1])
            ->assertStructuredContent(fn (AssertableJson $json) => $json->where('discussion', null)->etc());

        $room = $this->ticket->discussion($this->owner);

        foreach (range(1, 7) as $n) {
            $room->say($this->owner, "Update {$n}");
        }

        UserServer::actingAs($this->owner)
            ->tool(GetTicket::class, ['project' => 'Lakeshore', 'number' => 1])
            ->assertStructuredContent(fn (AssertableJson $json) => $json
                ->where('discussion.messages', 7)
                ->where('discussion.latest', fn ($latest) => collect($latest)->pluck('words')->all() === ['Update 3', 'Update 4', 'Update 5', 'Update 6', 'Update 7'])
                ->where('discussion.url', route('chats.show', $room))
                ->etc());
    }
}
