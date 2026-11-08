<?php

namespace Tests\Feature;

use App\Jobs\RegradeExercise;
use App\Models\Exercise\Exercise;
use App\Models\Exercise\ExerciseAttempt;
use App\Models\Project;
use App\Models\User;
use App\Support\Exercise\Attempts;
use App\Support\Exercise\Doing;
use App\Support\Exercise\Questions;
use App\Support\Exercise\Regrade;
use App\Support\Exercise\Results;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Queue;
use Tests\TestCase;

/**
 * Tries marked again after their writer fixes an answer or a question's points
 * (#138): a preview that is what is then done, what was answered never
 * touched, each try keeping what it was, who regraded it and when, and undone
 * exactly. Only for its owners and editors; a big one on the queue.
 */
class ExerciseRegradeTest extends TestCase
{
    use RefreshDatabase;

    /** Worth 3: the key says B, which is wrong; the number is right. */
    private const QUESTIONS = [
        ['id' => 'q-pick', 'kind' => 'choice', 'prompt' => 'Which limits current?', 'points' => 2, 'options' => [
            ['id' => 'o-res', 'text' => 'A resistor'],
            ['id' => 'o-led', 'text' => 'An LED', 'right' => true],
        ]],
        ['id' => 'q-volts', 'kind' => 'number', 'prompt' => '2 A through 5 Ω?', 'answer' => 10],
    ];

    protected function setUp(): void
    {
        parent::setUp();

        $this->withoutVite();
    }

    /** @param  list<array<string, mixed>>  $questions */
    private function exercise(User|Project $owner, array $questions = self::QUESTIONS, array $settings = []): Exercise
    {
        $exercise = (new Exercise(['title' => 'Current']))->ownedBy($owner, $owner instanceof User ? $owner : User::factory()->create());
        $exercise->questions = Questions::clean($questions);
        $exercise->settings = $settings;
        $exercise->save();

        return $exercise;
    }

    private function handedIn(Exercise $exercise, User $who, array $answers): ExerciseAttempt
    {
        $attempt = Attempts::start($exercise, $who);
        $attempt->answers = $answers;
        $attempt->save();
        Attempts::finish($attempt, $exercise);

        return $attempt->refresh();
    }

    /** The answer key fixed: the resistor is right. */
    private function fixKey(Exercise $exercise): void
    {
        $questions = $exercise->questions;
        $questions[0]['options'][0]['right'] = true;
        $questions[0]['options'][1]['right'] = false;
        $exercise->questions = Questions::clean($questions);
        $exercise->save();
    }

    /** @return array<string, mixed> each column, and the marks as they are kept */
    private function kept(ExerciseAttempt $attempt): array
    {
        $attempt->refresh();

        return [...$attempt->only(['score', 'total', 'percent', 'passed', 'answers']), 'finished_at' => $attempt->finished_at->toIso8601String(), 'marks' => $attempt->questionMarks()];
    }

    public function test_the_preview_is_what_is_then_done_and_answers_are_never_touched()
    {
        $owner = User::factory()->create();
        $exercise = $this->exercise($owner);
        $resistor = $this->handedIn($exercise, User::factory()->create(['name' => 'Anan']), ['q-pick' => 'o-res', 'q-volts' => '10']);
        $led = $this->handedIn($exercise, User::factory()->create(['name' => 'Bua']), ['q-pick' => 'o-led', 'q-volts' => '10']);
        $neither = $this->handedIn($exercise, User::factory()->create(['name' => 'Chai']), ['q-volts' => '9']);
        $answersBefore = [$resistor->answers, $led->answers, $neither->answers];

        $this->assertSame([1, 33], [$resistor->score, $resistor->percent]);
        $this->assertSame([3, 100], [$led->score, $led->percent]);

        $this->fixKey($exercise);

        $preview = $this->actingAs($owner)->getJson(route('exercises.regrade.preview', $exercise))->assertOk()->json();
        $this->assertSame(3, $preview['attempts']);
        $this->assertSame(2, $preview['changes']);
        $this->assertSame([1, 1], [$preview['up'], $preview['down']]);
        // 1 + 3 + 0 = 4, then 3 + 1 + 0 = 4: the same on average, the two swapped
        $this->assertSame([1.33, 1.33], [$preview['from'], $preview['to']]);
        $this->assertSame([44.33, 44.33], [$preview['percent_from'], $preview['percent_to']]);
        $this->assertSame([1, 1], [$preview['passed_from'], $preview['passed_to']]);
        $this->assertSame(['Anan', 'Bua'], array_column($preview['tries'], 'name'));
        $this->assertSame(['score' => 3, 'total' => 3, 'percent' => 100, 'passed' => true], $preview['tries'][0]['to']);

        $done = $this->actingAs($owner)->postJson(route('exercises.regrade.store', $exercise), ['key' => $preview['key']])->assertOk()->json('done');
        $this->assertSame(array_diff_key($preview, ['key' => 1]), array_diff_key($done, ['key' => 1, 'run' => 1]));

        // What the preview said, each try
        $this->assertSame([3, 3, 100, true], array_values($resistor->refresh()->only(['score', 'total', 'percent', 'passed'])));
        $this->assertSame([1, 3, 33, false], array_values($led->refresh()->only(['score', 'total', 'percent', 'passed'])));
        $this->assertSame([0, 3, 0, false], array_values($neither->refresh()->only(['score', 'total', 'percent', 'passed'])));
        $this->assertSame($answersBefore, [$resistor->answers, $led->answers, $neither->answers]);
        $this->assertNull($neither->regraded());

        // Who and when, and what it was
        $record = $resistor->regraded();
        $this->assertSame($owner->name, $record['by_name']);
        $this->assertSame(['score' => 1, 'total' => 3, 'percent' => 33, 'passed' => false], array_diff_key($record['was'], ['marks' => 1]));

        // Nothing left to do: a second look says so
        $this->assertSame(0, Regrade::preview($exercise)['changes']);
    }

    public function test_undone_every_try_goes_back_exactly_and_the_regrade_is_kept_as_undone()
    {
        $owner = User::factory()->create();
        $exercise = $this->exercise($owner);
        $tries = [
            $this->handedIn($exercise, User::factory()->create(), ['q-pick' => 'o-res', 'q-volts' => '10']),
            $this->handedIn($exercise, User::factory()->create(), ['q-pick' => 'o-led', 'q-volts' => '10.0']),
        ];
        $before = array_map($this->kept(...), $tries);

        $this->fixKey($exercise);
        $run = Regrade::apply($exercise, $owner, Regrade::preview($exercise)['key'])['run'];
        $this->assertNotSame($before, array_map($this->kept(...), $tries));

        $this->actingAs($owner)->deleteJson(route('exercises.regrades.destroy', [$exercise, $run]))->assertOk()
            ->assertJsonPath('undone', 2)
            ->assertJsonPath('record.runs.0.undone_by', $owner->name)
            ->assertJsonPath('record.runs.0.can_undo', false);

        $this->assertSame($before, array_map($this->kept(...), $tries));
        $this->assertNull($tries[0]->refresh()->regraded());
        $this->assertArrayNotHasKey('regraded_at', $tries[0]->shown());
        $this->assertCount(1, $tries[0]->regrades());

        // Undone once is undone
        $this->actingAs($owner)->deleteJson(route('exercises.regrades.destroy', [$exercise, $run]))->assertStatus(409);
    }

    public function test_a_second_regrade_keeps_the_history_and_they_are_undone_latest_first()
    {
        $owner = User::factory()->create();
        $exercise = $this->exercise($owner);
        $try = $this->handedIn($exercise, User::factory()->create(), ['q-pick' => 'o-res', 'q-volts' => '10']);
        $original = $this->kept($try);

        $this->fixKey($exercise);
        $first = Regrade::apply($exercise, $owner, Regrade::preview($exercise)['key'])['run'];
        $afterFirst = $this->kept($try);

        // The number made worth 3
        $questions = $exercise->refresh()->questions;
        $questions[1]['points'] = 3;
        $exercise->questions = $questions;
        $exercise->save();
        $second = Regrade::apply($exercise, $owner, Regrade::preview($exercise)['key'])['run'];

        $this->assertSame([5, 5, 100], array_values($try->refresh()->only(['score', 'total', 'percent'])));
        $this->assertSame([$first, $second], array_column($try->regrades(), 'run'));

        $record = $this->actingAs($owner)->getJson(route('exercises.regrades.index', $exercise))->assertOk()->json();
        $this->assertSame([$second, $first], array_column($record['runs'], 'run'));
        $this->assertSame([true, false], array_column($record['runs'], 'can_undo'));
        $this->assertSame(['score' => 3, 'total' => 3, 'percent' => 100], $record['runs'][0]['tries'][0]['from']);

        $this->actingAs($owner)->deleteJson(route('exercises.regrades.destroy', [$exercise, $first]))->assertStatus(409)
            ->assertJsonPath('message', 'Undo the later regrade first.');

        Regrade::undo($exercise, $owner, $second);
        $this->assertSame($afterFirst, $this->kept($try));
        Regrade::undo($exercise, $owner, $first);
        $this->assertSame($original, $this->kept($try));
        $this->assertCount(2, $try->refresh()->regrades());
    }

    public function test_only_its_owners_and_editors_may_regrade()
    {
        $project = Project::factory()->create();
        $editor = User::factory()->create();
        $viewer = User::factory()->create();
        $project->members()->attach($editor, ['role' => Project::EDITOR]);
        $project->members()->attach($viewer, ['role' => Project::VIEWER]);
        $exercise = $this->exercise($project);
        $this->handedIn($exercise, $viewer, ['q-pick' => 'o-res']);
        $this->fixKey($exercise);
        $key = Regrade::preview($exercise)['key'];
        $stranger = User::factory()->create();

        foreach ([$viewer, $stranger] as $who) {
            $this->actingAs($who)->getJson(route('exercises.regrade.preview', $exercise))->assertForbidden();
            $this->actingAs($who)->postJson(route('exercises.regrade.store', $exercise), ['key' => $key])->assertForbidden();
            $this->actingAs($who)->getJson(route('exercises.regrades.index', $exercise))->assertForbidden();
        }

        $this->assertNull(ExerciseAttempt::query()->sole()->regraded());

        $run = $this->actingAs($editor)->postJson(route('exercises.regrade.store', $exercise), ['key' => $key])->assertOk()->json('done.run');
        $this->actingAs($viewer)->deleteJson(route('exercises.regrades.destroy', [$exercise, $run]))->assertForbidden();
        $this->assertNotNull(ExerciseAttempt::query()->sole()->regraded());
    }

    public function test_a_taker_sees_their_new_score_and_that_it_was_regraded()
    {
        $owner = User::factory()->create();
        $student = User::factory()->create();
        $exercise = $this->exercise($owner);
        $exercise->forceFill(['share_token' => 'shared-token-for-a-test-of-regrades'])->save();
        $this->handedIn($exercise, $student, ['q-pick' => 'o-res', 'q-volts' => '10']);
        $this->fixKey($exercise);
        Regrade::apply($exercise, $owner, Regrade::preview($exercise)['key']);

        $mine = Doing::mine($exercise, $student);
        $this->assertSame(3, $mine['best']['score']);
        $this->assertSame(100, $mine['best']['percent']);
        $this->assertArrayHasKey('regraded_at', $mine['best']);
        $this->assertArrayHasKey('regraded_at', $mine['attempts'][0]);

        // Its owners see what it was
        $results = Results::of($exercise);
        $this->assertSame(33, $results['people'][0]['was']['percent']);
        $this->assertSame(['q-pick' => true, 'q-volts' => true], $results['people'][0]['marks']);
        $this->assertStringContainsString(',3,3,100,100,yes,', Results::csv($exercise));
    }

    public function test_a_try_with_changing_values_is_regraded_against_its_own()
    {
        $owner = User::factory()->create();
        $question = [
            'id' => 'q-times', 'kind' => 'number', 'prompt' => '{{a}} times ten?',
            'vars' => ['a' => ['from' => 10, 'to' => 99]], 'answer' => 'a * 10',
        ];
        $exercise = $this->exercise($owner, [$question]);
        $people = [User::factory()->create(), User::factory()->create()];
        $tries = [];

        // Each answers twenty times their own value: wrong, for now
        foreach ($people as $who) {
            $attempt = Attempts::start($exercise, $who);
            $attempt->answers = ['q-times' => (string) ((float) $attempt->drawn['q-times']['a'] * 20)];
            $attempt->save();
            Attempts::finish($attempt, $exercise);
            $tries[] = $attempt->refresh();
        }

        $this->assertNotSame($tries[0]->drawn['q-times']['a'], $tries[1]->drawn['q-times']['a']);
        $this->assertSame([0, 0], [$tries[0]->score, $tries[1]->score]);

        // The formula fixed: right, each by its own value
        $exercise->questions = Questions::clean([[...$question, 'answer' => 'a * 20']]);
        $exercise->save();
        $preview = Regrade::preview($exercise);
        $this->assertSame(2, $preview['changes']);
        Regrade::apply($exercise, $owner, $preview['key']);
        $this->assertSame([1, 1], [$tries[0]->refresh()->score, $tries[1]->refresh()->score]);

        // Its values renamed: none of theirs suit it, so each keeps its mark
        $exercise->questions = Questions::clean([[...$question, 'vars' => ['b' => ['from' => 10, 'to' => 99]], 'prompt' => '{{b}} times ten?', 'answer' => 'b * 30']]);
        $exercise->save();
        $preview = Regrade::preview($exercise);
        $this->assertSame(0, $preview['changes']);
        $this->assertSame(2, $preview['kept']);
    }

    public function test_questions_taken_away_or_added_since_and_one_being_written()
    {
        $owner = User::factory()->create();
        $exercise = $this->exercise($owner);
        $try = $this->handedIn($exercise, User::factory()->create(), ['q-pick' => 'o-led', 'q-volts' => '9']);
        $this->assertSame([2, 3, 66], [$try->score, $try->total, $try->percent]);

        // The number taken away, and a question added: 2 of 2 for that try
        $exercise->questions = Questions::clean([self::QUESTIONS[0], ['id' => 'q-new', 'kind' => 'truefalse', 'prompt' => 'New?', 'answer' => true]]);
        $exercise->save();
        Regrade::apply($exercise, $owner, Regrade::preview($exercise)['key']);
        $this->assertSame([2, 2, 100], array_values($try->refresh()->only(['score', 'total', 'percent'])));
        $this->assertSame(['q-pick'], array_keys($try->questionMarks()));

        // A question the try had, being written again: wait for it
        $exercise->questions = Questions::clean([['id' => 'q-pick', 'kind' => 'choice', 'prompt' => '', 'options' => []]], drafts: true);
        $exercise->save();
        $preview = $this->actingAs($owner)->getJson(route('exercises.regrade.preview', $exercise))->assertOk()->json();
        $this->assertSame('Question 1 is still being written. Finish it or take it away, then regrade.', $preview['blocked']);
        $this->actingAs($owner)->postJson(route('exercises.regrade.store', $exercise), ['key' => $preview['key']])->assertStatus(409);
    }

    public function test_a_change_after_the_preview_is_refused_and_only_one_runs_at_a_time()
    {
        $owner = User::factory()->create();
        $exercise = $this->exercise($owner);
        $this->handedIn($exercise, User::factory()->create(), ['q-pick' => 'o-res']);
        $this->fixKey($exercise);
        $key = Regrade::preview($exercise)['key'];

        // Someone else hands one in meanwhile
        $this->handedIn($exercise, User::factory()->create(), ['q-pick' => 'o-res']);
        $this->actingAs($owner)->postJson(route('exercises.regrade.store', $exercise), ['key' => $key])->assertStatus(409)
            ->assertJsonPath('message', 'Something changed since the preview: look at it again.');
        $this->assertNull(ExerciseAttempt::query()->first()->regraded());

        Cache::add(Regrade::runningKey($exercise), ['by' => 'Someone'], 60);
        $this->actingAs($owner)->postJson(route('exercises.regrade.store', $exercise), ['key' => Regrade::preview($exercise)['key']])->assertStatus(409)
            ->assertJsonPath('message', 'A regrade of this exercise is already running.');
    }

    public function test_many_tries_go_to_the_queue_and_say_when_it_is_done_or_why_not()
    {
        Queue::fake();
        $owner = User::factory()->create();
        $exercise = $this->exercise($owner);
        $student = User::factory()->create();

        $rows = [];
        for ($i = 0; $i <= Regrade::INLINE; $i++) {
            $rows[] = [
                'exercise_id' => $exercise->id, 'user_id' => $student->id, 'answers' => json_encode(['q-pick' => 'o-res']),
                'marks' => json_encode(['q-pick' => ['right' => false, 'points' => 0], 'q-volts' => ['right' => false, 'points' => 0]]),
                'seed' => $i + 1, 'score' => 0, 'total' => 3, 'percent' => 0, 'passed' => false, 'started_at' => now(), 'finished_at' => now(),
            ];
        }
        ExerciseAttempt::query()->insert($rows);
        $this->fixKey($exercise);
        $preview = Regrade::preview($exercise);
        $this->assertSame([201, 201, true], [$preview['attempts'], $preview['changes'], $preview['queued']]);

        $this->actingAs($owner)->postJson(route('exercises.regrade.store', $exercise), ['key' => $preview['key']])->assertStatus(202)
            ->assertJsonPath('queued', true)
            ->assertJsonPath('record.running.by', $owner->name);
        Queue::assertPushed(RegradeExercise::class, fn (RegradeExercise $job) => $job->exercise === $exercise->id && $job->key === $preview['key']);
        $this->assertNull(ExerciseAttempt::query()->first()->regraded());

        // The worker does it
        (new RegradeExercise($exercise->id, $owner->id, $preview['key']))->handle();
        $this->assertSame(201, ExerciseAttempt::query()->where('score', 2)->count());
        $this->actingAs($owner)->getJson(route('exercises.regrades.index', $exercise))->assertOk()
            ->assertJsonPath('running', null)
            ->assertJsonPath('runs.0.changed', 201);

        // Refused on the queue: said where Results look
        (new RegradeExercise($exercise->id, $owner->id, $preview['key']))->handle();
        $this->assertSame('Something changed since the preview: look at it again.', Regrade::record($exercise)['problem']);
    }

    public function test_a_regrade_kept_on_a_try_breaks_nothing_that_reads_its_marks()
    {
        $owner = User::factory()->create();
        $exercise = $this->exercise($owner, [...self::QUESTIONS, ['id' => 'q-half', 'kind' => 'number', 'prompt' => 'Ten?', 'answer' => 10, 'partial' => ['bands' => [['within' => 1, 'share' => 50]]]]]);
        $student = User::factory()->create();
        $this->handedIn($exercise, $student, ['q-pick' => 'o-res', 'q-volts' => '10', 'q-half' => '10.5']);
        $this->fixKey($exercise);
        Regrade::apply($exercise, $owner, Regrade::preview($exercise)['key']);

        $try = ExerciseAttempt::query()->sole();
        $this->assertSame(3.5, $try->earned());
        $this->assertSame(87, $try->percent);
        $this->actingAs($owner)->getJson(route('exercises.results', $exercise))->assertOk()->assertJsonPath('people.0.best.score', 3.5);
        $this->actingAs($owner)->get(route('exercises.results.csv', $exercise))->assertOk();
        $this->actingAs($student)->getJson(route('exercises.doing', $exercise))->assertForbidden();
        $this->assertSame(3.5, Doing::mine($exercise, $student)['best']['score']);
    }
}
