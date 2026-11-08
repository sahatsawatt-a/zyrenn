<?php

namespace Tests\Feature;

use App\Mcp\Scopes;
use App\Mcp\Servers\UserServer;
use App\Mcp\Tools\Exercises\CreateExercise;
use App\Mcp\Tools\Exercises\DeleteExercise;
use App\Mcp\Tools\Exercises\GetExercise;
use App\Mcp\Tools\Exercises\GetExerciseResults;
use App\Mcp\Tools\Exercises\ListExercises;
use App\Mcp\Tools\Exercises\UpdateExercise;
use App\Models\Project;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Testing\Fluent\AssertableJson;
use Tests\TestCase;

/**
 * The exercise tools: one written whole, read back with its answers by its
 * writers and without by a project's viewers, its questions changed by id,
 * and how everyone did.
 */
class McpExercisesTest extends TestCase
{
    use RefreshDatabase;

    private const QUESTIONS = [
        ['kind' => 'number', 'prompt' => '2 A through 5 Ω: how many volts?', 'answer' => 10, 'unit' => 'V', 'why' => '2 × 5 = 10'],
        ['kind' => 'choice', 'prompt' => 'Which part lights?', 'options' => [['text' => 'LED', 'right' => true], ['text' => 'Resistor']]],
    ];

    public function test_an_exercise_is_written_read_and_changed_by_question_id()
    {
        $user = User::factory()->create();

        $made = UserServer::actingAs($user)->tool(CreateExercise::class, [
            'title' => 'Ohm\'s law', 'intro' => 'Use $V = IR$.', 'questions' => self::QUESTIONS,
            'settings' => ['pass' => 50], 'folder' => 'Course/Lesson 1',
        ])->assertOk()->assertStructuredContent(fn (AssertableJson $json) => $json
            ->where('title', 'Ohm\'s law')
            ->where('folder', 'Course/Lesson 1')
            ->has('question_ids', 2)
            ->where('fence', fn (string $fence) => str_starts_with($fence, "```exercise\nref: "))
            ->etc());

        $exercise = $user->exercises()->sole();
        [$volts, $part] = array_column($exercise->questions, 'id');
        $this->assertSame(50, $exercise->rules()['pass']);
        $this->assertNotNull($made);

        UserServer::actingAs($user)->tool(UpdateExercise::class, [
            'ref_id' => $exercise->ref_id,
            'add' => [['kind' => 'truefalse', 'prompt' => 'An LED needs a resistor.', 'answer' => true]],
            'after' => $volts,
            'move' => [['id' => $part, 'after' => null]],
            'replace' => [['id' => $volts, 'kind' => 'number', 'prompt' => '3 A through 5 Ω?', 'answer' => 15, 'unit' => 'V']],
            'settings' => ['reveal' => 'end'],
        ])->assertOk();

        $exercise->refresh();
        $this->assertSame(['Which part lights?', '3 A through 5 Ω?', 'An LED needs a resistor.'], array_column($exercise->questions, 'prompt'));
        $this->assertSame(['pass' => 50, 'attempts' => null, 'reveal' => 'end', 'choose' => false, 'draw' => null, 'draw_even' => false, 'shuffle' => false, 'shuffle_options' => false, 'minutes' => null, 'opens_at' => null, 'closes_at' => null], $exercise->rules());

        UserServer::actingAs($user)->tool(UpdateExercise::class, ['ref_id' => $exercise->ref_id, 'delete' => [$part]])->assertOk();
        UserServer::actingAs($user)->tool(GetExercise::class, ['ref_id' => $exercise->ref_id])
            ->assertStructuredContent(fn (AssertableJson $json) => $json
                ->where('answers_included', true)
                ->has('questions', 2)
                ->where('questions.0.answer', 15)
                ->where('total_points', 2)
                ->etc());

        UserServer::actingAs($user)->tool(ListExercises::class, ['folder' => 'Course/Lesson 1'])
            ->assertStructuredContent(fn (AssertableJson $json) => $json->has('exercises', 1)->where('exercises.0.questions', 2)->etc());
        UserServer::actingAs($user)->tool(DeleteExercise::class, ['ref_id' => $exercise->ref_id])->assertOk();
        $this->assertSame(0, $user->exercises()->count());
    }

    public function test_a_question_written_wrong_is_refused_by_number_and_nothing_is_kept()
    {
        $user = User::factory()->create();

        UserServer::actingAs($user)->tool(CreateExercise::class, [
            'title' => 'Broken',
            'questions' => [self::QUESTIONS[0], ['kind' => 'choice', 'prompt' => 'Which?', 'options' => [['text' => 'A'], ['text' => 'B']]]],
        ])->assertHasErrors(['Question 2: a "choice" has one right option']);

        $this->assertSame(0, $user->exercises()->count());
    }

    public function test_a_projects_viewer_reads_it_without_answers_and_not_its_results()
    {
        $teacher = User::factory()->create();
        $student = User::factory()->create();
        $project = Project::factory()->create(['name' => 'Mechatronics']);
        $project->members()->attach($teacher, ['role' => Project::OWNER]);
        $project->members()->attach($student, ['role' => Project::VIEWER]);

        UserServer::actingAs($teacher)->tool(CreateExercise::class, ['title' => 'Lesson 1', 'questions' => self::QUESTIONS, 'project' => 'Mechatronics'])->assertOk();
        $exercise = $project->exercises()->sole();

        UserServer::actingAs($student)->tool(GetExercise::class, ['ref_id' => $exercise->ref_id, 'project' => 'Mechatronics'])
            ->assertStructuredContent(fn (AssertableJson $json) => $json
                ->where('answers_included', false)
                ->where('questions.1.options', ['LED', 'Resistor'])
                ->missing('questions.0.answer')
                ->missing('questions.0.why')
                ->etc());
        UserServer::actingAs($student)->tool(GetExerciseResults::class, ['ref_id' => $exercise->ref_id, 'project' => 'Mechatronics'])
            ->assertHasErrors(['Only the exercise\'s owners and editors']);
        UserServer::actingAs($student)->tool(UpdateExercise::class, ['ref_id' => $exercise->ref_id, 'project' => 'Mechatronics', 'title' => 'Mine'])
            ->assertHasErrors();

        UserServer::actingAs($teacher)->tool(GetExerciseResults::class, ['ref_id' => $exercise->ref_id, 'project' => 'Mechatronics'])
            ->assertStructuredContent(fn (AssertableJson $json) => $json->where('people', [])->has('questions', 2)->etc());
    }

    public function test_a_key_with_its_parts_chosen_reaches_exercises_only_when_given_them()
    {
        $this->assertSame(['part' => 'exercises', 'changes' => false], Scopes::of(GetExerciseResults::class));
        $this->assertSame(['part' => 'exercises', 'changes' => true], Scopes::of(UpdateExercise::class));
    }
}
