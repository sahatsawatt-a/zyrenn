<?php

namespace Tests\Feature;

use App\Models\Exercise\Exercise;
use App\Models\Exercise\ExerciseAttempt;
use App\Models\User;
use App\Support\Exercise\Attempts;
use App\Support\Exercise\ExerciseProblem;
use App\Support\Exercise\Marking;
use App\Support\Exercise\PartialMarks;
use App\Support\Exercise\Questions;
use App\Support\Exercise\Results;
use App\Support\Exercise\Values;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Testing\TestResponse;
use PHPUnit\Framework\Attributes\DataProvider;
use Tests\TestCase;

/**
 * Part of a question's points (#138), set per question: for several choices,
 * points per right choice less a penalty per wrong one, never below nothing;
 * a number's bands, a share of its points; a match's points per pair. A
 * question without it scores exactly as it always has.
 */
class ExercisePartialMarksTest extends TestCase
{
    use RefreshDatabase;

    /** Every kind, none with part marks, each with a wrong answer and a right one. */
    private const EVERY_KIND = [
        ['id' => 'q-one', 'kind' => 'choice', 'prompt' => 'One', 'points' => 2, 'options' => [['id' => 'o-a', 'text' => 'A', 'right' => true], ['id' => 'o-b', 'text' => 'B']]],
        ['id' => 'q-many', 'kind' => 'choices', 'prompt' => 'Many', 'points' => 3, 'options' => [['id' => 'm-a', 'text' => 'A', 'right' => true], ['id' => 'm-b', 'text' => 'B', 'right' => true], ['id' => 'm-c', 'text' => 'C']]],
        ['id' => 'q-tf', 'kind' => 'truefalse', 'prompt' => 'True?', 'answer' => true],
        ['id' => 'q-num', 'kind' => 'number', 'prompt' => 'Ten?', 'points' => 4, 'answer' => 10, 'tolerance' => 1, 'tolerance_kind' => 'percent'],
        ['id' => 'q-text', 'kind' => 'text', 'prompt' => 'Ohm?', 'accepted' => ['Ohm']],
        ['id' => 'q-order', 'kind' => 'order', 'prompt' => 'Order', 'items' => [['id' => 'i-1', 'text' => 'One'], ['id' => 'i-2', 'text' => 'Two'], ['id' => 'i-3', 'text' => 'Three']]],
        ['id' => 'q-match', 'kind' => 'match', 'prompt' => 'Match', 'points' => 3, 'pairs' => [['id' => 'p-1', 'left' => 'L1', 'right' => 'R1', 'rid' => 'r-1'], ['id' => 'p-2', 'left' => 'L2', 'right' => 'R2', 'rid' => 'r-2'], ['id' => 'p-3', 'left' => 'L3', 'right' => 'R3', 'rid' => 'r-3']]],
        ['id' => 'q-written', 'kind' => 'written', 'prompt' => 'Why?', 'answer' => 'Because.'],
    ];

    /** Answers half right, which part marks would give something for. */
    private const NEARLY = [
        'q-one' => 'o-b',
        'q-many' => ['m-a'],
        'q-tf' => false,
        'q-num' => '10.3',
        'q-text' => 'Ohms lawyer',
        'q-order' => ['i-1', 'i-3', 'i-2'],
        'q-match' => ['p-1' => 'r-1', 'p-2' => 'r-3', 'p-3' => 'r-2'],
        'q-written' => ['text' => 'Hmm', 'had' => false],
    ];

    private const RIGHT = [
        'q-one' => 'o-a',
        'q-many' => ['m-b', 'm-a'],
        'q-tf' => true,
        'q-num' => '10.05',
        'q-text' => 'ohm',
        'q-order' => ['i-1', 'i-2', 'i-3'],
        'q-match' => ['p-1' => 'r-1', 'p-2' => 'r-2', 'p-3' => 'r-3'],
        'q-written' => ['text' => 'Because', 'had' => true],
    ];

    protected function setUp(): void
    {
        parent::setUp();

        $this->withoutVite();
    }

    /** @param  list<array<string, mixed>>  $questions */
    private function exercise(User $owner, array $questions, array $settings = []): Exercise
    {
        $exercise = (new Exercise(['title' => 'Marks']))->ownedBy($owner, $owner);
        $exercise->questions = Questions::clean($questions);
        $exercise->settings = $settings;
        $exercise->save();

        return $exercise;
    }

    /** A try kept as one is, answered and then handed in. */
    private function handedIn(Exercise $exercise, User $who, array $answers): ExerciseAttempt
    {
        $attempt = Attempts::start($exercise, $who);
        $attempt->answers = $answers;
        $attempt->save();
        Attempts::finish($attempt, $exercise);

        return $attempt->refresh();
    }

    private function answer(User $user, Exercise $exercise, int $attempt, string $question, mixed $answer): TestResponse
    {
        return $this->actingAs($user)->putJson(route('exercises.attempts.answer', ['exercise' => $exercise, 'attempt' => $attempt, 'question' => $question]), ['answer' => $answer]);
    }

    public function test_a_question_without_the_setting_scores_exactly_as_before_in_every_kind()
    {
        $owner = User::factory()->create();
        $exercise = $this->exercise($owner, self::EVERY_KIND);

        // Kept as it always was: nothing new in a question that doesn't ask for it
        foreach ($exercise->questions as $question) {
            $this->assertArrayNotHasKey('partial', $question);
        }

        // All or nothing, whole numbers, as `right ? points : 0` always gave
        foreach ([self::NEARLY, self::RIGHT, []] as $answers) {
            foreach ($exercise->live() as $question) {
                $given = $answers[$question['id']] ?? null;
                $right = Marking::right($question, $given);
                $this->assertSame(['right' => $right, 'points' => $right ? $question['points'] : 0], Marking::mark($question, $given), $question['id']);
            }
        }

        $nearly = $this->handedIn($exercise, $owner, self::NEARLY);
        $this->assertSame(0, $nearly->score);
        $this->assertSame(0, $nearly->percent);
        $this->assertSame(0, $nearly->shown()['score']);

        // One stored the old way, handed in, read back the same
        $right = $this->handedIn($exercise, User::factory()->create(), self::RIGHT);
        $this->assertSame(16, $exercise->total());
        $this->assertSame(16, $right->score);
        $this->assertSame(16, $right->shown()['score']);
        $this->assertSame(100, $right->percent);

        $mixed = $this->handedIn($exercise, User::factory()->create(), [...self::NEARLY, 'q-num' => '10.1', 'q-match' => self::RIGHT['q-match']]);
        $this->assertSame(7, $mixed->score);
        $this->assertSame((int) floor(7 * 100 / 16), $mixed->percent);
        $this->assertTrue(array_all($mixed->marks, fn (array $mark) => is_int($mark['points'])));
    }

    /**
     * Several choices: A, B and C right, D and E wrong, worth 3, a point for each
     * right one and one off for each wrong one.
     *
     * @return array<string, array{0: list<string>|null, 1: int|float, 2: bool}>
     */
    public static function choicesCases(): array
    {
        return [
            'all of them' => [['x-a', 'x-b', 'x-c'], 3, true],
            'two right' => [['x-a', 'x-b'], 2, false],
            'two right, one wrong' => [['x-a', 'x-b', 'x-d'], 1, false],
            'all right, one wrong' => [['x-a', 'x-b', 'x-c', 'x-d'], 2, false],
            'one right, two wrong: never below nothing' => [['x-a', 'x-d', 'x-e'], 0, false],
            'only wrong' => [['x-d', 'x-e'], 0, false],
            'nothing chosen' => [[], 0, false],
            'not answered' => [null, 0, false],
            'one taken away since' => [['x-a', 'x-b', 'gone'], 2, false],
        ];
    }

    /** @param  list<string>|null  $answer */
    #[DataProvider('choicesCases')]
    public function test_several_choices_give_points_for_each_right_one_less_a_penalty_never_below_nothing(?array $answer, int|float $points, bool $right)
    {
        [$question] = Questions::clean([[
            'id' => 'q-many', 'kind' => 'choices', 'prompt' => 'Which?', 'points' => 3,
            'options' => [
                ['id' => 'x-a', 'text' => 'A', 'right' => true], ['id' => 'x-b', 'text' => 'B', 'right' => true], ['id' => 'x-c', 'text' => 'C', 'right' => true],
                ['id' => 'x-d', 'text' => 'D'], ['id' => 'x-e', 'text' => 'E'],
            ],
            'partial' => ['each' => 1, 'penalty' => 1],
        ]]);

        $this->assertSame(['each' => 1, 'penalty' => 1], $question['partial']);
        $this->assertSame(['right' => $right, 'points' => $points], Marking::mark($question, $answer));
    }

    public function test_points_shared_evenly_come_to_two_places_and_the_whole_question_is_its_points()
    {
        [$question] = Questions::clean([[
            'kind' => 'choices', 'prompt' => 'Which?', 'points' => 1,
            'options' => [['id' => 'x-a', 'text' => 'A', 'right' => true], ['id' => 'x-b', 'text' => 'B', 'right' => true], ['id' => 'x-c', 'text' => 'C', 'right' => true], ['id' => 'x-d', 'text' => 'D']],
            'partial' => ['penalty' => 0.5],
        ]]);

        $this->assertSame(0.33, Marking::mark($question, ['x-a'])['points']);
        $this->assertSame(0.67, Marking::mark($question, ['x-a', 'x-b'])['points']);
        // 2/3 less a half
        $this->assertSame(0.17, Marking::mark($question, ['x-a', 'x-b', 'x-d'])['points']);
        $this->assertSame(1, Marking::mark($question, ['x-a', 'x-b', 'x-c'])['points']);

        // More for each than it is worth stops at its worth
        [$over] = Questions::clean([[...$question, 'partial' => ['each' => 5]]]);
        $this->assertSame(['right' => false, 'points' => 1], Marking::mark($over, ['x-a', 'x-b', 'x-d']));
    }

    public function test_a_number_earns_the_share_of_the_best_band_it_falls_in()
    {
        [$question] = Questions::clean([[
            'kind' => 'number', 'prompt' => 'How many volts?', 'points' => 4, 'answer' => 200, 'tolerance' => 1, 'tolerance_kind' => 'percent', 'unit' => 'V',
            'partial' => ['bands' => [['within' => 10, 'share' => 25], ['within' => 5, 'share' => 50]]],
        ]]);

        // Kept from the nearest out
        $this->assertSame([['within' => 5, 'share' => 50], ['within' => 10, 'share' => 25]], $question['partial']['bands']);

        foreach (['202' => [true, 4], '198' => [true, 4], '209' => [false, 2], '190' => [false, 2], '211 V' => [false, 1], '180' => [false, 1], '179' => [false, 0], 'lots' => [false, 0]] as $given => [$right, $points]) {
            $this->assertSame(['right' => $right, 'points' => $points], Marking::mark($question, (string) $given), "{$given}");
        }

        $this->assertSame('200 V (± 1%); 50% of the points within 5%; 25% of the points within 10%', Questions::answerWords($question));

        // An amount, in its unit
        [$amount] = Questions::clean([[
            'kind' => 'number', 'prompt' => 'Ohms?', 'points' => 2, 'answer' => 4.7, 'tolerance' => 0.1, 'unit' => 'kΩ',
            'partial' => ['bands' => [['within' => 0.5, 'share' => 50]]],
        ]]);
        $this->assertSame(1, Marking::mark($amount, '4.3')['points']);
        $this->assertSame(1, Marking::mark($amount, '5.2 kΩ')['points']);
        $this->assertSame(0, Marking::mark($amount, '5.3')['points']);
    }

    public function test_a_band_is_measured_against_the_value_that_try_was_asked()
    {
        $owner = User::factory()->create();
        $exercise = $this->exercise($owner, [[
            'id' => 'q-times', 'kind' => 'number', 'prompt' => '{{a}} times ten?', 'points' => 2,
            'vars' => ['a' => ['from' => 10, 'to' => 99]], 'answer' => 'a * 10', 'tolerance' => 0, 'tolerance_kind' => 'percent',
            'partial' => ['bands' => [['within' => 5, 'share' => 50]]],
        ]]);

        $first = Attempts::start($exercise, $owner);
        $a = (float) $first->drawn['q-times']['a'];
        // Another try's value, far from this one's
        $other = $a >= 50 ? $a - 30 : $a + 30;

        // 3% off this try's answer: half; this answer to the other value: nothing
        $this->answer($owner, $exercise, $first->id, 'q-times', (string) ($a * 10 * 1.03))->assertOk()
            ->assertJsonPath('right', false)
            ->assertJsonPath('points', 1);

        $this->actingAs($owner)->postJson(route('exercises.attempts.finish', ['exercise' => $exercise, 'attempt' => $first->id]))->assertOk()
            ->assertJsonPath('attempt.score', 1)
            ->assertJsonPath('attempt.percent', 50);

        $question = Values::asked($exercise->live()[0], 1, ['a' => $other]);
        $this->assertSame(0, Marking::mark($question, (string) ($a * 10 * 1.03))['points']);
        $this->assertSame(2, Marking::mark($question, (string) ($other * 10))['points']);
    }

    public function test_a_match_gives_points_for_each_pair()
    {
        $partial = array_map(fn (array $question) => $question['id'] === 'q-match' ? [...$question, 'partial' => true] : $question, self::EVERY_KIND);
        [, , , , , , $match] = Questions::clean($partial);

        $this->assertSame(['each' => null], $match['partial']);
        $this->assertSame(['right' => false, 'points' => 1], Marking::mark($match, self::NEARLY['q-match']));
        $this->assertSame(['right' => false, 'points' => 2], Marking::mark($match, ['p-1' => 'r-1', 'p-2' => 'r-2']));
        $this->assertSame(['right' => true, 'points' => 3], Marking::mark($match, self::RIGHT['q-match']));
        $this->assertSame(0, Marking::mark($match, 'nonsense')['points']);
    }

    public function test_a_score_adds_up_in_hundredths_and_its_percent_with_it()
    {
        $owner = User::factory()->create();
        $third = fn (string $id) => [
            'id' => $id, 'kind' => 'choices', 'prompt' => 'Which?', 'points' => 1,
            'options' => [['id' => 'x-a', 'text' => 'A', 'right' => true], ['id' => 'x-b', 'text' => 'B', 'right' => true], ['id' => 'x-c', 'text' => 'C', 'right' => true], ['id' => 'x-d', 'text' => 'D']],
            'partial' => true,
        ];
        $exercise = $this->exercise($owner, [$third('q-1'), $third('q-2'), $third('q-3')]);

        // 0.67 + 0.67 + 0.67 = 2.01, not 2.0100000000000002
        $try = $this->handedIn($exercise, $owner, ['q-1' => ['x-a', 'x-b'], 'q-2' => ['x-b', 'x-c'], 'q-3' => ['x-a', 'x-c']]);
        $this->assertSame(2.01, $try->shown()['score']);
        $this->assertSame(2, $try->score);
        $this->assertSame(3, $try->total);
        $this->assertSame(67, $try->percent);

        // 1 + 1 + 0.67 = 2.67: 89%, rounded down as every score is
        $two = $this->handedIn($exercise, User::factory()->create(), ['q-1' => ['x-a', 'x-b', 'x-c'], 'q-2' => ['x-a', 'x-b', 'x-c'], 'q-3' => ['x-a', 'x-c']]);
        $this->assertSame(2.67, $two->shown()['score']);
        $this->assertSame(89, $two->percent);

        // Whole after all: a whole number again
        $this->assertSame(3, PartialMarks::sum([['points' => 0.5], ['points' => 2.5]]));
        $this->assertSame(99, Attempts::percent(2.97, 3));
        $this->assertSame(33, Attempts::percent(1, 3));
    }

    public function test_results_and_the_spreadsheet_show_points_earned_out_of_points_possible()
    {
        $owner = User::factory()->create();
        $student = User::factory()->create(['name' => 'Malee', 'email' => 'malee@example.com']);
        $exercise = $this->exercise($owner, [
            ['id' => 'q-num', 'kind' => 'number', 'prompt' => 'Ten?', 'points' => 3, 'answer' => 10, 'partial' => ['bands' => [['within' => 1, 'share' => 50]]]],
            ['id' => 'q-tf', 'kind' => 'truefalse', 'prompt' => 'True?', 'answer' => true],
        ]);

        $this->handedIn($exercise, $student, ['q-num' => '10.5', 'q-tf' => true]);

        $results = Results::of($exercise);
        $this->assertTrue($results['partial']);
        $this->assertSame(2.5, $results['people'][0]['best']['score']);
        $this->assertSame(4, $results['people'][0]['best']['total']);
        $this->assertSame(62, $results['people'][0]['best']['percent']);
        $this->assertSame(['right' => 0, 'partly' => 1, 'points' => 3, 'of' => 1], array_intersect_key($results['questions'][0], ['right' => 1, 'partly' => 1, 'points' => 1, 'of' => 1]));

        [$head, $row] = explode("\r\n", Results::csv($exercise));
        $this->assertStringEndsWith('Q1 (of 3),Q2 (of 1)', $head);
        $this->assertStringStartsWith('Malee,malee@example.com,no,1,2.5,4,62,62,no,', $row);
        $this->assertStringEndsWith(',1.5,1', $row);

        // Without part marks the sheet is as it was: 1 for right, 0 for wrong
        $plain = $this->exercise($owner, [self::EVERY_KIND[2]]);
        $this->handedIn($plain, $student, ['q-tf' => true]);
        $this->assertFalse(Results::of($plain)['partial']);
        $this->assertStringEndsWith(',Q1', explode("\r\n", Results::csv($plain))[0]);
    }

    public function test_the_doer_sees_part_marks_where_they_see_scores_and_a_penalty_before_choosing()
    {
        $owner = User::factory()->create();
        $exercise = $this->exercise($owner, [[
            'id' => 'q-many', 'kind' => 'choices', 'prompt' => 'Which?', 'points' => 2,
            'options' => [['id' => 'x-a', 'text' => 'A', 'right' => true], ['id' => 'x-b', 'text' => 'B', 'right' => true], ['id' => 'x-c', 'text' => 'C']],
            'partial' => ['penalty' => 0.5],
        ]]);

        $doing = $this->actingAs($owner)->getJson(route('exercises.doing', $exercise))->assertOk();
        $doing->assertJsonPath('questions.0.penalty', 0.5);
        $this->assertArrayNotHasKey('partial', $doing->json('questions.0'));

        $attempt = $this->actingAs($owner)->postJson(route('exercises.attempts.store', $exercise))->json('attempt.id');
        $this->answer($owner, $exercise, $attempt, 'q-many', ['x-a'])->assertOk()
            ->assertJsonPath('right', false)
            ->assertJsonPath('points', 1);

        $this->actingAs($owner)->postJson(route('exercises.attempts.finish', ['exercise' => $exercise, 'attempt' => $attempt]))->assertOk()
            ->assertJsonPath('attempt.score', 1)
            ->assertJsonPath('mine.best.score', 1)
            ->assertJsonPath('mine.best.percent', 50);

        // A note's public link, nothing kept: the same
        $plain = $this->exercise($owner, [[...$exercise->questions[0], 'partial' => ['penalty' => 0.25]]]);
        $checked = Attempts::check($plain, ['q-many' => ['x-a', 'x-c']], true);
        $this->assertSame(0.75, $checked['attempt']['score']);
        $this->assertSame(37, $checked['attempt']['percent']);
    }

    /** @return array<string, array{0: array<string, mixed>, 1: string}> */
    public static function refused(): array
    {
        $number = ['kind' => 'number', 'prompt' => 'Ten?', 'answer' => 10, 'tolerance' => 2];
        $choices = ['kind' => 'choices', 'prompt' => 'Which?', 'options' => [['text' => 'A', 'right' => true], ['text' => 'B']]];

        return [
            'not its kind' => [['kind' => 'truefalse', 'prompt' => 'True?', 'answer' => true, 'partial' => true], 'for several choices, a number, a match, blanks or a robot challenge'],
            'a band inside the tolerance' => [[...$number, 'partial' => ['bands' => [['within' => 2, 'share' => 50]]]], 'wider than its "tolerance"'],
            'a share of all of it' => [[...$number, 'partial' => ['bands' => [['within' => 5, 'share' => 100]]]], 'below 100'],
            'a wider band earning more' => [[...$number, 'partial' => ['bands' => [['within' => 5, 'share' => 25], ['within' => 9, 'share' => 50]]]], 'earns less'],
            'no bands' => [[...$number, 'partial' => true], '"bands"'],
            'a negative penalty' => [[...$choices, 'partial' => ['penalty' => -1]], '"penalty" is a number from 0 to 100'],
            'nothing for each' => [[...$choices, 'partial' => ['each' => 0]], 'above 0'],
        ];
    }

    #[DataProvider('refused')]
    public function test_part_marks_written_wrong_are_refused_saying_why_and_kept_as_a_draft(array $question, string $why)
    {
        try {
            Questions::clean([$question]);
            $this->fail('Kept: '.json_encode($question));
        } catch (ExerciseProblem $problem) {
            $this->assertStringContainsString($why, $problem->getMessage());
        }

        // The editor keeps it while it is being written, with what it lacks
        [$draft] = Questions::clean([$question], drafts: true);
        $this->assertStringContainsString($why, $draft['draft']);

        if (in_array($question['kind'], PartialMarks::KINDS, true)) {
            $this->assertArrayHasKey('partial', $draft);
        }
    }

    public function test_switched_off_it_is_gone_and_the_question_scores_all_or_nothing_again()
    {
        $choices = ['kind' => 'choices', 'prompt' => 'Which?', 'options' => [['id' => 'x-a', 'text' => 'A', 'right' => true], ['id' => 'x-b', 'text' => 'B', 'right' => true]]];

        [$off] = Questions::clean([[...$choices, 'partial' => null]]);
        $this->assertArrayNotHasKey('partial', $off);
        $this->assertSame(['right' => false, 'points' => 0], Marking::mark($off, ['x-a']));

        [$false] = Questions::clean([[...$choices, 'partial' => false]]);
        $this->assertArrayNotHasKey('partial', $false);
    }
}
