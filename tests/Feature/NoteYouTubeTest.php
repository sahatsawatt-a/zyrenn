<?php

namespace Tests\Feature;

use App\Mcp\Servers\UserServer;
use App\Mcp\Tools\Notes\CreateNote;
use App\Mcp\Tools\Notes\GetNote;
use App\Models\Note\Note;
use App\Models\User;
use App\Support\Chat\ChatMarkdown;
use App\Support\Markdown\TiptapMarkdown;
use App\Support\Markdown\TiptapToMarkdown;
use App\Support\Note\YouTube;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;
use ZipArchive;

class NoteYouTubeTest extends TestCase
{
    use RefreshDatabase;

    private const ID = 'dQw4w9WgXcQ';

    public function test_every_way_a_youtube_link_is_written_is_read_as_the_video()
    {
        $id = self::ID;

        foreach ([
            "https://www.youtube.com/watch?v={$id}" => null,
            "https://youtube.com/watch?v={$id}&list=PL123&index=2" => null,
            "http://m.youtube.com/watch?feature=share&v={$id}" => null,
            "https://youtu.be/{$id}" => null,
            "https://youtu.be/{$id}?si=abc&t=42" => 42,
            "https://www.youtube.com/shorts/{$id}" => null,
            "https://www.youtube.com/embed/{$id}?start=75" => 75,
            "https://www.youtube-nocookie.com/embed/{$id}" => null,
            "https://www.youtube.com/live/{$id}" => null,
            "https://www.youtube.com/watch?v={$id}&t=1m30s" => 90,
            "https://www.youtube.com/watch?v={$id}&t=1h2m3s" => 3723,
            "https://www.youtube.com/watch?v={$id}&t=90s" => 90,
            "https://www.youtube.com/watch?v={$id}#t=15" => 15,
            "https://www.youtube.com/watch?v={$id}&t=0" => null,
            // As an address bar shows it, without https://
            "youtube.com/watch?v={$id}" => null,
            "www.youtube.com/watch?v={$id}&t=42" => 42,
            "youtu.be/{$id}" => null,
        ] as $url => $start) {
            $this->assertSame(['video' => $id, 'start' => $start], YouTube::parse($url), $url);
        }

        foreach ([
            'https://www.youtube.com/',
            'https://www.youtube.com/@channel',
            'https://www.youtube.com/watch?v=short',
            'https://www.youtube.com/playlist?list=PL123',
            "https://notyoutube.com/watch?v={$id}",
            "https://youtu.be.example.com/{$id}",
            "javascript://youtu.be/{$id}",
            "https://youtu.be/{$id} and more",
            "notyoutube.com/watch?v={$id}",
        ] as $url) {
            $this->assertNull(YouTube::parse($url), $url);
        }
    }

    public function test_a_youtube_link_on_its_own_line_round_trips_as_a_player()
    {
        $id = self::ID;
        $markdown = "Watch first:\n\nhttps://www.youtube.com/watch?v={$id}&t=90s\n\nThen the quiz.";

        $doc = TiptapMarkdown::toDoc($markdown);

        $this->assertSame(['paragraph', 'youtube', 'paragraph'], array_column($doc['content'], 'type'));
        $this->assertSame(['video' => $id, 'start' => 90, 'caption' => null], $doc['content'][1]['attrs']);
        $this->assertSame($markdown."\n", TiptapMarkdown::toMarkdown($doc));

        // Any other way of writing it is written back the one way
        $doc = TiptapMarkdown::toDoc("https://youtu.be/{$id}?t=42");
        $this->assertSame("https://www.youtube.com/watch?v={$id}&t=42s\n", TiptapMarkdown::toMarkdown($doc));
    }

    public function test_a_player_still_asking_for_its_link_writes_nothing()
    {
        $doc = ['type' => 'doc', 'content' => [
            ['type' => 'paragraph', 'content' => [['type' => 'text', 'text' => 'Before']]],
            ['type' => 'youtube', 'attrs' => ['video' => null]],
        ]];

        $this->assertSame("Before\n", TiptapMarkdown::toMarkdown($doc));
    }

    public function test_a_caption_goes_as_the_words_of_a_picture_of_the_link()
    {
        $id = self::ID;
        $markdown = "![How a stepper motor works](https://www.youtube.com/watch?v={$id})";

        $doc = TiptapMarkdown::toDoc($markdown);

        $this->assertSame(
            ['type' => 'youtube', 'attrs' => ['video' => $id, 'start' => null, 'caption' => 'How a stepper motor works']],
            $doc['content'][0],
        );
        $this->assertSame($markdown."\n", TiptapMarkdown::toMarkdown($doc));
    }

    public function test_a_line_among_others_and_its_link_forms_are_players_too()
    {
        $id = self::ID;

        // On a line of its own inside a paragraph, it is split out of it
        $doc = TiptapMarkdown::toDoc("Before\nhttps://youtu.be/{$id}\nAfter");
        $this->assertSame(['paragraph', 'youtube', 'paragraph'], array_column($doc['content'], 'type'));

        // Written without https://, as an address bar shows it
        $this->assertSame('youtube', TiptapMarkdown::toDoc("youtube.com/watch?v={$id}")['content'][0]['type']);

        // As <…>, or linked with the link as its words
        $this->assertSame('youtube', TiptapMarkdown::toDoc("<https://youtu.be/{$id}>")['content'][0]['type']);
        $this->assertSame('youtube', TiptapMarkdown::toDoc("[https://youtu.be/{$id}](https://youtu.be/{$id})")['content'][0]['type']);
    }

    public function test_a_youtube_link_among_words_or_with_words_of_its_own_stays_a_link()
    {
        $id = self::ID;

        foreach ([
            "See https://youtu.be/{$id} before class.",
            "[the lecture](https://youtu.be/{$id})",
            "```\nhttps://youtu.be/{$id}\n```",
            "- https://youtu.be/{$id}x",
        ] as $markdown) {
            $this->assertStringNotContainsString('"type":"youtube"', (string) json_encode(TiptapMarkdown::toDoc($markdown)), $markdown);
        }
    }

    public function test_a_note_made_over_mcp_with_a_bare_link_has_a_player()
    {
        $user = User::factory()->create();
        $id = self::ID;

        UserServer::actingAs($user)
            ->tool(CreateNote::class, ['title' => 'Lesson 3', 'markdown' => "# Steppers\n\nhttps://www.youtube.com/shorts/{$id}"])
            ->assertOk();

        $note = $user->notes()->sole();
        $player = $note->content['content'][1];

        $this->assertSame('youtube', $player['type']);
        $this->assertSame($id, $player['attrs']['video']);
        // A block with an id of its own, so it can be changed alone
        $this->assertMatchesRegularExpression('/^[a-z0-9]{8}$/', $player['attrs']['id']);

        UserServer::actingAs($user)
            ->tool(GetNote::class, ['ref_id' => $note->ref_id])
            ->assertOk()
            ->assertSee("https://www.youtube.com/watch?v={$id}");
    }

    public function test_the_markdown_zip_shows_its_thumbnail_linked_to_the_video()
    {
        $user = User::factory()->create();
        $id = self::ID;
        Note::factory()->for($user)->create(['title' => 'Lesson', 'content' => ['type' => 'doc', 'content' => [
            ['type' => 'youtube', 'attrs' => ['id' => 'yt000001', 'video' => $id, 'start' => 30, 'caption' => 'Gears [part 1]']],
        ]]]);

        $response = $this->actingAs($user)->get(route('notes.export'))->assertOk();
        $zip = new ZipArchive;
        $this->assertTrue($zip->open($response->baseResponse->getFile()->getPathname()));
        $markdown = (string) $zip->getFromName('Notes/Lesson.md');
        $zip->close();

        $url = "https://www.youtube.com/watch?v={$id}&t=30s";
        $this->assertStringContainsString("[![Gears \\[part 1\\]](https://i.ytimg.com/vi/{$id}/hqdefault.jpg)]({$url})", $markdown);
        $this->assertStringContainsString("[▶ Gears \\[part 1\\]]({$url})", $markdown);

        // Without a caption, it says what it is
        $this->assertStringContainsString(
            '[▶ Watch on YouTube]',
            (new TiptapToMarkdown(portable: true))->convert(['type' => 'doc', 'content' => [['type' => 'youtube', 'attrs' => ['video' => $id]]]]),
        );
    }

    public function test_in_a_chat_a_player_is_its_link()
    {
        $id = self::ID;

        $doc = ChatMarkdown::toDoc("![Gears](https://youtu.be/{$id})");

        $this->assertSame([
            'type' => 'paragraph',
            'content' => [['type' => 'text', 'text' => 'Gears', 'marks' => [['type' => 'link', 'attrs' => ['href' => "https://www.youtube.com/watch?v={$id}"]]]]],
        ], $doc['content'][0]);
    }
}
