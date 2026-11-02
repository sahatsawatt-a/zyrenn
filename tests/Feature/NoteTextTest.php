<?php

namespace Tests\Feature;

use App\Models\Note\Note;
use App\Models\User;
use App\Support\Markdown\TiptapMarkdown;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

class NoteTextTest extends TestCase
{
    use RefreshDatabase;

    public function test_the_note_goes_out_as_plain_text_with_no_marks()
    {
        $user = User::factory()->create();
        $note = Note::factory()->for($user)->create([
            'title' => 'Q3/Q4 plan',
            'content' => TiptapMarkdown::toDoc(implode("\n\n", [
                '## Goals',
                'Ship **three** things, see [the board](https://example.com/board) and [[Budget]].',
                "- first\n- second",
                ':::callout 💡'."\n".'Mind the dates.'."\n".':::',
                "```mermaid\ngraph TD; A-->B\n```",
                '![The team](https://example.com/team.png)',
            ])),
        ]);

        $response = $this->actingAs($user)->get(route('notes.text', $note))->assertOk();

        $this->assertStringStartsWith('text/plain', (string) $response->headers->get('Content-Type'));
        $this->assertStringContainsString("filename*=utf-8''Q3-Q4%20plan.txt", (string) $response->headers->get('Content-Disposition'));
        $this->assertSame(implode("\n", [
            'Q3/Q4 plan',
            '==========',
            '',
            'Goals',
            '-----',
            '',
            'Ship three things, see the board (https://example.com/board) and Budget.',
            '',
            '- first',
            '- second',
            '',
            '> 💡 Mind the dates.',
            '',
            'graph TD; A-->B',
            '',
            '[Picture: The team]',
            '',
        ]), $response->getContent());
    }

    public function test_only_who_may_read_the_note_gets_it()
    {
        $note = Note::factory()->create();

        $this->get(route('notes.text', $note))->assertRedirect(route('login'));
        $this->actingAs(User::factory()->create())->get(route('notes.text', $note))->assertForbidden();
    }
}
