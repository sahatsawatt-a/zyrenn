<?php

namespace Tests\Feature;

use App\Models\Drive\DriveFile;
use App\Models\Exercise\Exercise;
use App\Models\Exercise\ExerciseAttempt;
use App\Models\Exercise\ExerciseFolder;
use App\Models\Note\Note;
use App\Models\Project;
use App\Models\User;
use App\Support\Exercise\Attempts;
use App\Support\Exercise\Doing;
use App\Support\Exercise\Guest;
use App\Support\Exercise\Questions;
use App\Support\Exercise\Results;
use App\Support\Exercise\Settings;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Str;
use Illuminate\Testing\TestResponse;
use Inertia\Testing\AssertableInertia as Assert;
use Tests\TestCase;
use ZipArchive;

/**
 * Exercises: kept by a person or a project in folders, changed by those who
 * may, done by anyone who may see one -- each answer checked on the server,
 * the right answers sent only with a mark, tries kept and limited -- and
 * shown in a note, on paper, in an export and through a public link.
 */
class ExerciseTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();

        $this->withoutVite();
    }

    /** An exercise of three questions, one point each. */
    private function exercise(User|Project $owner, array $settings = []): Exercise
    {
        $exercise = (new Exercise(['title' => 'Ohm\'s law', 'intro' => 'Use $V = IR$.']))
            ->ownedBy($owner, $owner instanceof User ? $owner : User::factory()->create());
        $exercise->questions = Questions::clean([
            ['id' => 'q-volts', 'kind' => 'number', 'prompt' => '2 A through 5 Ω: how many volts?', 'answer' => 10, 'unit' => 'V', 'why' => '2 × 5 = 10.'],
            ['id' => 'q-law', 'kind' => 'text', 'prompt' => 'Whose law?', 'accepted' => ["Ohm's law"], 'why' => 'Georg Ohm.'],
            ['id' => 'q-led', 'kind' => 'truefalse', 'prompt' => 'An LED needs a resistor.', 'answer' => true],
        ]);
        $exercise->settings = $settings;
        $exercise->save();

        return $exercise;
    }

    private function start(User $user, Exercise $exercise): int
    {
        return $this->actingAs($user)->postJson(route('exercises.attempts.store', $exercise))->assertOk()->json('attempt.id');
    }

    private function answer(User $user, Exercise $exercise, int $attempt, string $question, mixed $answer): TestResponse
    {
        return $this->actingAs($user)->putJson(route('exercises.attempts.answer', ['exercise' => $exercise, 'attempt' => $attempt, 'question' => $question]), ['answer' => $answer]);
    }

    public function test_the_list_is_kept_in_folders_and_a_new_one_opens_to_be_written()
    {
        $user = User::factory()->create();
        $folder = ExerciseFolder::factory()->for($user)->create(['name' => 'Lesson 1']);
        $this->exercise($user);

        $this->actingAs($user)->get(route('exercises.index'))->assertOk()
            ->assertInertia(fn (Assert $page) => $page->component('exercises/Index')
                ->where('exercises.0.title', 'Ohm\'s law')
                ->where('exercises.0.questions', 3)
                ->where('folders.0.name', 'Lesson 1'));

        $this->actingAs($user)->post(route('exercises.store'), ['folder' => $folder->ref_id])
            ->assertRedirectContains('/exercises/');

        $this->assertSame('New exercise', $folder->exercises()->sole()->title);
    }

    public function test_the_page_doing_it_never_holds_an_answer_but_its_writer_gets_them()
    {
        $owner = User::factory()->create();
        $project = Project::factory()->create();
        $viewer = User::factory()->create();
        $project->members()->attach($owner, ['role' => Project::OWNER]);
        $project->members()->attach($viewer, ['role' => Project::VIEWER]);
        $exercise = $this->exercise($project);

        $seen = $this->actingAs($viewer)->get(route('exercises.show', $exercise))->assertOk();
        $seen->assertInertia(fn (Assert $page) => $page->component('exercises/Show')
            ->where('editable', false)
            ->missing('exercise.questions')
            ->where('doing.key', null)
            ->has('doing.questions', 3));
        $this->assertStringNotContainsString('Georg Ohm', $seen->getContent());
        $doing = (string) json_encode($seen->viewData('page')['props']['doing']);
        $this->assertStringNotContainsString('"accepted"', $doing);
        $this->assertStringNotContainsString('"answer"', $doing);
        $this->assertStringNotContainsString('"right"', $doing);

        $this->actingAs($owner)->get(route('exercises.show', $exercise))->assertOk()
            ->assertInertia(fn (Assert $page) => $page->where('editable', true)
                ->has('exercise.questions', 3)
                ->where('doing.key.q-volts.words', '10 V'));

        // Someone outside the project sees nothing of it
        $this->actingAs(User::factory()->create())->get(route('exercises.show', $exercise))->assertForbidden();
        $this->actingAs(User::factory()->create())->getJson(route('exercises.doing', $exercise))->assertForbidden();
    }

    public function test_only_its_writers_change_it_and_a_question_half_written_is_kept_as_a_draft()
    {
        $project = Project::factory()->create();
        $editor = User::factory()->create();
        $viewer = User::factory()->create();
        $project->members()->attach($editor, ['role' => Project::EDITOR]);
        $project->members()->attach($viewer, ['role' => Project::VIEWER]);
        $exercise = $this->exercise($project);
        $questions = [...$exercise->questions, ['id' => 'q-new', 'kind' => 'choice', 'prompt' => '', 'options' => [['id' => 'o1', 'text' => 'A']]]];

        $this->actingAs($viewer)->patchJson(route('exercises.update', $exercise), ['title' => 'Mine now'])->assertForbidden();

        $saved = $this->actingAs($editor)->patchJson(route('exercises.update', $exercise), [
            'questions' => $questions,
            'settings' => ['pass' => 80, 'reveal' => 'end'],
            'revision' => $exercise->revision,
        ])->assertOk();

        $this->assertSame('it asks nothing: give it a "prompt".', $saved->json('questions.3.draft'));
        $exercise->refresh();
        $this->assertSame(['pass' => 80, 'attempts' => null, 'reveal' => 'end', 'choose' => false, 'draw' => null, 'draw_even' => false, 'shuffle' => false, 'shuffle_options' => false, 'minutes' => null, 'opens_at' => null, 'closes_at' => null], $exercise->rules());
        $this->assertCount(3, $exercise->live());
        $this->assertSame(3, $exercise->total());

        // Saved from an older copy, it is refused with what is there now
        $this->actingAs($editor)->patchJson(route('exercises.update', $exercise), ['title' => 'Old', 'revision' => 0])
            ->assertStatus(409)
            ->assertJsonPath('exercise.settings.pass', 80);
    }

    public function test_answered_one_at_a_time_each_comes_back_marked_with_why_and_the_try_is_scored()
    {
        $user = User::factory()->create();
        $exercise = $this->exercise($user);
        $attempt = $this->start($user, $exercise);

        $this->answer($user, $exercise, $attempt, 'q-volts', '10')->assertOk()
            ->assertJsonPath('right', true)
            ->assertJsonPath('points', 1)
            ->assertJsonPath('solution.words', '10 V')
            ->assertJsonPath('solution.why.content.0.content.0.text', '2 × 5 = 10.');

        $this->answer($user, $exercise, $attempt, 'q-law', 'Kirchhoff')->assertOk()
            ->assertJsonPath('right', false)
            ->assertJsonPath('solution.words', "Ohm's law");

        // Answered is answered: no second go at it once the answer is out
        $this->answer($user, $exercise, $attempt, 'q-law', 'ohms law')->assertStatus(422);
        $this->answer($user, $exercise, $attempt, 'q-led', 'yes')->assertStatus(422);

        $this->actingAs($user)->postJson(route('exercises.attempts.finish', ['exercise' => $exercise, 'attempt' => $attempt]))->assertOk()
            ->assertJsonPath('attempt.score', 1)
            ->assertJsonPath('attempt.percent', 33)
            ->assertJsonPath('attempt.passed', false)
            ->assertJsonPath('marks.q-led.right', false)
            ->assertJsonPath('mine.best.percent', 33);

        $kept = ExerciseAttempt::query()->sole();
        $this->assertNotNull($kept->finished_at);
        $this->assertSame(['q-volts' => '10', 'q-law' => 'Kirchhoff'], $kept->answers);
    }

    public function test_answers_shown_at_the_end_or_never_say_nothing_until_then()
    {
        $user = User::factory()->create();
        $end = $this->exercise($user, ['reveal' => 'end']);
        $never = $this->exercise($user, ['reveal' => 'never']);

        foreach ([$end, $never] as $exercise) {
            $attempt = $this->start($user, $exercise);
            $this->answer($user, $exercise, $attempt, 'q-volts', '9')->assertOk()->assertExactJson(['kept' => true]);
            // Changed before it is handed in
            $this->answer($user, $exercise, $attempt, 'q-volts', '10')->assertOk();
            $finished = $this->actingAs($user)->postJson(route('exercises.attempts.finish', ['exercise' => $exercise, 'attempt' => $attempt]))->assertOk()
                ->assertJsonPath('marks.q-volts.right', true);

            $exercise === $end
                ? $finished->assertJsonPath('marks.q-law.solution.words', "Ohm's law")
                : $finished->assertJsonMissingPath('marks.q-law.solution');
        }
    }

    public function test_where_the_exercise_lets_them_the_one_doing_it_chooses_when_answers_show_as_a_try_starts()
    {
        $user = User::factory()->create();
        // Answers after each question unless they say otherwise
        $exercise = $this->exercise($user, ['reveal' => 'each', 'choose' => true]);
        $this->assertTrue($exercise->rules()['choose']);

        // Chosen at the end: kept, said nothing of, until handed in
        $attempt = $this->actingAs($user)->postJson(route('exercises.attempts.store', $exercise), ['reveal' => 'end'])->assertOk()
            ->assertJsonPath('attempt.reveal', 'end')
            ->json('attempt.id');
        $this->answer($user, $exercise, $attempt, 'q-volts', '9')->assertOk()->assertExactJson(['kept' => true]);
        // Still theirs to change, as it isn't marked yet
        $this->answer($user, $exercise, $attempt, 'q-volts', '10')->assertOk()->assertExactJson(['kept' => true]);
        // Asked again, the same try keeps what was chosen
        $this->actingAs($user)->postJson(route('exercises.attempts.store', $exercise), ['reveal' => 'each'])->assertOk()
            ->assertJsonPath('attempt.id', $attempt)
            ->assertJsonPath('attempt.reveal', 'end');
        $this->actingAs($user)->postJson(route('exercises.attempts.finish', ['exercise' => $exercise, 'attempt' => $attempt]))->assertOk()
            ->assertJsonPath('marks.q-volts.right', true)
            ->assertJsonPath('marks.q-volts.solution.words', '10 V');

        // The next, with nothing said: after each question, as the exercise has it
        $next = $this->actingAs($user)->postJson(route('exercises.attempts.store', $exercise))->assertOk()
            ->assertJsonPath('attempt.reveal', 'each')
            ->json('attempt.id');
        $this->answer($user, $exercise, $next, 'q-volts', '10')->assertOk()
            ->assertJsonPath('right', true)
            ->assertJsonPath('solution.why.type', 'doc');

        // An exam's answers at the end only: what the doer says changes nothing
        $exam = $this->exercise($user, ['reveal' => 'end']);
        $tried = $this->actingAs($user)->postJson(route('exercises.attempts.store', $exam), ['reveal' => 'each'])->assertOk()
            ->assertJsonPath('attempt.reveal', 'end')
            ->json('attempt.id');
        $this->answer($user, $exam, $tried, 'q-volts', '10')->assertOk()->assertExactJson(['kept' => true]);
        $this->assertNull(ExerciseAttempt::find($tried)->choices);

        // Never with answers that never show, and nothing else is taken
        $this->assertFalse($this->exercise($user, ['reveal' => 'never', 'choose' => true])->rules()['choose']);
        $this->actingAs($user)->postJson(route('exercises.attempts.store', $exercise), ['reveal' => 'never'])->assertUnprocessable();
    }

    /** A bank of five questions, one point each, of which each try asks `$draw`. */
    private function bank(User $owner, int $draw): Exercise
    {
        $exercise = (new Exercise(['title' => 'Ohm\'s law bank']))->ownedBy($owner, $owner);
        $exercise->questions = Questions::clean(array_map(fn (int $volts) => [
            'id' => "q-{$volts}", 'kind' => 'number', 'prompt' => "{$volts} V across 1 Ω: how many amps?", 'answer' => $volts, 'why' => 'I = V / R.',
        ], [1, 2, 3, 4, 5]));
        $exercise->settings = ['draw' => $draw, 'reveal' => 'end'];
        $exercise->save();

        return $exercise;
    }

    public function test_a_bank_asks_each_try_only_some_of_its_questions_and_counts_only_those()
    {
        $user = User::factory()->create();
        $exercise = $this->bank($user, 2);

        // Before a try: the two it will ask, worth two points
        $doing = $this->actingAs($user)->getJson(route('exercises.doing', $exercise))->assertOk()
            ->assertJsonCount(2, 'questions')
            ->assertJsonPath('total', 2)
            ->json();
        $shown = array_column($doing['questions'], 'id');

        // Started, the same two, kept with it
        $id = $this->start($user, $exercise);
        $attempt = ExerciseAttempt::find($id);
        $this->assertEqualsCanonicalizing($shown, $attempt->choices['picked']);
        $this->assertSame(2, $attempt->total);

        // Another of the bank isn't this try's to answer
        $other = array_values(array_diff(['q-1', 'q-2', 'q-3', 'q-4', 'q-5'], $shown))[0];
        $this->answer($user, $exercise, $id, $other, '1')->assertUnprocessable();

        // One right of two: 50%, and only those two marked
        $this->answer($user, $exercise, $id, $shown[0], substr($shown[0], 2))->assertOk();
        $this->actingAs($user)->postJson(route('exercises.attempts.finish', ['exercise' => $exercise, 'attempt' => $id]))->assertOk()
            ->assertJsonPath('attempt.score', 1)
            ->assertJsonPath('attempt.total', 2)
            ->assertJsonPath('attempt.percent', 50);
        $this->assertEqualsCanonicalizing($shown, array_keys(ExerciseAttempt::find($id)->marks));

        // A question added later changes nothing of what it asked
        $exercise->questions = [...$exercise->questions, ...Questions::clean([['id' => 'q-6', 'kind' => 'number', 'prompt' => '6 V across 1 Ω?', 'answer' => 6]])];
        $exercise->save();
        $this->assertEqualsCanonicalizing($shown, ExerciseAttempt::find($id)->choices['picked']);

        // Each try draws afresh: over several, more of the bank comes up
        $seen = $shown;
        foreach (range(1, 6) as $ignored) {
            $next = $this->start($user, $exercise);
            $this->actingAs($user)->postJson(route('exercises.attempts.finish', ['exercise' => $exercise, 'attempt' => $next]))->assertOk()
                ->assertJsonPath('attempt.total', 2);
            $seen = [...$seen, ...ExerciseAttempt::find($next)->choices['picked']];
        }
        $this->assertGreaterThan(3, count(array_unique($seen)));

        // Its results count each question over the tries that asked it
        $results = Results::of($exercise->fresh());
        $asked = array_sum(array_column($results['questions'], 'of'));
        $this->assertSame(2, $asked, 'one person: their best try asked two');
    }

    public function test_a_bank_drawing_as_many_as_it_has_asks_them_all_and_old_tries_are_as_they_were()
    {
        $user = User::factory()->create();
        $exercise = $this->bank($user, 5);
        $this->actingAs($user)->getJson(route('exercises.doing', $exercise))->assertOk()->assertJsonCount(5, 'questions');
        $this->assertNull(ExerciseAttempt::find($this->start($user, $exercise))->choices);
        $this->assertNull(Settings::of(['draw' => 0])['draw']);

        // A try from before the bank: every question, as it was
        $exercise->settings = ['draw' => 2, 'reveal' => 'end'];
        $exercise->save();
        $this->actingAs($user)->getJson(route('exercises.doing', $exercise))->assertOk()->assertJsonCount(5, 'questions')->assertJsonPath('total', 5);
    }

    public function test_a_bank_drawn_evenly_asks_each_topic_alike()
    {
        $user = User::factory()->create();
        $exercise = (new Exercise(['title' => 'Exam']))->ownedBy($user, $user);
        // Six lessons of 25, and three questions with no topic
        $questions = [];
        foreach (range(1, 6) as $lesson) {
            foreach (range(1, 25) as $at) {
                $questions[] = ['id' => "q-{$lesson}-{$at}", 'kind' => 'truefalse', 'prompt' => "Lesson {$lesson}, {$at}", 'answer' => true, 'topic' => "B1.{$lesson}"];
            }
        }
        foreach (range(1, 3) as $at) {
            $questions[] = ['id' => "q-none-{$at}", 'kind' => 'truefalse', 'prompt' => "Loose {$at}", 'answer' => true];
        }
        $exercise->questions = Questions::clean($questions);
        $exercise->settings = ['draw' => 60, 'draw_even' => true];
        $exercise->save();

        foreach ([1, 2, 3, 42] as $seed) {
            $picked = Attempts::picked($exercise, $seed);
            $this->assertCount(60, array_unique($picked));
            $byTopic = array_count_values(array_map(fn (string $id) => explode('-', $id)[1], $picked));
            // The three loose ones run out; the six lessons share the rest alike
            $this->assertSame(3, $byTopic['none']);
            unset($byTopic['none']);
            $this->assertLessThanOrEqual(1, max($byTopic) - min($byTopic), json_encode($byTopic));
            // The same seed, the same draw
            $this->assertSame($picked, Attempts::picked($exercise, $seed));
        }

        // Not evenly: as it falls
        $exercise->settings = ['draw' => 60];
        $exercise->save();
        $this->assertCount(60, Attempts::picked($exercise->fresh(), 7));

        // A try started keeps the even draw
        $exercise->settings = ['draw' => 12, 'draw_even' => true];
        $exercise->save();
        $id = $this->start($user, $exercise);
        $kept = array_count_values(array_map(fn (string $id) => explode('-', $id)[1], ExerciseAttempt::find($id)->choices['picked']));
        $this->assertLessThanOrEqual(1, max($kept) - min($kept), json_encode($kept));
    }

    public function test_through_a_shared_note_a_bank_asks_what_its_seed_drew()
    {
        $user = User::factory()->create();
        $exercise = $this->bank($user, 2);
        $token = Str::random(40);
        Note::factory()->for($user)->create([
            'share_token' => $token,
            'content' => ['type' => 'doc', 'content' => [
                ['type' => 'codeBlock', 'attrs' => ['language' => 'exercise'], 'content' => [['type' => 'text', 'text' => "ref: {$exercise->ref_id}"]]],
            ]],
        ]);
        $shown = $this->getJson(route('notes.public.exercises.show', ['token' => $token, 'exercise' => $exercise]))->assertOk()
            ->assertJsonCount(2, 'questions')
            ->json();

        $this->postJson(route('notes.public.exercises.check', ['token' => $token, 'exercise' => $exercise]), ['answers' => [], 'finished' => true, 'seed' => $shown['seed']])
            ->assertOk()
            ->assertJsonPath('attempt.total', 2);
    }

    public function test_a_question_says_its_topic_kept_short_and_shown_to_the_one_doing_it()
    {
        $user = User::factory()->create();
        $exercise = (new Exercise(['title' => 'Mixed']))->ownedBy($user, $user);
        $exercise->questions = Questions::clean([
            ['id' => 'q-pow', 'kind' => 'number', 'prompt' => '$2^{ {{n}} }$', 'answer' => '2^n', 'vars' => ['n' => ['from' => 2, 'to' => 6]], 'topic' => '  B1.4 Exponentials  '],
            ['id' => 'q-sin', 'kind' => 'truefalse', 'prompt' => 'sin 90° = 1', 'answer' => true, 'topic' => str_repeat('a', 100)],
            ['id' => 'q-none', 'kind' => 'truefalse', 'prompt' => 'No topic', 'answer' => true],
        ]);
        $exercise->save();

        $this->assertSame('B1.4 Exponentials', $exercise->questions[0]['topic']);
        $this->assertSame(Questions::TOPIC_LONGEST, mb_strlen($exercise->questions[1]['topic']));
        $this->assertArrayNotHasKey('topic', $exercise->questions[2]);

        // Shown with it, values filled in or not
        $this->actingAs($user)->getJson(route('exercises.doing', $exercise))->assertOk()
            ->assertJsonPath('questions.0.topic', 'B1.4 Exponentials')
            ->assertJsonMissingPath('questions.2.topic');

        // Its results say each question's topic too, for how each went
        $results = Results::of($exercise);
        $this->assertSame('B1.4 Exponentials', $results['questions'][0]['topic']);
        $this->assertArrayNotHasKey('topic', $results['questions'][2]);
    }

    public function test_the_ones_missed_are_practised_again_without_counting_as_a_try()
    {
        $user = User::factory()->create();
        $exercise = $this->exercise($user, ['reveal' => 'end', 'pass' => 50]);

        // A try with one of three right
        $first = $this->start($user, $exercise);
        $this->answer($user, $exercise, $first, 'q-volts', '10')->assertOk();
        $this->answer($user, $exercise, $first, 'q-law', 'Newton')->assertOk();
        $this->answer($user, $exercise, $first, 'q-led', false)->assertOk();
        $this->actingAs($user)->postJson(route('exercises.attempts.finish', ['exercise' => $exercise, 'attempt' => $first]))->assertOk()
            ->assertJsonPath('attempt.percent', 33);

        // The two missed, again, and something not in it left out
        $practice = $this->actingAs($user)->postJson(route('exercises.attempts.store', $exercise), ['only' => ['q-led', 'q-law', 'q-gone']])->assertOk()
            ->assertJsonCount(2, 'doing.questions')
            ->assertJsonPath('doing.total', 2)
            ->json('attempt.id');
        $this->assertSame(['q-law', 'q-led'], ExerciseAttempt::find($practice)->choices['picked']);
        $this->answer($user, $exercise, $practice, 'q-law', "Ohm's law")->assertOk();
        $this->answer($user, $exercise, $practice, 'q-led', true)->assertOk();
        $this->actingAs($user)->postJson(route('exercises.attempts.finish', ['exercise' => $exercise, 'attempt' => $practice]))->assertOk()
            ->assertJsonPath('attempt.percent', 100)
            ->assertJsonPath('attempt.practice', true);

        // Listed as practice, but not their best, and not in its results
        $this->actingAs($user)->getJson(route('exercises.doing', $exercise))->assertOk()
            ->assertJsonPath('mine.best.id', $first)
            ->assertJsonPath('mine.average', 33)
            ->assertJsonPath('mine.attempts.0.practice', true);
        $results = Results::of($exercise);
        $this->assertSame(33, $results['people'][0]['best']['percent']);
        $this->assertSame(33, $results['people'][0]['average']);

        // Another try at it: the best stays, the average takes both
        $second = $this->start($user, $exercise);
        $this->answer($user, $exercise, $second, 'q-volts', '10')->assertOk();
        $this->answer($user, $exercise, $second, 'q-law', "Ohm's law")->assertOk();
        $this->actingAs($user)->postJson(route('exercises.attempts.finish', ['exercise' => $exercise, 'attempt' => $second]))->assertOk()
            ->assertJsonPath('attempt.percent', 66);
        $this->actingAs($user)->getJson(route('exercises.doing', $exercise))->assertOk()
            ->assertJsonPath('mine.best.percent', 66)
            ->assertJsonPath('mine.average', 50);
        $this->assertSame(50, Results::of($exercise)['people'][0]['average']);
        $this->assertSame(1, $results['attempts']);

        // Not where tries or time are limited, and not with nothing of it
        $limited = $this->exercise($user, ['attempts' => 3]);
        $this->actingAs($user)->postJson(route('exercises.attempts.store', $limited), ['only' => ['q-led']])->assertUnprocessable();
        $this->actingAs($user)->postJson(route('exercises.attempts.store', $this->exercise($user)), ['only' => ['q-gone']])->assertUnprocessable();
    }

    public function test_its_spreadsheet_has_each_persons_percent_on_each_topic()
    {
        $user = User::factory()->create();
        $exercise = (new Exercise(['title' => 'Topics']))->ownedBy($user, $user);
        $exercise->questions = Questions::clean([
            ['id' => 'q-p1', 'kind' => 'truefalse', 'prompt' => 'P1', 'answer' => true, 'topic' => 'Powers'],
            ['id' => 'q-p2', 'kind' => 'truefalse', 'prompt' => 'P2', 'answer' => true, 'topic' => 'Powers'],
            ['id' => 'q-a1', 'kind' => 'truefalse', 'prompt' => 'A1', 'answer' => true, 'topic' => '=Angles'],
            ['id' => 'q-a2', 'kind' => 'truefalse', 'prompt' => 'A2', 'answer' => true, 'topic' => '=Angles'],
            ['id' => 'q-a3', 'kind' => 'truefalse', 'prompt' => 'A3', 'answer' => true, 'topic' => '=Angles'],
        ]);
        $exercise->settings = ['reveal' => 'end'];
        $exercise->save();

        $try = $this->start($user, $exercise);
        foreach (['q-p1' => true, 'q-p2' => true, 'q-a1' => true, 'q-a2' => false, 'q-a3' => false] as $id => $answer) {
            $this->answer($user, $exercise, $try, $id, $answer)->assertOk();
        }
        $this->actingAs($user)->postJson(route('exercises.attempts.finish', ['exercise' => $exercise, 'attempt' => $try]))->assertOk();

        $lines = explode("\r\n", Results::csv($exercise));
        $head = str_getcsv($lines[0]);
        $row = str_getcsv($lines[1]);
        $at = array_search('Powers (%)', $head, true);
        $this->assertNotFalse($at);
        $this->assertSame('100', $row[$at]);
        // A topic that would start a formula is kept as words
        $angles = array_search("'=Angles (%)", $head, true);
        $this->assertNotFalse($angles, json_encode($head));
        $this->assertSame('33', $row[$angles]);

        // One topic only: no columns for it, only the average
        $one = $this->exercise($user);
        $this->assertSame(1, substr_count(Results::csv($one), '(%)'));
    }

    public function test_two_answers_kept_at_once_are_both_kept()
    {
        $user = User::factory()->create();
        $exercise = $this->exercise($user, ['reveal' => 'end']);
        $id = $this->start($user, $exercise);
        // Two requests, each holding the try as it was before either
        $one = ExerciseAttempt::find($id);
        $two = ExerciseAttempt::find($id);

        Attempts::answer($one, $exercise, 'q-volts', '10');
        Attempts::answer($two, $exercise, 'q-law', "Ohm's law");

        $this->assertSame(['q-volts' => '10', 'q-law' => "Ohm's law"], ExerciseAttempt::find($id)->answers);
    }

    public function test_through_a_shared_note_the_choice_is_said_with_each_check()
    {
        $user = User::factory()->create();
        $exercise = $this->exercise($user, ['reveal' => 'each', 'choose' => true]);
        $token = Str::random(40);
        Note::factory()->for($user)->create([
            'share_token' => $token,
            'content' => ['type' => 'doc', 'content' => [
                ['type' => 'codeBlock', 'attrs' => ['language' => 'exercise'], 'content' => [['type' => 'text', 'text' => "ref: {$exercise->ref_id}"]]],
            ]],
        ]);
        $check = route('notes.public.exercises.check', ['token' => $token, 'exercise' => $exercise]);

        $this->postJson($check, ['answers' => ['q-volts' => '10'], 'finished' => false, 'reveal' => 'end'])->assertOk()
            ->assertExactJson(['marks' => ['q-volts' => ['kept' => true]]]);
        $this->postJson($check, ['answers' => ['q-volts' => '10'], 'finished' => false])->assertOk()
            ->assertJsonPath('marks.q-volts.right', true);
    }

    /** An exercise of one written question, its model answer marked by whoever does it. */
    private function writtenExercise(User|Project $owner, array $settings = []): Exercise
    {
        $exercise = (new Exercise(['title' => 'A lift']))->ownedBy($owner, $owner instanceof User ? $owner : User::factory()->create());
        $exercise->questions = Questions::clean([
            ['id' => 'q-lift', 'kind' => 'written', 'prompt' => 'Sense, think, act in a lift?', 'answer' => 'Sense: the floor buttons. Think: its controller. Act: the motor.', 'why' => 'Every machine does all three.'],
        ]);
        $exercise->settings = $settings;
        $exercise->save();

        return $exercise;
    }

    public function test_a_written_answer_gets_the_model_answer_then_is_marked_by_the_doer()
    {
        $project = Project::factory()->create();
        $user = User::factory()->create();
        $project->members()->attach($user, ['role' => Project::VIEWER]);
        $exercise = $this->writtenExercise($project);

        // Nothing of the model answer before they have written theirs
        $doing = (string) json_encode($this->actingAs($user)->getJson(route('exercises.doing', $exercise))->assertOk()->json());
        $this->assertStringNotContainsString('floor buttons', $doing);

        $attempt = $this->start($user, $exercise);

        // Written: the model answer back, and asked whether they had it -- not yet marked
        $this->answer($user, $exercise, $attempt, 'q-lift', ['text' => 'Buttons, a controller, a motor'])->assertOk()
            ->assertJsonPath('asks', 'had')
            ->assertJsonPath('model.content.0.content.0.text', 'Sense: the floor buttons. Think: its controller. Act: the motor.')
            ->assertJsonMissingPath('right');

        // Taken up again, the page still has it to judge by
        $this->actingAs($user)->getJson(route('exercises.doing', $exercise))->assertOk()
            ->assertJsonPath('attempt.models.q-lift.content.0.content.0.text', 'Sense: the floor buttons. Think: its controller. Act: the motor.')
            ->assertJsonPath('attempt.marks', []);

        // Said: marked, with why; what they wrote before seeing the answer stands
        $this->answer($user, $exercise, $attempt, 'q-lift', ['text' => 'Sense: the floor buttons...', 'had' => true])->assertOk()
            ->assertJsonPath('right', true)
            ->assertJsonPath('points', 1)
            ->assertJsonPath('solution.why.content.0.content.0.text', 'Every machine does all three.');
        $this->assertSame(['text' => 'Buttons, a controller, a motor', 'had' => true], ExerciseAttempt::query()->sole()->answers['q-lift']);

        // Said is said
        $this->answer($user, $exercise, $attempt, 'q-lift', ['text' => 'Buttons', 'had' => false])->assertStatus(422);
        $this->answer($user, $exercise, $attempt, 'q-lift', ['text' => 'Buttons'])->assertStatus(422);
        $this->answer($user, $exercise, $attempt, 'q-lift', 'Buttons')->assertStatus(422);

        $this->actingAs($user)->postJson(route('exercises.attempts.finish', ['exercise' => $exercise, 'attempt' => $attempt]))->assertOk()
            ->assertJsonPath('attempt.score', 1)
            ->assertJsonPath('attempt.passed', true);
    }

    public function test_a_written_answer_shows_its_model_answer_even_when_answers_show_at_the_end_or_never()
    {
        $user = User::factory()->create();

        foreach (['end', 'never'] as $reveal) {
            $exercise = $this->writtenExercise($user, ['reveal' => $reveal]);
            $attempt = $this->start($user, $exercise);

            $this->answer($user, $exercise, $attempt, 'q-lift', ['text' => 'No idea'])->assertOk()
                ->assertJsonPath('asks', 'had')
                ->assertJsonPath('model.content.0.content.0.text', 'Sense: the floor buttons. Think: its controller. Act: the motor.');
            // Said, kept, and nothing more until the end -- nor a second say
            $this->answer($user, $exercise, $attempt, 'q-lift', ['text' => 'No idea', 'had' => false])->assertOk()->assertExactJson(['kept' => true]);
            $this->answer($user, $exercise, $attempt, 'q-lift', ['text' => 'No idea', 'had' => true])->assertStatus(422);

            $finished = $this->actingAs($user)->postJson(route('exercises.attempts.finish', ['exercise' => $exercise, 'attempt' => $attempt]))->assertOk()
                ->assertJsonPath('marks.q-lift.right', false)
                ->assertJsonPath('attempt.score', 0);

            $reveal === 'end'
                ? $finished->assertJsonPath('marks.q-lift.solution.words', 'Sense: the floor buttons. Think: its controller. Act: the motor.')
                : $finished->assertJsonMissingPath('marks.q-lift.solution');
        }
    }

    public function test_a_written_answer_through_a_shared_note_is_checked_in_two_steps()
    {
        $user = User::factory()->create();
        $exercise = $this->writtenExercise($user);
        $token = Str::random(40);
        Note::factory()->for($user)->create([
            'share_token' => $token,
            'content' => ['type' => 'doc', 'content' => [
                ['type' => 'codeBlock', 'attrs' => ['language' => 'exercise'], 'content' => [['type' => 'text', 'text' => "ref: {$exercise->ref_id}"]]],
            ]],
        ]);
        $check = fn (array $answers, bool $finished) => $this->postJson(route('notes.public.exercises.check', ['token' => $token, 'exercise' => $exercise]), ['answers' => $answers, 'finished' => $finished])->assertOk();

        $this->assertStringNotContainsString('floor buttons', (string) $this->getJson(route('notes.public.exercises.show', ['token' => $token, 'exercise' => $exercise]))->getContent());

        $check(['q-lift' => ['text' => 'Buttons']], false)
            ->assertJsonPath('marks.q-lift.asks', 'had')
            ->assertJsonPath('marks.q-lift.model.content.0.content.0.text', 'Sense: the floor buttons. Think: its controller. Act: the motor.');
        $check(['q-lift' => ['text' => 'Buttons', 'had' => true]], false)->assertJsonPath('marks.q-lift.right', true);
        $check(['q-lift' => ['text' => 'Buttons', 'had' => true]], true)->assertJsonPath('attempt.score', 1);

        $this->assertSame(0, ExerciseAttempt::query()->count());
    }

    public function test_tries_are_limited_and_each_is_the_makers_own()
    {
        $user = User::factory()->create();
        $exercise = $this->exercise($user, ['attempts' => 1]);
        $attempt = $this->start($user, $exercise);

        // The try still going is taken up again, not a new one
        $this->assertSame($attempt, $this->start($user, $exercise));

        // Nobody else's try is theirs to answer
        $this->answer(User::factory()->create(), $exercise, $attempt, 'q-led', true)->assertForbidden();

        $this->actingAs($user)->postJson(route('exercises.attempts.finish', ['exercise' => $exercise, 'attempt' => $attempt]))->assertOk();
        $this->answer($user, $exercise, $attempt, 'q-led', true)->assertStatus(422);

        $this->actingAs($user)->postJson(route('exercises.attempts.store', $exercise))
            ->assertStatus(422)
            ->assertJsonPath('message', 'You have used every try this exercise allows.');
        $this->actingAs($user)->getJson(route('exercises.doing', $exercise))->assertOk()->assertJsonPath('mine.left', 0);
    }

    public function test_its_writers_see_how_everyone_did()
    {
        $project = Project::factory()->create();
        $teacher = User::factory()->create();
        $student = User::factory()->create(['name' => 'Somchai']);
        $project->members()->attach($teacher, ['role' => Project::OWNER]);
        $project->members()->attach($student, ['role' => Project::VIEWER]);
        $exercise = $this->exercise($project);

        foreach ([['9', false], ['10', true]] as [$volts]) {
            $attempt = $this->start($student, $exercise);
            $this->answer($student, $exercise, $attempt, 'q-volts', $volts);
            $this->answer($student, $exercise, $attempt, 'q-led', true);
            $this->actingAs($student)->postJson(route('exercises.attempts.finish', ['exercise' => $exercise, 'attempt' => $attempt]));
        }

        $this->actingAs($student)->getJson(route('exercises.results', $exercise))->assertForbidden();
        $this->actingAs($teacher)->getJson(route('exercises.results', $exercise))->assertOk()
            ->assertJsonPath('people.0.name', 'Somchai')
            ->assertJsonPath('people.0.attempts', 2)
            ->assertJsonPath('people.0.best.percent', 66)
            ->assertJsonPath('questions.0.right', 1)
            ->assertJsonPath('questions.0.of', 1)
            ->assertJsonPath('questions.1.right', 0)
            ->assertJsonPath('attempts', 2);
    }

    public function test_a_shared_note_lets_anyone_do_the_exercise_it_shows_and_keeps_nothing()
    {
        $user = User::factory()->create();
        $exercise = $this->exercise($user);
        $other = $this->exercise($user);
        $token = Str::random(40);
        Note::factory()->for($user)->create([
            'share_token' => $token,
            'content' => ['type' => 'doc', 'content' => [
                ['type' => 'codeBlock', 'attrs' => ['language' => 'exercise'], 'content' => [['type' => 'text', 'text' => "ref: {$exercise->ref_id}\ntitle: Ohm's law"]]],
            ]],
        ]);

        $this->getJson(route('notes.public.exercises.show', ['token' => $token, 'exercise' => $exercise]))->assertOk()
            ->assertJsonPath('mine', null)
            ->assertJsonPath('key', null)
            ->assertJsonCount(3, 'questions');
        // Only the one the note shows
        $this->getJson(route('notes.public.exercises.show', ['token' => $token, 'exercise' => $other]))->assertNotFound();

        $this->postJson(route('notes.public.exercises.check', ['token' => $token, 'exercise' => $exercise]), ['answers' => ['q-volts' => '10'], 'finished' => false])
            ->assertOk()
            ->assertJsonPath('marks.q-volts.right', true)
            ->assertJsonMissingPath('marks.q-law');

        $this->postJson(route('notes.public.exercises.check', ['token' => $token, 'exercise' => $exercise]), ['answers' => ['q-volts' => '10', 'q-led' => true], 'finished' => true])
            ->assertOk()
            ->assertJsonPath('attempt.score', 2)
            ->assertJsonPath('attempt.passed', false);

        $this->assertSame(0, ExerciseAttempt::query()->count());
    }

    public function test_a_notes_export_writes_the_questions_and_the_answers_only_for_its_writers()
    {
        $owner = User::factory()->create();
        $project = Project::factory()->create();
        $viewer = User::factory()->create();
        $project->members()->attach($owner, ['role' => Project::OWNER]);
        $project->members()->attach($viewer, ['role' => Project::VIEWER]);
        $exercise = $this->exercise($project);
        Note::factory()->for($project)->create([
            'user_id' => null,
            'title' => 'Lesson 1',
            'content' => ['type' => 'doc', 'content' => [
                ['type' => 'codeBlock', 'attrs' => ['id' => 'exer0001', 'language' => 'exercise'], 'content' => [['type' => 'text', 'text' => "ref: {$exercise->ref_id}"]]],
            ]],
        ]);

        $written = fn (User $who) => $this->unzipped($this->actingAs($who)->get(route('projects.notes.export', $project))->assertOk());

        $teachers = $written($owner);
        $this->assertStringContainsString('2 A through 5 Ω: how many volts?', $teachers);
        $this->assertStringContainsString('(in V)', $teachers);
        $this->assertStringContainsString('**Answers**', $teachers);
        $this->assertStringContainsString("**Ohm's law** -- Georg Ohm.", $teachers);

        $students = $written($viewer);
        $this->assertStringContainsString('Whose law?', $students);
        $this->assertStringNotContainsString('Answers', $students);
        $this->assertStringNotContainsString('Georg Ohm', $students);
    }

    public function test_its_writers_share_it_by_a_link_and_switch_it_off_again()
    {
        $project = Project::factory()->create();
        $editor = User::factory()->create();
        $viewer = User::factory()->create();
        $project->members()->attach($editor, ['role' => Project::EDITOR]);
        $project->members()->attach($viewer, ['role' => Project::VIEWER]);
        $exercise = $this->exercise($project);

        $this->actingAs($viewer)->postJson(route('exercises.share.store', $exercise))->assertForbidden();

        $url = $this->actingAs($editor)->postJson(route('exercises.share.store', $exercise))->assertOk()->json('url');
        $this->assertMatchesRegularExpression('#/shared/exercises/[A-Za-z0-9]{40}$#', $url);
        // The same link while it stays shared, and on its page for them
        $this->assertSame($url, $this->actingAs($editor)->postJson(route('exercises.share.store', $exercise))->json('url'));
        $this->actingAs($editor)->get(route('exercises.show', $exercise))
            ->assertInertia(fn (Assert $page) => $page->where('exercise.share_url', $url));
        $this->actingAs($viewer)->get(route('exercises.show', $exercise))
            ->assertInertia(fn (Assert $page) => $page->missing('exercise.share_url'));

        $token = (string) $exercise->refresh()->share_token;
        $this->actingAs($editor)->deleteJson(route('exercises.share.destroy', $exercise))->assertOk()->assertJsonPath('url', null);
        $this->get(route('exercises.public', $token))->assertNotFound();

        // On again, a new one
        $again = $this->actingAs($editor)->postJson(route('exercises.share.store', $exercise))->json('url');
        $this->assertNotSame($url, $again);
    }

    /** An exercise shared, and its token. */
    private function shared(User|Project $owner, array $settings = []): array
    {
        $exercise = $this->exercise($owner, $settings);
        $exercise->forceFill(['share_token' => Str::random(40)])->saveQuietly();

        return [$exercise, (string) $exercise->share_token];
    }

    /** Named as a guest on the shared page, on a browser of their own: the cookie it keeps. */
    private function guest(string $token, string $name): string
    {
        // A browser sends its cookies with its fetches
        $this->withCredentials()->withCookie(Guest::COOKIE, '');
        $named = $this->postJson(route('exercises.public.guest', $token), ['name' => $name])->assertOk()
            ->assertJsonPath('who', ['name' => trim($name), 'guest' => true])
            ->assertJsonPath('doing.attempt', null);

        return (string) $named->getCookie(Guest::COOKIE)?->getValue();
    }

    public function test_a_picture_in_a_shared_exercise_shows_to_those_not_signed_in_and_nothing_else_of_its_drive()
    {
        Storage::fake(DriveFile::DISK);
        $owner = User::factory()->create();
        $picture = DriveFile::store(UploadedFile::fake()->image('payoffs.png', 40, 30), $owner);
        $other = DriveFile::store(UploadedFile::fake()->image('private.png', 40, 30), $owner);
        [$exercise, $token] = $this->shared($owner);
        $exercise->questions = Questions::clean([
            ['id' => 'q-nash', 'kind' => 'written', 'prompt' => "![Payoffs]({$picture->url()})\n\nThe *most likely* Nash equilibrium:", 'answer' => 'both open 24 hours', 'why' => "See ![again]({$picture->url()})"],
        ]);
        $exercise->save();
        $shared = "/shared/exercises/{$token}/files/{$picture->ref_id}";
        $sees = fn (array $payload) => str_contains((string) json_encode($payload, JSON_UNESCAPED_SLASHES), $shared)
            && ! str_contains((string) json_encode($payload, JSON_UNESCAPED_SLASHES), '/drive/files/');

        // The page, and what naming oneself sends again, point at the link's own address
        $this->get(route('exercises.public', $token))->assertOk()
            ->assertInertia(fn (Assert $page) => $page->where('doing', fn ($doing) => $sees($doing->toArray())));
        $this->withCookie(Guest::COOKIE, $this->guest($token, 'Ana'));
        $this->assertTrue($sees($this->getJson(route('exercises.public.doing', $token))->json()));
        $attempt = (int) $this->postJson(route('exercises.public.attempts.store', $token))->json('attempt.id');
        $this->putJson(route('exercises.public.attempts.answer', [$token, $attempt, 'q-nash']), ['answer' => ['text' => 'both']])->assertOk();
        // Its why, once they have said, with the picture in it
        $this->assertTrue($sees($this->putJson(route('exercises.public.attempts.answer', [$token, $attempt, 'q-nash']), ['answer' => ['text' => 'both', 'had' => true]])->json()));

        // There, a stranger has it; another of the owner's files, never
        auth()->logout();
        $this->get($shared)->assertOk();
        $this->get("/shared/exercises/{$token}/files/{$other->ref_id}")->assertNotFound();
    }

    public function test_a_guest_with_a_name_does_it_through_its_link_and_its_writers_see_them()
    {
        $owner = User::factory()->create();
        [$exercise, $token] = $this->shared($owner, ['attempts' => 2]);

        $this->get(route('exercises.public', $token))->assertOk()
            ->assertHeader('X-Robots-Tag', 'noindex, nofollow')
            ->assertInertia(fn (Assert $page) => $page->component('exercises/Shared')
                ->where('who', null)
                ->where('doing.key', null)
                ->has('doing.questions', 3));

        // Nothing kept before they say who they are
        $this->postJson(route('exercises.public.attempts.store', $token))->assertUnauthorized();
        $this->postJson(route('exercises.public.guest', $token), ['name' => str_repeat('a', 81)])->assertUnprocessable();

        $cookie = $this->guest($token, '  Somsri  ');
        $this->withCookie(Guest::COOKIE, $cookie);

        $attempt = $this->postJson(route('exercises.public.attempts.store', $token))->assertOk()->json('attempt.id');
        $answer = fn (string $question, mixed $given) => $this->putJson(route('exercises.public.attempts.answer', ['token' => $token, 'attempt' => $attempt, 'question' => $question]), ['answer' => $given]);
        $answer('q-volts', '10')->assertOk()->assertJsonPath('right', true);
        $answer('q-law', "Ohm's law")->assertOk()->assertJsonPath('right', true);
        $this->postJson(route('exercises.public.attempts.finish', ['token' => $token, 'attempt' => $attempt]))->assertOk()
            ->assertJsonPath('attempt.score', 2)
            ->assertJsonPath('mine.best.percent', 66)
            ->assertJsonPath('mine.left', 1);

        $kept = ExerciseAttempt::query()->sole();
        $this->assertNull($kept->user_id);
        $this->assertSame('Somsri', $kept->guest_name);
        $this->assertArrayNotHasKey('guest_key', $kept->toArray());

        // Back on the same browser: still them, with their best
        $this->get(route('exercises.public', $token))->assertOk()
            ->assertInertia(fn (Assert $page) => $page->where('who.name', 'Somsri')->where('doing.mine.best.percent', 66));

        $results = $this->actingAs($owner)->getJson(route('exercises.results', $exercise))->assertOk()
            ->assertJsonPath('people.0.name', 'Somsri')
            ->assertJsonPath('people.0.guest', true)
            ->assertJsonPath('people.0.email', null)
            ->assertJsonPath('people.0.best.percent', 66);
        // Nor their secret, there or anywhere
        $key = json_decode($cookie, true)['key'];
        $this->assertSame(40, strlen($key));
        $this->assertStringNotContainsString($key, (string) $results->getContent());
    }

    public function test_a_guest_cannot_touch_another_guests_try()
    {
        [$exercise, $token] = $this->shared(User::factory()->create());

        $somsri = $this->guest($token, 'Somsri');
        $this->withCookie(Guest::COOKIE, $somsri);
        $hers = $this->postJson(route('exercises.public.attempts.store', $token))->assertOk()->json('attempt.id');

        $this->withCookie(Guest::COOKIE, $this->guest($token, 'Somchai'));
        $this->putJson(route('exercises.public.attempts.answer', ['token' => $token, 'attempt' => $hers, 'question' => 'q-led']), ['answer' => true])->assertNotFound();
        $this->postJson(route('exercises.public.attempts.finish', ['token' => $token, 'attempt' => $hers]))->assertNotFound();
        // Their own is another
        $this->assertNotSame($hers, $this->postJson(route('exercises.public.attempts.store', $token))->assertOk()->json('attempt.id'));

        // A cookie made up is nobody
        $this->withCookie(Guest::COOKIE, (string) json_encode(['key' => 'short', 'name' => 'Somsri']));
        $this->postJson(route('exercises.public.attempts.store', $token))->assertUnauthorized();

        // Nor does another exercise's link reach it, even for her
        [, $other] = $this->shared(User::factory()->create());
        $this->withCookie(Guest::COOKIE, $somsri);
        $this->postJson(route('exercises.public.attempts.finish', ['token' => $other, 'attempt' => $hers]))->assertNotFound();
        $this->assertNull(ExerciseAttempt::query()->find((int) $hers)?->finished_at);
        $this->assertSame(2, $exercise->attempts()->count());
    }

    public function test_someone_signed_in_does_it_through_its_link_as_themselves()
    {
        $owner = User::factory()->create();
        $student = User::factory()->create(['name' => 'Nida']);
        [$exercise, $token] = $this->shared($owner);

        // Signing in comes back here
        $this->get(route('exercises.public.sign-in', $token))->assertRedirect(route('login'));
        $this->assertSame(route('exercises.public', $token), session('url.intended'));

        $this->actingAs($student)->get(route('exercises.public', $token))->assertOk()
            ->assertInertia(fn (Assert $page) => $page->where('who', ['name' => 'Nida', 'guest' => false]));
        $this->actingAs($student)->postJson(route('exercises.public.guest', $token), ['name' => 'Someone else'])->assertUnprocessable();

        $attempt = $this->actingAs($student)->postJson(route('exercises.public.attempts.store', $token))->assertOk()->json('attempt.id');
        $this->actingAs($student)->putJson(route('exercises.public.attempts.answer', ['token' => $token, 'attempt' => $attempt, 'question' => 'q-led']), ['answer' => true])->assertOk();
        $this->actingAs($student)->postJson(route('exercises.public.attempts.finish', ['token' => $token, 'attempt' => $attempt]))->assertOk()->assertJsonPath('attempt.score', 1);

        $this->assertSame($student->id, ExerciseAttempt::query()->sole()->user_id);
        $this->actingAs($owner)->getJson(route('exercises.results', $exercise))->assertOk()
            ->assertJsonPath('people.0.name', 'Nida')
            ->assertJsonPath('people.0.guest', false);
    }

    public function test_the_questions_and_each_ones_options_shuffle_apart_and_old_settings_keep_their_meaning()
    {
        // Kept before the options had a switch: "shuffle" was both
        $this->assertTrue(Settings::of(['shuffle' => true])['shuffle_options']);
        $this->assertFalse(Settings::of([])['shuffle_options']);
        $this->assertFalse(Settings::of(['shuffle' => true, 'shuffle_options' => false])['shuffle_options']);

        $user = User::factory()->create();
        $exercise = (new Exercise(['title' => 'Order']))->ownedBy($user, $user);
        $letters = range('A', 'L');
        $exercise->questions = Questions::clean(array_map(fn (string $letter) => [
            'id' => "q-{$letter}", 'kind' => 'choice', 'prompt' => $letter,
            'options' => array_map(fn (string $option) => ['id' => "o-{$option}", 'text' => $option, 'right' => $option === 'A'], $letters),
        ], $letters));
        $order = fn () => array_column(Doing::of($exercise, null, false)['questions'], 'id');
        $options = fn () => array_column(Doing::of($exercise, null, false)['questions'][0]['options'], 'id');
        $kept = array_map(fn (string $letter) => "o-{$letter}", $letters);

        $exercise->settings = ['shuffle' => true, 'shuffle_options' => false];
        $this->assertNotSame(array_map(fn (string $letter) => "q-{$letter}", $letters), $order());
        $this->assertSame($kept, $options());

        $exercise->settings = ['shuffle' => false, 'shuffle_options' => true];
        $this->assertSame(array_map(fn (string $letter) => "q-{$letter}", $letters), $order());
        $this->assertNotSame($kept, $options());

        // Saved from the editor, both are kept
        $exercise->settings = [];
        $exercise->save();
        $this->actingAs($user)->patchJson(route('exercises.update', $exercise), ['settings' => ['shuffle_options' => true]])->assertOk();
        $this->assertSame(['shuffle' => false, 'shuffle_options' => true], array_intersect_key($exercise->refresh()->rules(), array_flip(['shuffle', 'shuffle_options'])));
    }

    /** The Markdown of the one note in an export's zip. */
    private function unzipped(TestResponse $response): string
    {
        $zip = new ZipArchive;
        $this->assertTrue($zip->open($response->baseResponse->getFile()->getPathname()));
        $text = '';

        for ($at = 0; $at < $zip->numFiles; $at++) {
            if (str_ends_with((string) $zip->getNameIndex($at), '.md')) {
                $text .= (string) $zip->getFromIndex($at);
            }
        }

        $zip->close();

        return $text;
    }
}
