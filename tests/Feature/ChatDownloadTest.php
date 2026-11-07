<?php

namespace Tests\Feature;

use App\Models\Chat\ChatMessage;
use App\Models\Chat\ChatRoom;
use App\Models\Drive\DriveFile;
use App\Models\Project;
use App\Models\User;
use App\Support\Chat\ChatTranscript;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Carbon;
use Tests\TestCase;

/**
 * A room's messages as a Markdown file: by day, who said each and when in the
 * reader's zone, files, places and stickers in words, a range of days, and a
 * customer's chat with or without its team's notes -- only for whoever may
 * read the room.
 */
class ChatDownloadTest extends TestCase
{
    use RefreshDatabase;

    private function said(ChatRoom $room, array $message, string $at): ChatMessage
    {
        $made = $room->messages()->create($message);
        $made->forceFill(['created_at' => Carbon::parse($at, 'UTC')])->saveQuietly();

        return $made;
    }

    public function test_a_room_is_downloaded_by_day_in_the_readers_zone_with_what_each_said()
    {
        $user = User::factory()->create(['name' => 'Ada *Admin*']);
        $room = ChatRoom::factory()->for($user)->create(['title' => 'Plans / ทริป']);
        $file = DriveFile::factory()->for($user)->create(['name' => 'menu.pdf']);

        // 23:30 UTC on the 6th is 06:30 on the 7th in Bangkok
        $this->said($room, ['role' => 'user', 'user_id' => $user->id, 'content' => "Shall we go?\n\n- **Friday**\n- Saturday"], '2026-11-06 10:00');
        $this->said($room, ['role' => 'assistant', 'content' => 'Friday is clear.'], '2026-11-06 23:30');
        $this->said($room, ['role' => 'workflow', 'content' => '', 'meta' => ['name' => 'Bot', 'file' => $file->ref_id]], '2026-11-07 01:00');
        $this->said($room, ['role' => 'workflow', 'content' => '', 'meta' => ['name' => 'Bot', 'place' => ['lat' => 13.7563, 'lng' => 100.5018, 'title' => 'Siam']]], '2026-11-07 01:05');
        $this->said($room, ['role' => 'workflow', 'content' => '', 'meta' => ['name' => 'Bot', 'sticker' => true, 'file' => 'gone123456']], '2026-11-07 01:10');

        $response = $this->actingAs($user)->get(route('chats.download', [$room, 'zone' => 'Asia/Bangkok']))->assertOk();

        $this->assertStringStartsWith('text/markdown', $response->headers->get('Content-Type'));
        $this->assertStringContainsString("filename*=utf-8''Plans%20-%20%E0%B8%97", $response->headers->get('Content-Disposition'));

        $text = $response->getContent();
        $this->assertStringStartsWith("# Plans / ทริป\n\n_Downloaded ", $text);
        $this->assertStringContainsString('(Asia/Bangkok) · 5 messages_', $text);
        $this->assertStringContainsString("## Friday 6 November 2026\n\n**Ada \\*Admin\\*** · 17:00\n\nShall we go?\n\n- **Friday**\n- Saturday", $text);
        $this->assertStringContainsString("## Saturday 7 November 2026\n\n**Agent** · 06:30\n\nFriday is clear.", $text);
        $this->assertStringContainsString("**Bot** · 08:00\n\n_A file:_ menu.pdf", $text);
        $this->assertStringContainsString('_A place:_ Siam (13.7563, 100.5018)', $text);
        $this->assertStringContainsString("**Bot** · 08:10\n\n_A file, no longer in the Drive_\n\n_A sticker_", $text);
        $this->assertSame(2, substr_count($text, "\n## "));

        // Without a zone, the app's own (UTC): the agent's answer is still the 6th
        $utc = $this->get(route('chats.download', $room))->assertOk()->getContent();
        $this->assertStringContainsString("**Agent** · 23:30\n\nFriday is clear.\n\n## Saturday 7 November 2026", $utc);
    }

    public function test_a_range_of_days_keeps_only_those_and_says_so()
    {
        $user = User::factory()->create();
        $room = ChatRoom::factory()->for($user)->create();

        $this->said($room, ['role' => 'assistant', 'content' => 'first'], '2026-11-01 12:00');
        $this->said($room, ['role' => 'assistant', 'content' => 'second'], '2026-11-03 12:00');
        // 4 Nov 20:00 UTC is the 5th in Bangkok: outside a range ending on the 4th there
        $this->said($room, ['role' => 'assistant', 'content' => 'third'], '2026-11-04 20:00');
        $this->actingAs($user);

        $text = $this->get(route('chats.download', [$room, 'zone' => 'Asia/Bangkok', 'from' => '2026-11-02', 'to' => '2026-11-04']))->assertOk()->getContent();

        $this->assertStringContainsString('second', $text);
        $this->assertStringNotContainsString('first', $text);
        $this->assertStringNotContainsString('third', $text);
        $this->assertStringContainsString('1 message · 2 Nov 2026 to 4 Nov 2026_', $text);

        $this->get(route('chats.download', [$room, 'from' => '2026-11-04', 'to' => '2026-11-02']))->assertSessionHasErrors('to');
        $this->get(route('chats.download', [$room, 'zone' => 'Mars/Olympus']))->assertSessionHasErrors('zone');
    }

    public function test_a_customers_chat_can_leave_out_its_teams_notes()
    {
        $owner = User::factory()->create(['name' => 'Owner']);
        $project = Project::factory()->withMember($owner)->create();
        $room = ChatRoom::startGroup($project, $owner, 'Ada on LINE');
        $room->forceFill(['link' => ['service' => 'line', 'connection' => 'conn1', 'chat' => 'U1']])->save();
        $room->becomeCustomers();

        $this->said($room, ['role' => 'workflow', 'content' => 'Is it open?', 'meta' => ['name' => 'Ada (LINE)', 'outside' => true]], '2026-11-07 02:00');
        $this->said($room, ['role' => 'user', 'user_id' => $owner->id, 'content' => 'She asked last week too', 'meta' => ['internal' => true]], '2026-11-07 02:01');
        $this->said($room, ['role' => 'user', 'user_id' => $owner->id, 'content' => 'Yes, until six.'], '2026-11-07 02:02');
        $this->actingAs($owner);

        $all = $this->get(route('chats.download', $room))->assertOk()->getContent();
        $this->assertStringContainsString("**Owner** · 02:01 · _note among the team_\n\nShe asked last week too", $all);
        $this->assertStringContainsString('3 messages_', $all);

        $clean = $this->get(route('chats.download', [$room, 'notes' => 0]))->assertOk()->getContent();
        $this->assertStringNotContainsString('She asked', $clean);
        $this->assertStringContainsString("**Ada (LINE)** · 02:00\n\nIs it open?", $clean);
        $this->assertStringContainsString('Yes, until six.', $clean);
        $this->assertStringContainsString('2 messages · without the team’s notes_', $clean);
    }

    public function test_someone_who_may_not_read_the_room_gets_nothing()
    {
        $room = ChatRoom::factory()->for(User::factory()->create())->create();
        $room->messages()->create(['role' => 'assistant', 'content' => 'secret plan']);

        $this->actingAs(User::factory()->create())->get(route('chats.download', $room))->assertForbidden();
        $this->assertSame(20000, ChatTranscript::MOST);
    }
}
