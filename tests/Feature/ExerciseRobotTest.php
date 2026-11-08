<?php

namespace Tests\Feature;

use App\Jobs\GradeRobotTry;
use App\Models\Exercise\Exercise;
use App\Models\Exercise\ExerciseAttempt;
use App\Models\User;
use App\Support\Exercise\Attempts;
use App\Support\Exercise\ExerciseProblem;
use App\Support\Exercise\Questions;
use App\Support\Exercise\RobotQuestion;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\Client\Request;
use Illuminate\Http\JsonResponse;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Http;
use Illuminate\Testing\TestResponse;
use Inertia\Testing\AssertableInertia as Assert;
use Tests\TestCase;

/**
 * Robot challenges as questions (#165): which challenge, and what of it a
 * question changes; a program handed in kept as a try and run on the server
 * -- by the app's own browser opening the grading page with a single-use
 * token -- never judged by the doer's page; the best try what the question
 * comes to, and a share of its points with part marks on; one judged after
 * the exercise was handed in marked again with it.
 */
class ExerciseRobotTest extends TestCase
{
    use RefreshDatabase;

    private const STOP = [
        'id' => 'q-stop', 'kind' => 'robot', 'points' => 4,
        'prompt' => 'Park the car by the wall.',
        'challenge' => ['from' => 'stop', 'title' => 'Park by the wall', 'within' => 3, 'seconds' => 20],
    ];

    private const BLOCKS = ['blocks' => ['languageVersion' => 0, 'blocks' => [['type' => 'robot_start', 'id' => 'a']]]];

    protected function setUp(): void
    {
        parent::setUp();

        $this->withoutVite();
        // On the queue, as it runs: each program waits for work()
        config(['queue.default' => 'database']);
    }

    /**
     * @param  list<array<string, mixed>>  $questions
     * @param  array<string, mixed>  $settings
     */
    private function exercise(User $owner, array $questions, array $settings = []): Exercise
    {
        $exercise = (new Exercise(['title' => 'Robots']))->ownedBy($owner, $owner);
        $exercise->questions = Questions::clean($questions);
        $exercise->settings = $settings;
        $exercise->save();

        return $exercise;
    }

    /**
     * The server's browser, saying what came of each program it runs.
     *
     * @param  array<string, mixed>  ...$outcomes
     */
    private function browserSays(array ...$outcomes): void
    {
        Http::fake(['chrome:3000/run' => Http::sequence(array_map(
            fn (array $outcome) => Http::response(['result' => json_encode($outcome)]),
            $outcomes,
        ))]);
    }

    /** @return TestResponse<JsonResponse> */
    private function handIn(User $who, Exercise $exercise, int $attempt): TestResponse
    {
        return $this->actingAs($who)->putJson(
            "/exercises/{$exercise->ref_id}/attempts/{$attempt}/answers/q-stop",
            ['answer' => self::BLOCKS],
        );
    }

    public function test_a_question_names_a_challenge_and_what_of_it_changes(): void
    {
        $kept = Questions::clean([self::STOP])[0];

        $this->assertSame(['from' => 'stop', 'title' => 'Park by the wall', 'seconds' => 20, 'within' => 3], $kept['challenge']);
        $this->assertSame(
            ['from' => 'lap'],
            Questions::clean([[...self::STOP, 'challenge' => ['from' => 'lap', 'within' => 3]]])[0]['challenge'],
            'only a stop is "within" so many cm',
        );

        foreach ([
            [...self::STOP, 'challenge' => ['from' => 'fly']],
            [...self::STOP, 'vars' => ['V' => ['from' => 1, 'to' => 5]]],
        ] as $wrong) {
            try {
                Questions::clean([$wrong]);
                $this->fail('kept: '.json_encode($wrong));
            } catch (ExerciseProblem) {
                $this->addToAssertionCount(1);
            }
        }

        // Written as a draft, kept as near as it goes
        $draft = Questions::clean([[...self::STOP, 'prompt' => '', 'challenge' => ['from' => 'stack']]], drafts: true)[0];
        $this->assertSame(['from' => 'stack'], $draft['challenge']);
    }

    public function test_it_is_shown_without_a_right_answer_and_its_mark_changes_only_with_it(): void
    {
        $question = Questions::clean([self::STOP])[0];
        $shown = Questions::shown($question, 1, false);

        $this->assertSame($question['challenge'], $shown['challenge']);
        $this->assertNull(Questions::rightAnswer($question));
        $this->assertStringContainsString('Park by the wall', Questions::answerWords($question));
        $this->assertNotSame(
            Questions::asked($question),
            Questions::asked([...$question, 'challenge' => [...$question['challenge'], 'within' => 4]]),
        );
    }

    public function test_a_program_handed_in_is_run_on_the_server_and_its_best_try_is_what_it_comes_to(): void
    {
        $owner = User::factory()->create();
        $exercise = $this->exercise($owner, [self::STOP]);
        $attempt = Attempts::start($exercise, $owner);
        $this->browserSays(
            ['passed' => false, 'score' => 0.4, 'story' => 'It touched the wall at 6.2 s.', 'at' => 6.2],
            ['passed' => true, 'score' => 1, 'story' => 'Stopped 2.1 cm from the wall at 7.0 s.', 'at' => 7.0],
        );

        $this->handIn($owner, $exercise, $attempt->id)
            ->assertOk()
            ->assertJsonPath('tries.0.checking', true)
            ->assertJsonMissingPath('tries.0.blocks');

        // One at a time: the next waits for what came of this one
        $this->handIn($owner, $exercise, $attempt->id)->assertStatus(422);

        $this->work();

        $this->actingAs($owner)
            ->getJson("/exercises/{$exercise->ref_id}/attempts/{$attempt->id}/answers/q-stop/tries")
            ->assertOk()
            ->assertJsonPath('tries.0.checking', false)
            ->assertJsonPath('tries.0.outcome.passed', false)
            ->assertJsonPath('tries.0.outcome.story', 'It touched the wall at 6.2 s.');

        // The browser was sent to the grading page with a token, spent once it was read
        Http::assertSent(fn (Request $request) => str_ends_with($request->url(), '/run')
            && preg_match('#/robots/grade/[A-Za-z0-9]{40}$#', (string) $request['url']));

        $this->handIn($owner, $exercise, $attempt->id)->assertOk();
        $this->work();

        $done = Attempts::finish($attempt->refresh(), $exercise);

        $this->assertTrue($done['marks']['q-stop']['right']);
        $this->assertSame(4, $done['marks']['q-stop']['points']);
        $this->assertSame(100, $attempt->refresh()->percent);
    }

    public function test_part_marks_are_a_share_of_its_points_by_how_far_its_best_try_got(): void
    {
        $owner = User::factory()->create();
        $exercise = $this->exercise($owner, [[...self::STOP, 'partial' => true]]);
        $attempt = Attempts::start($exercise, $owner);
        $this->browserSays(['passed' => false, 'score' => 0.5, 'story' => 'It never stopped.', 'at' => 20]);

        $this->handIn($owner, $exercise, $attempt->id)->assertOk();
        $this->work();

        $done = Attempts::finish($attempt->refresh(), $exercise);

        $this->assertFalse($done['marks']['q-stop']['right']);
        $this->assertEquals(2, $done['marks']['q-stop']['points']);
    }

    public function test_one_judged_after_the_exercise_was_handed_in_marks_it_again(): void
    {
        $owner = User::factory()->create();
        $exercise = $this->exercise($owner, [self::STOP]);
        $attempt = Attempts::start($exercise, $owner);
        $this->browserSays(['passed' => true, 'score' => 1, 'story' => 'Stopped 1.0 cm from the wall at 5.0 s.', 'at' => 5]);

        $this->handIn($owner, $exercise, $attempt->id)->assertOk();
        Attempts::finish($attempt->refresh(), $exercise);
        $this->assertSame(0, $attempt->refresh()->percent, 'not judged yet');

        $this->work();

        $attempt->refresh();
        $this->assertSame(100, $attempt->percent);
        $this->assertTrue($attempt->passed);
        $this->assertTrue($attempt->marks['q-stop']['right']);
    }

    public function test_a_program_the_browser_couldnt_run_counts_for_nothing_and_can_be_handed_in_again(): void
    {
        $owner = User::factory()->create();
        $exercise = $this->exercise($owner, [self::STOP]);
        $attempt = Attempts::start($exercise, $owner);
        Http::fake(['chrome:3000/run' => Http::response(['error' => "the page wasn't done in 120 s"], 504)]);

        $this->handIn($owner, $exercise, $attempt->id)->assertOk();

        // Asked again a little later, twice, then given up on
        $this->work();
        $this->travel(21)->seconds();
        $this->work();
        $this->assertTrue($attempt->refresh()->answers['q-stop']['tries'][0]['checking'], 'still waiting between tries');
        $this->travel(61)->seconds();
        $this->work();

        $try = $attempt->refresh()->answers['q-stop']['tries'][0];
        $this->assertFalse($try['checking']);
        $this->assertTrue($try['outcome']['failed']);
        $this->assertStringContainsString('Hand it in again', $try['outcome']['story']);
        $this->assertNull(RobotQuestion::best($attempt->answers['q-stop']));

        $this->handIn($owner, $exercise, $attempt->id)->assertOk();
    }

    public function test_a_program_never_run_is_given_up_on_rather_than_left_running(): void
    {
        $owner = User::factory()->create();
        $exercise = $this->exercise($owner, [self::STOP]);
        $attempt = Attempts::start($exercise, $owner);
        $attempt->answers = ['q-stop' => ['tries' => [[
            'blocks' => self::BLOCKS['blocks'], 'at' => now()->subMinutes(RobotQuestion::MOST_WAIT + 1)->toIso8601String(), 'checking' => true, 'outcome' => null,
        ]]]];
        $attempt->save();

        $this->actingAs($owner)
            ->getJson("/exercises/{$exercise->ref_id}/attempts/{$attempt->id}/answers/q-stop/tries")
            ->assertOk()
            ->assertJsonPath('tries.0.checking', false)
            ->assertJsonPath('tries.0.outcome.failed', true);

        // ...and the browser reached on the built app, nothing to compile
        Http::fake(['chrome:3000/run' => Http::response(['result' => json_encode(['passed' => true, 'score' => 1, 'story' => 'Stopped.', 'at' => 1])])]);
        $this->handIn($owner, $exercise, $attempt->id)->assertOk();
        $this->work();
        Http::assertSent(fn (Request $request) => str_starts_with((string) $request['url'], 'http://web.:8080/robots/grade/'));
    }

    public function test_the_grading_page_opens_once_by_its_token(): void
    {
        Cache::put(GradeRobotTry::KEY.str_repeat('a', 40), ['challenge' => ['from' => 'stop'], 'blocks' => self::BLOCKS['blocks']], 60);

        $this->get('/robots/grade/'.str_repeat('a', 40))
            ->assertOk()
            ->assertInertia(fn (Assert $page) => $page->component('robots/Grade')
                ->where('challenge.from', 'stop')
                ->has('blocks.blocks', 1));

        $this->get('/robots/grade/'.str_repeat('a', 40))->assertNotFound();
        $this->get('/robots/grade/'.str_repeat('b', 40))->assertNotFound();
    }

    public function test_only_programs_are_taken_and_only_so_many(): void
    {
        $owner = User::factory()->create();
        $exercise = $this->exercise($owner, [self::STOP]);
        $attempt = Attempts::start($exercise, $owner);

        $this->actingAs($owner)->putJson(
            "/exercises/{$exercise->ref_id}/attempts/{$attempt->id}/answers/q-stop",
            ['answer' => ['tries' => [['blocks' => [], 'outcome' => ['passed' => true, 'score' => 1, 'story' => '', 'at' => 0]]]]],
        )->assertStatus(422);

        $attempt->answers = ['q-stop' => ['tries' => array_fill(0, RobotQuestion::MOST_TRIES, [
            'blocks' => [], 'at' => '', 'checking' => false, 'outcome' => null,
        ])]];
        $attempt->save();

        $this->handIn($owner, $exercise, $attempt->id)->assertStatus(422);
        $this->assertFalse(ExerciseAttempt::query()->find($attempt->id)->finished());
    }
}
