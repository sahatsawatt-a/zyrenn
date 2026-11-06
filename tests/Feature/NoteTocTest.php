<?php

namespace Tests\Feature;

use App\Mcp\Servers\UserServer;
use App\Mcp\Tools\Notes\CreateNote;
use App\Mcp\Tools\Notes\EditNote;
use App\Mcp\Tools\Notes\GetNote;
use App\Mcp\Tools\Notes\UpdateNote;
use App\Models\Note\Note;
use App\Models\User;
use App\Support\Markdown\TiptapMarkdown;
use App\Support\Note\NoteBlocks;
use App\Support\Note\NoteToc;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\File;
use Illuminate\Testing\TestResponse;
use Tests\TestCase;
use ZipArchive;

/**
 * A ```toc block keeps only which levels to show. These cover what it is in
 * Markdown and over MCP, and what it becomes when the note leaves the app.
 * features/notes/lib/toc.test.ts has the same reading of its levels.
 */
class NoteTocTest extends TestCase
{
    use RefreshDatabase;

    private const NOTE = <<<'MD'
    ```toc
    levels: 1-3
    ```

    # Start

    ## First part

    ### Detail

    #### Too deep

    ## First part

    ## ราคา ค่าเดินทาง

    ## What's *new*, then?

    :::reveal Answer
    ## The answer
    :::
    MD;

    /** The one Markdown file a folder's zip holds. */
    private function markdownIn(TestResponse $response): string
    {
        $zip = new ZipArchive;
        $this->assertTrue($zip->open($response->baseResponse->getFile()->getPathname()));
        $name = (string) $zip->getNameIndex(0);
        $this->assertStringEndsWith('.md', $name);
        $words = (string) $zip->getFromName($name);
        $zip->close();

        return $words;
    }

    public function test_it_reads_which_levels_a_block_asks_for(): void
    {
        foreach ([
            ['levels: 1-3', [1, 2, 3]],
            ['levels: 1,3', [1, 3]],
            ['levels: 2, 4-6', [2, 4, 5, 6]],
            ['LEVELS : 3-1', [1, 2, 3]],
            ['levels: 2,2,2', [2]],
            ['levels: 7', [1, 2, 3]],
            ['levels: none', [1, 2, 3]],
            ['levels: 1-3x', [1, 2, 3]],
            ['', [1, 2, 3]],
            ['something: else', [1, 2, 3]],
            ["other: 1\nlevels: 5", [5]],
        ] as [$source, $levels]) {
            $this->assertSame($levels, NoteToc::levels($source), $source);
        }
    }

    public function test_it_comes_back_from_markdown_as_it_went_in(): void
    {
        $doc = TiptapMarkdown::toDoc(self::NOTE);
        $block = $doc['content'][0];

        $this->assertSame('codeBlock', $block['type']);
        $this->assertSame('toc', $block['attrs']['language']);
        $this->assertSame('levels: 1-3', $block['content'][0]['text']);

        $once = TiptapMarkdown::toMarkdown($doc);
        $this->assertStringStartsWith("```toc\nlevels: 1-3\n```\n\n# Start", $once);
        $this->assertSame($once, TiptapMarkdown::toMarkdown(TiptapMarkdown::toDoc($once)));
    }

    public function test_an_empty_one_comes_back_too(): void
    {
        $doc = TiptapMarkdown::toDoc("```toc\n```");

        $this->assertSame('toc', $doc['content'][0]['attrs']['language']);
        $this->assertSame('```toc', explode("\n", TiptapMarkdown::toMarkdown($doc))[0]);
    }

    public function test_over_mcp_it_stays_a_block_and_holds_no_headings(): void
    {
        $user = User::factory()->create();
        UserServer::actingAs($user)->tool(CreateNote::class, ['title' => 'Plan', 'markdown' => self::NOTE])->assertOk();
        $note = $user->notes()->firstOrFail();

        $this->assertStringStartsWith("```toc\nlevels: 1-3\n```", TiptapMarkdown::toMarkdown($note->content));
        $this->assertSame('toc', $note->content['content'][0]['attrs']['language']);
        $this->assertStringNotContainsString('Start', $note->content['content'][0]['content'][0]['text']);
        // Named as what it is in the outline an agent reads
        $this->assertSame('toc', NoteBlocks::outline(NoteBlocks::withIds($note->content))[0]['type']);
    }

    public function test_get_note_reads_it_as_written_and_update_note_and_edit_note_keep_it(): void
    {
        $user = User::factory()->create();
        UserServer::actingAs($user)->tool(CreateNote::class, ['title' => 'Plan', 'markdown' => "```toc\nlevels: 1,3\n```\n\n# Start\n\nWords."])->assertOk();
        $note = $user->notes()->firstOrFail();

        UserServer::actingAs($user)->tool(GetNote::class, ['ref_id' => $note->ref_id])
            ->assertOk()
            ->assertSee('```toc')
            ->assertSee('levels: 1,3');

        // A change beside it leaves it alone
        $words = collect($note->content['content'])->firstWhere('type', 'paragraph')['attrs']['id'];
        UserServer::actingAs($user)->tool(EditNote::class, [
            'ref_id' => $note->ref_id,
            'changes' => [['op' => 'replace_text', 'block' => $words, 'find' => 'Words', 'with' => 'Other words']],
        ])->assertOk();
        $this->assertStringStartsWith("```toc\nlevels: 1,3\n```\n\n# Start\n\nOther words.", TiptapMarkdown::toMarkdown($note->fresh()->content));

        // A whole body written back as it was read is the same note
        $read = TiptapMarkdown::toMarkdown($note->fresh()->content);
        UserServer::actingAs($user)->tool(UpdateNote::class, ['ref_id' => $note->ref_id, 'markdown' => $read])->assertOk();
        $this->assertSame($read, TiptapMarkdown::toMarkdown($note->fresh()->content));
        $this->assertSame('toc', $note->fresh()->content['content'][0]['attrs']['language']);
    }

    public function test_a_build_from_before_the_block_is_written_to_as_ever(): void
    {
        // What the served build is checked for, and guardUnknown looks at, is
        // the kinds of node. There is no new one: it is a code block to them
        $public = storage_path('framework/testing/served-'.uniqid());
        File::ensureDirectoryExists($public.'/build');
        $this->app->usePublicPath($public);
        config(['app.serve_built' => true]);
        File::put($public.'/build/note-blocks.json', json_encode(['types' => ['paragraph', 'heading', 'codeBlock', 'reveal']]));

        try {
            $doc = TiptapMarkdown::toDoc(self::NOTE);

            $this->assertSame([], NoteBlocks::unserved($doc['content']));
            $note = Note::factory()->create(['content' => $doc]);
            $this->assertSame('toc', $note->fresh()->content['content'][0]['attrs']['language']);
        } finally {
            File::deleteDirectory($public);
        }
    }

    public function test_a_markdown_file_lists_the_headings_as_links_to_them(): void
    {
        $user = User::factory()->create();
        Note::factory()->for($user)->create(['title' => 'Plan', 'content' => TiptapMarkdown::toDoc(self::NOTE)]);

        $words = $this->markdownIn($this->actingAs($user)->get(route('notes.export')));

        $this->assertStringStartsWith(implode("\n", [
            '- [Start](#start)',
            '  - [First part](#first-part)',
            '    - [Detail](#detail)',
            '  - [First part](#first-part-1)',
            '  - [ราคา ค่าเดินทาง](#ราคา-ค่าเดินทาง)',
            "  - [What's new, then?](#whats-new-then)",
            '',
            '# Start',
        ]), $words);
        $this->assertStringNotContainsString('```toc', $words);
        $this->assertStringNotContainsString('(#too-deep)', $words);
        // Kept out of sight, so not offered: though its heading is in the file
        $this->assertStringNotContainsString('(#the-answer)', $words);
        $this->assertStringContainsString('## The answer', $words);
    }

    public function test_its_levels_choose_what_is_listed_and_a_gap_does_not_break_the_list(): void
    {
        $user = User::factory()->create();
        Note::factory()->for($user)->create(['title' => 'Plan', 'content' => TiptapMarkdown::toDoc(
            "```toc\nlevels: 1,3\n```\n\n# One\n\n## Left out\n\n### Three\n\n# Two"
        )]);

        $words = $this->markdownIn($this->actingAs($user)->get(route('notes.export')));

        $this->assertStringStartsWith("- [One](#one)\n  - [Three](#three)\n- [Two](#two)\n\n# One", $words);
    }

    public function test_one_with_nothing_to_show_leaves_nothing_behind(): void
    {
        $user = User::factory()->create();
        Note::factory()->for($user)->create(['title' => 'Plan', 'content' => TiptapMarkdown::toDoc("```toc\nlevels: 1-3\n```\n\nJust words.")]);

        $this->assertSame("Just words.\n", $this->markdownIn($this->actingAs($user)->get(route('notes.export'))));
    }

    public function test_a_heading_in_parts_reads_as_one_and_its_brackets_stay_out_of_the_link(): void
    {
        $user = User::factory()->create();
        Note::factory()->for($user)->create(['title' => 'Plan', 'content' => ['type' => 'doc', 'content' => [
            ['type' => 'codeBlock', 'attrs' => ['language' => 'toc'], 'content' => [['type' => 'text', 'text' => 'levels: 1-3']]],
            ['type' => 'heading', 'attrs' => ['level' => 2], 'content' => [
                ['type' => 'text', 'text' => 'Fo'],
                ['type' => 'text', 'text' => 'o', 'marks' => [['type' => 'bold']]],
                ['type' => 'text', 'text' => ' [draft]'],
            ]],
        ]]]);

        $words = $this->markdownIn($this->actingAs($user)->get(route('notes.export')));

        // Run together as it reads; brackets would end the link's words early
        $this->assertStringStartsWith('- [Foo  draft](#foo-draft)', $words);
    }

    public function test_the_text_file_lists_the_headings_in_plain_words(): void
    {
        $user = User::factory()->create();
        $note = Note::factory()->for($user)->create(['title' => 'Plan', 'content' => TiptapMarkdown::toDoc(self::NOTE)]);

        $words = $this->actingAs($user)->get(route('notes.text', $note))->assertOk()->getContent();

        $this->assertStringContainsString("- Start\n  - First part\n    - Detail\n  - First part\n", $words);
        $this->assertStringNotContainsString('levels:', $words);
        $this->assertStringNotContainsString('(#', $words);
    }
}
