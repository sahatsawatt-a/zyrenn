<?php

namespace Tests\Feature;

use App\Mcp\Servers\UserServer;
use App\Mcp\Tools\Notes\CreateNote;
use App\Mcp\Tools\Notes\GetNote;
use App\Models\Note\Note;
use App\Models\Project;
use App\Models\User;
use App\Support\Markdown\TiptapMarkdown;
use App\Support\Note\Quiz;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;
use ZipArchive;

class NoteQuizTest extends TestCase
{
    use RefreshDatabase;

    private const QUIZ = <<<'QUIZ'
        title: Check yourself
        pass: 2

        ? Which of these is a prime number?
        - 9
        + 7
        > 7 can only be divided by 1 and by itself.

        ? Name the three states of water.
        = Solid, liquid and gas.

        ? Light is faster than sound.
        + True
        - False
        QUIZ;

    private function fenced(): string
    {
        return "Before.\n\n```quiz\n".self::QUIZ."\n```\n\nAfter.";
    }

    public function test_it_is_read_as_the_note_reads_it()
    {
        $quiz = Quiz::read(self::QUIZ);

        $this->assertSame('Check yourself', $quiz['title']);
        $this->assertSame(2, $quiz['pass']);
        $this->assertCount(3, $quiz['questions']);
        $this->assertSame([['text' => '9', 'right' => false], ['text' => '7', 'right' => true]], $quiz['questions'][0]['options']);
        $this->assertSame('Solid, liquid and gas.', $quiz['questions'][1]['answer']);

        // All to pass unless it says; never more than it asks
        $this->assertSame(1, Quiz::read("? A\n+ yes")['pass']);
        $this->assertSame(1, Quiz::read("pass: 7\n? A\n+ yes")['pass']);
        $this->assertNull(Quiz::read('nothing asked'));
    }

    public function test_its_markdown_comes_back_as_it_was_written()
    {
        $doc = TiptapMarkdown::toDoc($this->fenced());

        $this->assertSame(['type' => 'codeBlock', 'attrs' => ['language' => 'quiz']], array_intersect_key($doc['content'][1], ['type' => 1, 'attrs' => 1]));
        $this->assertSame($this->fenced()."\n", TiptapMarkdown::toMarkdown($doc));

        $user = User::factory()->create();
        UserServer::actingAs($user)->tool(CreateNote::class, ['title' => 'Lesson 1', 'markdown' => $this->fenced()])->assertOk();
        UserServer::actingAs($user)
            ->tool(GetNote::class, ['ref_id' => $user->notes()->sole()->ref_id])
            ->assertOk()
            ->assertSee('? Name the three states of water.')
            ->assertSee('= Solid, liquid and gas.');
    }

    public function test_the_markdown_zip_gives_the_questions_then_the_answers()
    {
        $user = User::factory()->create();
        Note::factory()->for($user)->create(['title' => 'Lesson', 'content' => TiptapMarkdown::toDoc($this->fenced())]);

        $response = $this->actingAs($user)->get(route('notes.export'))->assertOk();
        $zip = new ZipArchive;
        $this->assertTrue($zip->open($response->baseResponse->getFile()->getPathname()));
        $markdown = (string) $zip->getFromName('Notes/Lesson.md');
        $zip->close();

        $this->assertStringNotContainsString('```quiz', $markdown);
        $this->assertStringContainsString('**Check yourself** -- 2 of 3 right to pass', $markdown);
        $this->assertMatchesRegularExpression('/1\. Which of these is a prime number\?\s+- 9\s+- 7/', $markdown);
        $this->assertMatchesRegularExpression('/2\. Name the three states of water\./', $markdown);

        // The answers after every question
        [$asked, $answers] = explode('**Answers**', $markdown);
        $this->assertStringNotContainsString('Solid, liquid and gas.', $asked);
        $this->assertMatchesRegularExpression('/1\. \*\*7\*\* -- 7 can only be divided/', $answers);
        $this->assertMatchesRegularExpression('/2\. \*\*Solid, liquid and gas\.\*\*/', $answers);
        $this->assertMatchesRegularExpression('/3\. \*\*True\*\*/', $answers);
        $this->assertStringContainsString('After.', $answers);
    }

    public function test_a_best_score_is_kept_for_each_reader_and_only_ever_raised()
    {
        $owner = User::factory()->create();
        $note = Note::factory()->for($owner)->create(['content' => TiptapMarkdown::toDoc($this->fenced())]);
        $keep = fn (array $score) => $this->actingAs($owner)
            ->postJson(route('notes.quiz-scores.store', $note), ['quiz' => 'Check yourself', 'total' => 3, ...$score]);

        $this->actingAs($owner)->getJson(route('notes.quiz-scores.index', $note))->assertOk()->assertExactJson(['scores' => []]);

        $keep(['right' => 1, 'passed' => false])->assertOk()->assertExactJson(['score' => ['best' => 1, 'total' => 3, 'passed' => false]]);
        $keep(['right' => 3, 'passed' => true])->assertExactJson(['score' => ['best' => 3, 'total' => 3, 'passed' => true]]);
        // A worse try keeps the best, and the pass
        $keep(['right' => 0, 'passed' => false])->assertExactJson(['score' => ['best' => 3, 'total' => 3, 'passed' => true]]);

        $this->actingAs($owner)->getJson(route('notes.quiz-scores.index', $note))
            ->assertExactJson(['scores' => ['Check yourself' => ['best' => 3, 'total' => 3, 'passed' => true]]]);

        // A quiz grown longer starts its best again
        $this->actingAs($owner)
            ->postJson(route('notes.quiz-scores.store', $note), ['quiz' => 'Check yourself', 'total' => 4, 'right' => 1, 'passed' => false])
            ->assertExactJson(['score' => ['best' => 1, 'total' => 4, 'passed' => false]]);

        // More right than there are questions is refused
        $keep(['right' => 4, 'passed' => true])->assertUnprocessable()->assertJsonValidationErrors('right');
    }

    public function test_anyone_who_reads_the_note_keeps_their_own_and_nobody_else_sees_it()
    {
        $owner = User::factory()->create();
        $project = Project::start($owner, 'Course');
        $viewer = User::factory()->create();
        $project->members()->attach($viewer, ['role' => 'viewer']);
        $note = Note::factory()->create(['user_id' => null, 'project_id' => $project->id, 'content' => TiptapMarkdown::toDoc($this->fenced())]);

        $this->actingAs($viewer)
            ->postJson(route('notes.quiz-scores.store', $note), ['quiz' => 'Check yourself', 'total' => 3, 'right' => 2, 'passed' => true])
            ->assertOk();

        // Theirs, not the owner's
        $this->actingAs($owner)->getJson(route('notes.quiz-scores.index', $note))->assertExactJson(['scores' => []]);
        $this->actingAs($viewer)->getJson(route('notes.quiz-scores.index', $note))
            ->assertJsonPath('scores.Check yourself.passed', true);

        // Someone outside the project reads nothing and keeps nothing
        $stranger = User::factory()->create();
        $this->actingAs($stranger)->getJson(route('notes.quiz-scores.index', $note))->assertForbidden();
        $this->actingAs($stranger)
            ->postJson(route('notes.quiz-scores.store', $note), ['quiz' => 'Check yourself', 'total' => 3, 'right' => 3, 'passed' => true])
            ->assertForbidden();
    }
}
