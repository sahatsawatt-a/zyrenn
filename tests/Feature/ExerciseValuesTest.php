<?php

namespace Tests\Feature;

use App\Mcp\Servers\UserServer;
use App\Mcp\Tools\Exercises\CreateExercise;
use App\Mcp\Tools\Exercises\GetExercise;
use App\Models\Exercise\Exercise;
use App\Models\Exercise\ExerciseAttempt;
use App\Models\Exercise\ExerciseFolder;
use App\Models\Note\Note;
use App\Models\Project;
use App\Models\User;
use App\Support\Exercise\Doing;
use App\Support\Exercise\ExerciseProblem;
use App\Support\Exercise\Guest;
use App\Support\Exercise\Portable;
use App\Support\Exercise\Questions;
use App\Support\Exercise\Values;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Str;
use Illuminate\Testing\Fluent\AssertableJson;
use PHPUnit\Framework\Attributes\DataProvider;
use Tests\TestCase;

/**
 * Questions whose numbers or names change each try: worked out on the server,
 * only the filled-in question reaching a page, each try keeping its own values
 * for marking and for coming back to, and a question that can't work refused
 * by number when it is saved. A question without values stays as it is.
 */
class ExerciseValuesTest extends TestCase
{
    use RefreshDatabase;

    private const SUM = [
        'id' => 'q-sum',
        'kind' => 'number',
        'vars' => ['a' => ['from' => 1, 'to' => 9000], 'b' => ['from' => 1, 'to' => 9000], 'who' => ['pick' => ['Mali', 'Niran']]],
        'prompt' => '{{who}} adds {{a}} and {{b}}. What comes out?',
        'hint' => 'Start from {{a}}.',
        'answer' => 'a + b',
        'why' => '{{a}} + {{b}} = {{= a + b}}.',
    ];

    protected function setUp(): void
    {
        parent::setUp();

        $this->withoutVite();
    }

    /** @param  list<array<string, mixed>>  $questions */
    private function exercise(User $owner, array $questions = [self::SUM], array $settings = []): Exercise
    {
        $exercise = (new Exercise(['title' => 'Sums']))->ownedBy($owner, $owner);
        $exercise->questions = Questions::clean($questions);
        $exercise->settings = $settings;
        $exercise->save();

        return $exercise;
    }

    /** What a drawn document says, as plain text. */
    private function said(?array $doc): string
    {
        $text = '';
        array_walk_recursive($doc, function ($value, $key) use (&$text) {
            if ($key === 'text') {
                $text .= $value;
            }
        });

        return $text;
    }

    /** @return array{0: int, 1: int} the two numbers a prompt asks about */
    private function numbersIn(?array $doc): array
    {
        preg_match('/adds (\d+) and (\d+)/', $this->said($doc), $found);

        return [(int) $found[1], (int) $found[2]];
    }

    public function test_only_the_filled_in_question_reaches_the_page()
    {
        $user = User::factory()->create();
        $student = User::factory()->create();
        $project = Project::start($user, 'Course');
        $project->members()->attach($student, ['role' => Project::VIEWER]);
        $exercise = (new Exercise(['title' => 'Sums']))->ownedBy($project, $user);
        $exercise->questions = Questions::clean([self::SUM]);
        $exercise->save();

        $sent = (string) $this->actingAs($student)->getJson(route('exercises.doing', $exercise))->assertOk()->getContent();

        $this->assertStringNotContainsString('{{', $sent);
        $this->assertStringNotContainsString('a + b', $sent);
        $this->assertStringNotContainsString('"vars"', $sent);
        $this->assertMatchesRegularExpression('/(Mali|Niran) adds \d+ and \d+/', $sent);
        $this->assertMatchesRegularExpression('/Start from \d+/', $sent);
    }

    public function test_a_try_keeps_its_numbers_marks_by_them_and_the_next_try_has_new_ones()
    {
        $user = User::factory()->create();
        $exercise = $this->exercise($user);
        $this->actingAs($user);

        // What the page shows before a try is what the try turns out to be
        $before = $this->getJson(route('exercises.doing', $exercise))->json('questions.0.prompt');
        $attempt = $this->postJson(route('exercises.attempts.store', $exercise))->assertOk()->json('attempt.id');
        $during = $this->getJson(route('exercises.doing', $exercise))->json('questions.0.prompt');
        $this->assertSame($before, $during);

        [$a, $b] = $this->numbersIn($during);
        $this->assertSame(['a' => $a, 'b' => $b], array_intersect_key(array_map(fn ($value) => is_numeric($value) ? (int) $value : $value, ExerciseAttempt::query()->sole()->drawn['q-sum']), ['a' => 1, 'b' => 1]));

        $answered = $this->putJson(route('exercises.attempts.answer', ['exercise' => $exercise, 'attempt' => $attempt, 'question' => 'q-sum']), ['answer' => (string) ($a + $b)])
            ->assertOk()
            ->assertJsonPath('right', true)
            ->assertJsonPath('solution.words', (string) ($a + $b));
        $this->assertStringContainsString("{$a} + {$b} = ".($a + $b), $this->said($answered->json('solution.why')));

        $this->postJson(route('exercises.attempts.finish', ['exercise' => $exercise, 'attempt' => $attempt]))->assertOk()
            ->assertJsonPath('attempt.score', 1);

        // Another try, other numbers
        $next = $this->getJson(route('exercises.doing', $exercise))->json('questions.0.prompt');
        $this->assertNotSame($this->numbersIn($during), $this->numbersIn($next));

        $second = $this->postJson(route('exercises.attempts.store', $exercise))->json('attempt.id');
        $this->putJson(route('exercises.attempts.answer', ['exercise' => $exercise, 'attempt' => $second, 'question' => 'q-sum']), ['answer' => (string) ($a + $b)])
            ->assertOk()->assertJsonPath('right', false);
    }

    public function test_changed_while_a_try_is_going_it_keeps_its_numbers_and_gets_new_ones_only_if_it_must()
    {
        $user = User::factory()->create();
        $exercise = $this->exercise($user);
        $this->actingAs($user);
        $this->postJson(route('exercises.attempts.store', $exercise));
        $first = $this->numbersIn($this->getJson(route('exercises.doing', $exercise))->json('questions.0.prompt'));

        // A narrower range: they keep theirs
        $narrower = self::SUM;
        $narrower['vars']['a'] = ['from' => 1, 'to' => 2];
        $exercise->questions = Questions::clean([$narrower]);
        $exercise->save();
        $this->assertSame($first, $this->numbersIn($this->getJson(route('exercises.doing', $exercise))->json('questions.0.prompt')));

        // A value theirs doesn't have: drawn again, and nothing fails
        $more = self::SUM;
        $more['vars']['c'] = ['from' => 1, 'to' => 3];
        $more['answer'] = 'a + b + c';
        $exercise->questions = Questions::clean([$more]);
        $exercise->save();
        $this->getJson(route('exercises.doing', $exercise))->assertOk()->assertJsonCount(1, 'questions');
    }

    public function test_an_answer_to_what_the_question_no_longer_asks_is_refused_and_not_kept()
    {
        $user = User::factory()->create();
        $exercise = $this->exercise($user, [['id' => 'q-old', 'kind' => 'number', 'prompt' => '3 + 4 × 2', 'answer' => 11]]);
        $this->actingAs($user);

        // The page as it was opened; then the question becomes one that changes
        $page = $this->getJson(route('exercises.doing', $exercise))->json('questions.0.asked');
        $exercise->questions = Questions::clean([['id' => 'q-old', 'kind' => 'number', 'vars' => ['a' => ['from' => 1, 'to' => 9]], 'prompt' => '{{a}} + 4 × 2', 'answer' => 'a + 8']]);
        $exercise->save();

        $attempt = $this->postJson(route('exercises.attempts.store', $exercise))->json('attempt.id');
        $at = ['exercise' => $exercise, 'attempt' => $attempt, 'question' => 'q-old'];

        $this->putJson(route('exercises.attempts.answer', $at), ['answer' => '11', 'asked' => $page])
            ->assertStatus(409)
            ->assertJsonPath('changed', true);
        $kept = ExerciseAttempt::query()->sole();
        $this->assertSame([], $kept->answers);
        $this->assertSame([], $kept->marks);

        // Sent it again, what it asks now is taken
        $doing = $this->getJson(route('exercises.doing', $exercise))->json('questions.0');
        preg_match('/^(\d) \+/', $this->said($doing['prompt']), $found);
        $this->putJson(route('exercises.attempts.answer', $at), ['answer' => (int) $found[1] + 8, 'asked' => $doing['asked']])
            ->assertOk()->assertJsonPath('right', true);
    }

    public function test_a_fixed_question_reworded_refuses_too_but_a_new_answer_or_order_does_not()
    {
        $user = User::factory()->create();
        $options = [['id' => 'o-a', 'text' => 'Red', 'right' => true], ['id' => 'o-b', 'text' => 'Blue']];
        $question = ['id' => 'q-pick', 'kind' => 'choice', 'prompt' => 'Which?', 'options' => $options];
        $mark = fn (array $one) => Questions::asked(Questions::clean([$one])[0]);

        $this->assertNotSame($mark($question), $mark([...$question, 'prompt' => 'Which one?']));
        $this->assertNotSame($mark($question), $mark([...$question, 'options' => [$options[0], ['id' => 'o-b', 'text' => 'Green']]]));
        // The same words: a correction to its answer reaches them, and the order it is shown in is nothing
        $this->assertSame($mark($question), $mark([...$question, 'options' => [['id' => 'o-a', 'text' => 'Red'], ['id' => 'o-b', 'text' => 'Blue', 'right' => true]]]));
        $this->assertSame($mark($question), $mark([...$question, 'options' => array_reverse($options)]));

        // Each side of a pair is marked apart, by ids that say nothing of which goes with which
        $pairs = fn (string $first, string $second) => ['id' => 'q-m', 'kind' => 'match', 'prompt' => 'Pair', 'pairs' => [['id' => 'p-a', 'rid' => 'r-a', 'left' => 'L', 'right' => $first], ['id' => 'p-b', 'rid' => 'r-b', 'left' => 'M', 'right' => $second]]];
        $this->assertNotSame($mark($pairs('X', 'Y')), $mark($pairs('Y', 'X')), 'each right-hand id keeps its own words');

        // A page from before this, sending no mark, is marked as ever
        $exercise = $this->exercise($user, [$question]);
        $this->actingAs($user);
        $attempt = $this->postJson(route('exercises.attempts.store', $exercise))->json('attempt.id');
        $this->putJson(route('exercises.attempts.answer', ['exercise' => $exercise, 'attempt' => $attempt, 'question' => 'q-pick']), ['answer' => 'o-a'])
            ->assertOk()->assertJsonPath('right', true);
    }

    public function test_a_public_note_refuses_an_answer_to_what_it_no_longer_asks()
    {
        $user = User::factory()->create();
        $exercise = $this->exercise($user);
        $token = Str::random(40);
        Note::factory()->for($user)->create([
            'share_token' => $token,
            'content' => ['type' => 'doc', 'content' => [
                ['type' => 'codeBlock', 'attrs' => ['language' => 'exercise'], 'content' => [['type' => 'text', 'text' => "ref: {$exercise->ref_id}"]]],
            ]],
        ]);
        $at = ['token' => $token, 'exercise' => $exercise];
        $doing = $this->getJson(route('notes.public.exercises.show', $at))->json();
        [$a, $b] = $this->numbersIn($doing['questions'][0]['prompt']);

        $send = fn (string $asked) => $this->postJson(route('notes.public.exercises.check', $at), ['answers' => ['q-sum' => $a + $b], 'finished' => false, 'seed' => $doing['seed'], 'asked' => ['q-sum' => $asked]]);
        $send($doing['questions'][0]['asked'])->assertOk()->assertJsonPath('marks.q-sum.right', true);
        $send('somethingelse')->assertStatus(409)->assertJsonPath('changed', true);
    }

    public function test_a_guest_through_a_folder_link_has_their_own_numbers_marked_by_them()
    {
        $owner = User::factory()->create();
        $exercise = $this->exercise($owner);
        $folder = new ExerciseFolder(['name' => 'Course']);
        $folder->ownedBy($owner, $owner);
        $folder->share_token = Str::random(40);
        $folder->share_later = true;
        $folder->save();
        $exercise->forceFill(['folder_id' => $folder->id])->save();
        $token = $folder->tokenFor($exercise);

        // A browser sends its cookies with its fetches
        $this->withCredentials()->withCookie(Guest::COOKIE, '');
        $cookie = $this->postJson(route('exercises.public.guest', $token), ['name' => 'Somsri'])->assertOk()->getCookie(Guest::COOKIE)?->getValue();
        $this->withCookie(Guest::COOKIE, (string) $cookie);

        $started = $this->postJson(route('exercises.public.attempts.store', $token))->assertOk();
        $doing = $started->json('doing.questions.0.prompt');
        $this->assertStringNotContainsString('{{', (string) json_encode($started->json()));
        [$a, $b] = $this->numbersIn($doing);

        $this->putJson(route('exercises.public.attempts.answer', ['token' => $token, 'attempt' => $started->json('attempt.id'), 'question' => 'q-sum']), ['answer' => $a + $b])
            ->assertOk()->assertJsonPath('right', true);
        $this->assertSame([$a, $b], $this->numbersIn($this->getJson(route('exercises.public.doing', $token))->json('questions.0.prompt')));
    }

    public function test_a_public_note_keeps_nothing_and_marks_by_the_seed_it_sent()
    {
        $user = User::factory()->create();
        $exercise = $this->exercise($user);
        $token = Str::random(40);
        Note::factory()->for($user)->create([
            'share_token' => $token,
            'content' => ['type' => 'doc', 'content' => [
                ['type' => 'codeBlock', 'attrs' => ['language' => 'exercise'], 'content' => [['type' => 'text', 'text' => "ref: {$exercise->ref_id}"]]],
            ]],
        ]);
        $at = ['token' => $token, 'exercise' => $exercise];

        $doing = $this->getJson(route('notes.public.exercises.show', $at))->assertOk();
        [$a, $b] = $this->numbersIn($doing->json('questions.0.prompt'));
        $this->assertStringNotContainsString('a + b', (string) $doing->getContent());

        $this->postJson(route('notes.public.exercises.check', $at), ['answers' => ['q-sum' => $a + $b], 'finished' => false, 'seed' => $doing->json('seed')])
            ->assertOk()->assertJsonPath('marks.q-sum.right', true);
        $this->assertSame(0, ExerciseAttempt::query()->count());
    }

    public function test_a_question_without_values_stays_exactly_as_it_is()
    {
        $user = User::factory()->create();
        $fixed = ['id' => 'q-tex', 'kind' => 'number', 'prompt' => 'Read {{this}} as it is, and {{= 1 + 1}} too.', 'answer' => 4];
        $exercise = $this->exercise($user, [$fixed]);

        $this->assertArrayNotHasKey('vars', $exercise->questions[0]);
        $this->assertSame($exercise->questions[0], Values::asked($exercise->questions[0], 5));
        $this->assertEquals(Questions::doc($fixed['prompt']), $this->actingAs($user)->getJson(route('exercises.doing', $exercise))->json('questions.0.prompt'));
    }

    /** @return array<string, array{array<string, mixed>, string}> */
    public static function wrong(): array
    {
        $base = ['id' => 'q-one', 'kind' => 'number', 'prompt' => 'Take {{a}}.', 'answer' => 'a', 'vars' => ['a' => ['from' => 1, 'to' => 9]]];

        return [
            'dividing by zero' => [[...$base, 'answer' => '1 / (a - 5) * 2 - 0', 'tolerance' => 1], 'with a = 5: Dividing by zero'],
            'a name it does not have' => [[...$base, 'answer' => 'a + c'], '"c", which is not one of its "vars" (a)'],
            'a name in its words it does not have' => [[...$base, 'prompt' => 'Take {{a}} and {{ab}}.'], '"ab", which is not one of its "vars"'],
            'a formula that cannot be read' => [[...$base, 'answer' => 'a +'], 'the end of the formula'],
            'no root of below zero' => [[...$base, 'answer' => 'sqrt(a - 20)', 'tolerance' => 1], 'sqrt(number) has no answer'],
            'a where never true' => [[...$base, 'where' => 'a > 100'], '"where" was never true'],
            'a where hardly ever true' => [[...$base, 'vars' => ['a' => ['from' => 1, 'to' => 1000]], 'where' => 'a <= 20'], 'draws can be used'],
            'an answer in words' => [[...$base, 'answer' => '"seven"'], 'not a number'],
            'an answer too long to type' => [[...$base, 'answer' => 'a / 7'], 'too long to type exactly'],
            'the same every time' => [[...$base, 'prompt' => 'Take seven.'], 'the same every time'],
            'a range backwards' => [[...$base, 'vars' => ['a' => ['from' => 9, 'to' => 1]]], '"from" is no more than "to"'],
            'a step of nothing' => [[...$base, 'vars' => ['a' => ['from' => 1, 'to' => 9, 'step' => 0]]], '"step" is above 0'],
            'nothing to pick' => [[...$base, 'vars' => ['a' => ['pick' => []]]], '"pick" is a list'],
            'a reserved name' => [[...$base, 'vars' => ['and' => ['from' => 1, 'to' => 2]]], 'can\'t name a value'],
            'where with no values' => [['id' => 'q-one', 'kind' => 'number', 'prompt' => 'Take 2.', 'answer' => 2, 'where' => 'a > 1'], 'it has no "vars"'],
            'a formula with no values' => [['id' => 'q-one', 'kind' => 'number', 'prompt' => 'Take 2.', 'answer' => '1 + 1'], '"answer" is a number'],
        ];
    }

    /** @param  array<string, mixed>  $question */
    #[DataProvider('wrong')]
    public function test_a_question_that_cannot_work_is_refused_by_its_number(array $question, string $says)
    {
        $fine = ['kind' => 'truefalse', 'prompt' => 'Fine?', 'answer' => true];

        try {
            Questions::clean([$fine, $question]);
            $this->fail('It was kept.');
        } catch (ExerciseProblem $problem) {
            $this->assertStringStartsWith('Question 2: ', $problem->getMessage());
            $this->assertStringContainsString($says, $problem->getMessage());
        }
    }

    public function test_options_can_be_worked_out_and_a_draw_where_two_come_out_alike_is_never_shown()
    {
        $question = [
            'id' => 'q-pick',
            'kind' => 'choice',
            'vars' => ['a' => ['from' => 1, 'to' => 3]],
            'prompt' => 'Double {{a}}?',
            'options' => [
                ['id' => 'o-right', 'text' => '{{= a * 2}}', 'right' => true],
                // Alike when a is 2
                ['id' => 'o-square', 'text' => '{{= a ^ 2}}'],
                ['id' => 'o-fixed', 'text' => 'None of these'],
            ],
        ];
        $kept = Questions::clean([$question])[0];

        for ($seed = 1; $seed <= 40; $seed++) {
            $asked = Values::asked($kept, $seed);
            $this->assertStringNotContainsString('Double 2?', $asked['prompt']);
            $this->assertSame('None of these', $asked['options'][2]['text']);
        }

        // Alike whatever is drawn
        $always = $question;
        $always['options'][1]['text'] = '{{= a + a}}';
        $this->expectExceptionMessage('its options come out alike in every draw');
        Questions::clean([$always]);
    }

    public function test_true_or_false_order_pairs_and_words_change_too()
    {
        $vars = ['a' => ['from' => 1, 'to' => 9], 'who' => ['pick' => ['Mali', 'Niran']]];
        $kept = Questions::clean([
            ['id' => 'q-tf', 'kind' => 'truefalse', 'vars' => $vars, 'prompt' => 'Is {{a}} above 4?', 'answer' => 'a > 4', 'where' => 'a != 4'],
            ['id' => 'q-order', 'kind' => 'order', 'vars' => $vars, 'prompt' => 'Smallest first, from {{a}}.', 'items' => ['{{a}}', '{{= a + 1}}', '{{= a + 2}}']],
            ['id' => 'q-match', 'kind' => 'match', 'vars' => $vars, 'prompt' => 'Match {{a}}.', 'pairs' => [['left' => 'Double', 'right' => '{{= a * 2}}'], ['left' => 'Add ten', 'right' => '{{= a + 10}}']], 'where' => 'a != 10'],
            ['id' => 'q-text', 'kind' => 'text', 'vars' => $vars, 'prompt' => 'Who is {{who}}?', 'accepted' => ['{{who}}']],
            ['id' => 'q-written', 'kind' => 'written', 'vars' => $vars, 'prompt' => 'Explain {{a}}.', 'answer' => 'It is {{a}}.'],
        ]);

        $tf = Values::asked($kept[0], 3);
        $this->assertIsBool($tf['answer']);
        preg_match('/Is (\d) above/', $tf['prompt'], $found);
        $this->assertSame((int) $found[1] > 4, $tf['answer']);

        $this->assertSame(3, count(array_filter(Values::asked($kept[1], 3)['items'], fn (array $item) => is_numeric($item['text']))));
        $this->assertTrue(is_numeric(Values::asked($kept[2], 3)['pairs'][0]['right']));

        $text = Values::asked($kept[3], 3);
        $this->assertStringContainsString($text['accepted'][0], $text['prompt']);
        $this->assertDoesNotMatchRegularExpression('/\{\{/', Values::asked($kept[4], 3)['answer']);
    }

    public function test_formulas_have_roots_trigonometry_and_a_tolerance_for_a_long_answer()
    {
        $kept = Questions::clean([[
            'id' => 'q-trig',
            'kind' => 'number',
            'vars' => ['h' => ['from' => 2, 'to' => 20, 'step' => 2], 'angle' => ['pick' => [30, 45, 60]]],
            'prompt' => 'Hypotenuse {{h}}, angle {{angle}}°: the opposite side?',
            'answer' => 'h * sind(angle)',
            'tolerance' => 1,
            'tolerance_kind' => 'percent',
        ]])[0];

        $asked = Values::asked($kept, 8);
        preg_match('/Hypotenuse (\d+), angle (\d+)/', $asked['prompt'], $found);
        $this->assertEqualsWithDelta($found[1] * sin(deg2rad((float) $found[2])), $asked['answer'], 1e-6);

        $this->assertEqualsWithDelta(3.0, Values::asked(Questions::clean([['id' => 'q-r', 'kind' => 'number', 'vars' => ['a' => ['pick' => [9, 16]]], 'prompt' => '{{a}}', 'answer' => 'round(sqrt(a) + pi - pi, 0)']])[0], 1, ['a' => 9])['answer'], 1e-9);
    }

    public function test_a_question_says_whether_its_options_shuffle_whatever_the_exercise_says()
    {
        $options = array_map(fn (int $n) => ['id' => "o-{$n}", 'text' => "Option {$n}", 'right' => $n === 1], range(1, 8));
        $order = ['o-1', 'o-2', 'o-3', 'o-4', 'o-5', 'o-6', 'o-7', 'o-8'];
        [$written, $shuffled, $follows] = Questions::clean([
            ['id' => 'q-a', 'kind' => 'choice', 'prompt' => 'A', 'options' => $options, 'shuffle' => false],
            ['id' => 'q-b', 'kind' => 'choice', 'prompt' => 'B', 'options' => $options, 'shuffle' => true],
            ['id' => 'q-c', 'kind' => 'choice', 'prompt' => 'C', 'options' => $options],
        ]);
        $this->assertArrayNotHasKey('shuffle', $follows);
        $ids = fn (array $question, bool $exercise) => array_column(Questions::shown($question, 7, $exercise)['options'], 'id');

        $this->assertSame($order, $ids($written, true));
        $this->assertNotSame($order, $ids($shuffled, false));
        $this->assertSame($order, $ids($follows, false));
        $this->assertNotSame($order, $ids($follows, true));
    }

    public function test_half_written_in_the_editor_it_is_kept_as_a_draft_with_its_formula()
    {
        $user = User::factory()->create();
        $exercise = $this->exercise($user);

        $half = [...self::SUM, 'answer' => 'a +', 'where' => 'a > 1', 'vars' => ['a' => ['from' => 1, 'to' => 9]]];
        $kept = $this->actingAs($user)->patchJson(route('exercises.update', $exercise), ['questions' => [$half]])->assertOk()->json('questions.0');

        $this->assertArrayHasKey('draft', $kept);
        $this->assertSame('a +', $kept['answer']);
        $this->assertSame('a > 1', $kept['where']);
        $this->assertSame(['from' => 1, 'to' => 9], $kept['vars']['a']);
    }

    public function test_its_writer_previews_new_numbers_or_is_told_what_is_wrong()
    {
        $user = User::factory()->create();
        $exercise = $this->exercise($user);
        $this->actingAs($user);

        $shown = $this->postJson(route('exercises.preview', $exercise), ['question' => self::SUM])->assertOk();
        $this->assertMatchesRegularExpression('/a = \d+, b = \d+, who = (Mali|Niran)/', $shown->json('values'));
        $this->assertStringNotContainsString('{{', (string) $shown->getContent());
        $this->assertMatchesRegularExpression('/^\d+$/', $shown->json('solution.words'));

        $this->postJson(route('exercises.preview', $exercise), ['question' => [...self::SUM, 'answer' => 'a + nope']])
            ->assertUnprocessable()->assertJsonPath('message', fn (string $message) => str_contains($message, 'nope') && ! str_starts_with($message, 'Question'));

        $this->actingAs(User::factory()->create())->postJson(route('exercises.preview', $exercise), ['question' => self::SUM])->assertForbidden();
    }

    public function test_its_writer_sees_words_drawn_with_each_value_by_name()
    {
        $user = User::factory()->create();
        $exercise = $this->exercise($user);
        $this->actingAs($user);

        $draw = fn (string $words, array $names = ['a', 'V', 'R', 'who', 'rate_pct']) => $this->postJson(route('exercises.words', $exercise), ['items' => [['words' => $words, 'names' => $names]]])
            ->assertOk()->json('docs.0');
        $first = fn (array $doc) => $doc['content'][0]['content'][0];
        $read = fn (array $doc) => implode('', array_column($doc['content'][0]['content'], 'text'));

        // A name, and a formula as itself: neither taken as Markdown
        $this->assertSame('a and who', $read($draw('{{a}} and {{who}}')));
        $this->assertSame('V * R * 2', $read($draw('{{= V * R * 2}}')));

        // In maths, a letter as maths and the rest as words, whatever they hold
        $mark = fn (string $latex) => '\htmlClass{chat-doc-value}{'.$latex.'}';
        $this->assertSame('2^{ '.$mark('a').' }', $first($draw('$2^{ {{a}} }$'))['attrs']['latex']);
        $this->assertSame($mark('\text{rate\_pct}'), $first($draw('${{rate_pct}}$'))['attrs']['latex']);
        $this->assertSame('x = '.$mark('\text{V \% 2}'), $first($draw('$x = {{= V % 2}}$'))['attrs']['latex']);

        // A value stands apart from the words round it, keeping theirs
        $parts = $draw('Take **{{a}} now** and {{nope}}')['content'][0]['content'];
        $this->assertSame(['Take ', 'a', ' now', ' and ', '{{nope}}'], array_column($parts, 'text'));
        $this->assertSame([['type' => 'bold'], ['type' => 'value']], $parts[1]['marks']);
        $this->assertSame([['type' => 'bold']], $parts[2]['marks']);
        $this->assertArrayNotHasKey('marks', $parts[4]);

        // A slip shows
        $this->assertSame('{{nope}}', $read($draw('{{nope}}')));
        $this->assertSame('{{= V +}}', $read($draw('{{= V +}}')));
        $this->assertSame('{{a}}', $read($draw('{{a}}', [])));

        // Money stays money, with or without a value in it
        $this->assertSame('$6 million and $7 million', $read($draw('$6 million and $7 million')));
        $this->assertSame('$a-$V', $read($draw('${{a}}-${{V}}')));

        $this->assertNull($draw(''));

        $this->actingAs(User::factory()->create())->postJson(route('exercises.words', $exercise), ['items' => [['words' => 'x']]])->assertForbidden();
    }

    public function test_an_agent_writes_them_its_writers_read_the_formulas_and_a_viewer_never_does()
    {
        $owner = User::factory()->create();
        $viewer = User::factory()->create();
        $project = Project::start($owner, 'Course');
        $project->members()->attach($viewer, ['role' => Project::VIEWER]);

        UserServer::actingAs($owner)->tool(CreateExercise::class, ['title' => 'Sums', 'project' => $project->ref_id, 'questions' => [self::SUM]])->assertOk();
        $exercise = $project->exercises()->sole();

        UserServer::actingAs($owner)->tool(GetExercise::class, ['ref_id' => $exercise->ref_id, 'project' => $project->ref_id])
            ->assertOk()
            ->assertStructuredContent(fn (AssertableJson $json) => $json
                ->where('questions.0.answer', 'a + b')
                ->where('questions.0.vars.a', ['from' => 1, 'to' => 9000, 'step' => 1])
                ->etc());

        UserServer::actingAs($viewer)->tool(GetExercise::class, ['ref_id' => $exercise->ref_id, 'project' => $project->ref_id])
            ->assertOk()
            ->assertStructuredContent(function (AssertableJson $json) {
                $question = $json->toArray()['questions'][0];
                $this->assertStringNotContainsString('{{', (string) json_encode($question));
                $this->assertArrayNotHasKey('vars', $question);
                $this->assertMatchesRegularExpression('/adds \d+ and \d+/', $question['prompt']);
                $json->etc();
            });

        UserServer::actingAs($owner)->tool(CreateExercise::class, ['title' => 'Bad', 'project' => $project->ref_id, 'questions' => [[...self::SUM, 'answer' => 'a + nope']]])
            ->assertHasErrors(['Question 1']);
        $this->assertSame(1, $project->exercises()->count());
    }

    public function test_paper_and_an_export_have_one_draw_and_only_its_writers_get_how_it_is_written()
    {
        $user = User::factory()->create();
        $exercise = $this->exercise($user);

        $students = Portable::markdown($exercise, false);
        $this->assertStringNotContainsString('{{', $students);
        $this->assertStringNotContainsString('a + b', $students);
        $this->assertMatchesRegularExpression('/adds \d+ and \d+/', $students);

        $writers = Portable::markdown($exercise, true);
        $this->assertStringNotContainsString('{{', $writers);
        $this->assertStringContainsString('Changes each try: `a` 1 to 9000; `b` 1 to 9000; `who` one of Mali, Niran; answer `a + b`', $writers);

        // On paper, the answer to the numbers it shows
        $doing = Doing::of($exercise, $user, true);
        [$a, $b] = $this->numbersIn($doing['questions'][0]['prompt']);
        $this->assertSame((string) ($a + $b), $doing['key']['q-sum']['words']);
        $this->assertStringNotContainsString('{{', (string) json_encode($doing));
    }
}
