<?php

namespace Tests\Feature;

use App\Models\Chat\ChatRoom;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

/**
 * Searching a room's messages: the words in any case, newest first, each
 * with who said it and a few words round them -- only that room's, and only
 * for whoever may read it.
 */
class ChatSearchTest extends TestCase
{
    use RefreshDatabase;

    public function test_a_rooms_messages_holding_the_words_are_found_newest_first_with_words_round_them()
    {
        $user = User::factory()->create(['name' => 'Ada']);
        $room = ChatRoom::factory()->for($user)->create();
        $other = ChatRoom::factory()->for($user)->create();
        $first = $room->messages()->create(['role' => 'user', 'user_id' => $user->id, 'content' => 'The Invoice for March is in the Drive.']);
        $room->messages()->create(['role' => 'assistant', 'content' => 'Nothing to see here.']);
        $last = $room->messages()->create(['role' => 'assistant', 'content' => str_repeat('word ', 30).'invoice sent, ใบแจ้งหนี้ attached. '.str_repeat('tail ', 30)]);
        $room->messages()->create(['role' => 'user', 'user_id' => $user->id, 'content' => 'a 50% off_sale']);
        $other->messages()->create(['role' => 'user', 'user_id' => $user->id, 'content' => 'invoice elsewhere']);
        $this->actingAs($user);

        $found = $this->getJson(route('chats.search', [$room, 'q' => 'INVOICE']))->assertOk()->json('found');

        $this->assertSame([$last->id, $first->id], array_column($found, 'id'));
        $this->assertSame(['Agent', 'Ada'], array_column($found, 'who'));
        // Round the words, with … where it was cut
        $this->assertStringStartsWith('…', $found[0]['words']);
        $this->assertStringContainsString('invoice sent, ใบแจ้งหนี้ attached.', $found[0]['words']);
        $this->assertStringEndsWith('…', $found[0]['words']);
        $this->assertSame('The Invoice for March is in the Drive.', $found[1]['words']);

        // Thai, and % and _ taken as themselves
        $this->assertSame([$last->id], array_column($this->getJson(route('chats.search', [$room, 'q' => 'ใบแจ้งหนี้']))->json('found'), 'id'));
        $this->assertCount(1, $this->getJson(route('chats.search', [$room, 'q' => '50%']))->json('found'));
        $this->assertCount(0, $this->getJson(route('chats.search', [$room, 'q' => '5%']))->json('found'));
        $this->assertCount(1, $this->getJson(route('chats.search', [$room, 'q' => 'off_sale']))->json('found'));
        $this->assertCount(0, $this->getJson(route('chats.search', [$room, 'q' => 'a_50']))->json('found'));

        $this->getJson(route('chats.search', [$room, 'q' => '']))->assertUnprocessable();
    }

    public function test_someone_who_may_not_read_the_room_finds_nothing_in_it()
    {
        $room = ChatRoom::factory()->for(User::factory()->create())->create();
        $room->messages()->create(['role' => 'assistant', 'content' => 'secret plan']);

        $this->actingAs(User::factory()->create())->getJson(route('chats.search', [$room, 'q' => 'secret']))->assertForbidden();
    }
}
