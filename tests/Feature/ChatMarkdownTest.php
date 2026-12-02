<?php

namespace Tests\Feature;

use App\Models\Chat\ChatMessage;
use App\Models\Chat\ChatRoom;
use App\Models\Project;
use App\Models\User;
use App\Support\Chat\ChatMarkdown;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Inertia\Testing\AssertableInertia as Assert;
use Tests\TestCase;

/**
 * What a person types as Markdown in one of the app's own rooms comes with
 * its document, drawn light in the bubble; plain words stay plain, and a
 * customer's chat -- whose words go out to LINE and the rest as they are --
 * never has one.
 */
class ChatMarkdownTest extends TestCase
{
    use RefreshDatabase;

    private function group(User $by): ChatRoom
    {
        $project = Project::factory()->withMember($by)->create();

        return ChatRoom::startGroup($project, $by, 'Team', [$by->id]);
    }

    public function test_markdown_typed_in_a_group_comes_with_its_document()
    {
        $ada = User::factory()->create();
        $room = $this->group($ada);

        $this->actingAs($ada)
            ->post(route('chats.messages.store', $room), ['content' => "**Ship it** on `main`\n- one\n- two"])
            ->assertOk()
            ->streamedContent();

        $this->actingAs($ada)->get(route('chats.show', $room))
            ->assertInertia(fn (Assert $page) => $page
                ->where('messages.0.content', "**Ship it** on `main`\n- one\n- two")
                ->where('messages.0.rich.content.0.content.0.marks.0.type', 'bold')
                ->where('messages.0.rich.content.1.type', 'bulletList')
                // Not a card: that is for comments written as Markdown (comment-on-ticket)
                ->where('messages.0.doc', null));
    }

    public function test_plain_words_and_a_customers_chat_stay_plain()
    {
        $ada = User::factory()->create();
        $room = $this->group($ada);
        $plain = $room->messages()->create(['user_id' => $ada->id, 'role' => ChatMessage::USER, 'content' => 'see https://example.com, snake_case_name, 2*3*4 #tag']);
        $marked = $room->messages()->create(['user_id' => $ada->id, 'role' => ChatMessage::USER, 'content' => 'a **bold** reply']);

        $this->assertNull($plain->toChat($room->kind)['rich']);
        $this->assertNotNull($marked->toChat($room->kind)['rich']);
        // The room asked for when the caller hasn't said
        $this->assertNotNull($marked->toChat()['rich']);
        $this->assertNull($marked->toChat(ChatRoom::CUSTOMER)['rich']);
    }

    public function test_a_carousel_in_chat_is_its_pictures_one_after_another()
    {
        $doc = ChatMarkdown::toDoc(":::carousel\n![Ours](/drive/files/abc)\n![Theirs](https://example.com/x.png)\n:::");

        $this->assertSame(['image', 'paragraph'], array_column($doc['content'], 'type'));
        $this->assertSame('[Picture not shown: https://example.com/x.png]', $doc['content'][1]['content'][0]['text']);
    }

    public function test_what_looks_like_markdown()
    {
        foreach (['**bold**', 'a *word* in it', '_it_', '~~gone~~', '`code`', '[a link](https://example.com)', '# Heading', '- item', '1. first', '> quoted', '---'] as $marked) {
            $this->assertTrue(ChatMarkdown::looksLike($marked), $marked);
        }

        foreach (['hello there', 'snake_case_name', '2*3*4', 'see https://example.com', '#hashtag', 'price is 5 * 2', ':) ok'] as $plain) {
            $this->assertFalse(ChatMarkdown::looksLike($plain), $plain);
        }
    }
}
