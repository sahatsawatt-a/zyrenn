<?php

namespace Tests\Feature;

use App\Models\Exercise\Exercise;
use App\Models\Note\Note;
use App\Models\Project;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

/**
 * A note's ```quiz made an exercise in the same hands, the quiz's place in
 * the note taken by its ```exercise block -- only in the projects and
 * people's notes named.
 */
class QuizToExerciseTest extends TestCase
{
    use RefreshDatabase;

    private const QUIZ = <<<'QUIZ'
title: Check yourself
pass: 3
? Which is a sensor?
- a motor
+ a light sensor
> It reads the world.
? Which turn into motion?
+ a motor
+ a servo
- an LED
? How many volts from two AA cells?
= 3
? What does a transistor switch?
= current
> A small current switches a big one.
QUIZ;

    private function quizNote(array $owner, string $title = '02 · Electricity'): Note
    {
        return Note::factory()->create([...$owner, 'title' => $title, 'content' => ['type' => 'doc', 'content' => [
            ['type' => 'paragraph', 'attrs' => ['id' => 'para0001'], 'content' => [['type' => 'text', 'text' => 'Before']]],
            ['type' => 'codeBlock', 'attrs' => ['id' => 'quiz0001', 'language' => 'quiz'], 'content' => [['type' => 'text', 'text' => self::QUIZ]]],
        ]]]);
    }

    public function test_a_projects_quiz_is_made_an_exercise_and_put_in_its_place()
    {
        $owner = User::factory()->create();
        $project = Project::factory()->create();
        $project->members()->attach($owner, ['role' => Project::OWNER]);
        $note = $this->quizNote(['project_id' => $project->id, 'user_id' => null, 'created_by' => $owner->id]);
        $elsewhere = $this->quizNote(['user_id' => User::factory()->create()->id], 'Not named');

        $this->artisan('notes:quizzes-to-exercises', ['--project' => [$project->ref_id]])->assertSuccessful();

        $exercise = Exercise::query()->sole();
        $this->assertSame($project->id, $exercise->project_id);
        $this->assertSame('02 · Electricity · Check yourself', $exercise->title);
        $this->assertSame(['choice', 'choices', 'number', 'written'], array_column($exercise->questions, 'kind'));
        $this->assertSame([3.0, 3], [(float) $exercise->questions[2]['answer'], 3]);
        $this->assertSame('current', $exercise->questions[3]['answer']);
        $this->assertSame('It reads the world.', $exercise->questions[0]['why']);
        // 3 right of 4 to pass
        $this->assertSame(75, $exercise->rules()['pass']);

        $blocks = $note->fresh()->content['content'];
        $this->assertSame('exercise', $blocks[1]['attrs']['language']);
        $this->assertStringContainsString("ref: {$exercise->ref_id}", $blocks[1]['content'][0]['text']);
        // A note of someone not named is left as it was
        $this->assertSame('quiz', $elsewhere->fresh()->content['content'][1]['attrs']['language']);
    }

    public function test_it_needs_to_be_told_whose_notes_and_dry_changes_nothing()
    {
        $user = User::factory()->create();
        $note = $this->quizNote(['user_id' => $user->id]);

        $this->artisan('notes:quizzes-to-exercises')->assertFailed();
        $this->artisan('notes:quizzes-to-exercises', ['--user' => [$user->email], '--dry' => true])
            ->expectsOutputToContain('Would make 1 exercises.')
            ->assertSuccessful();

        $this->assertSame(0, Exercise::count());
        $this->assertSame('quiz', $note->fresh()->content['content'][1]['attrs']['language']);
    }
}
