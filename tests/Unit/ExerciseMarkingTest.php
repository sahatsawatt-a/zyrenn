<?php

namespace Tests\Unit;

use App\Support\Exercise\ExerciseProblem;
use App\Support\Exercise\Marking;
use App\Support\Exercise\Questions;
use PHPUnit\Framework\Attributes\DataProvider;
use PHPUnit\Framework\TestCase;

/**
 * Each kind of question checked as the server checks it: a number within its
 * tolerance, words without minding case, spaces or punctuation, Thai or
 * English, an order, pairs; and questions written wrong refused by number.
 */
class ExerciseMarkingTest extends TestCase
{
    /** @return array<string, mixed> */
    private function one(array $question): array
    {
        return Questions::clean([$question])[0];
    }

    /** @return array<string, array{mixed, bool}> */
    public static function numbers(): array
    {
        return [
            'exact' => [4700, true],
            'within 5%' => ['4.9k', true],
            'a comma for a point' => ['4,5k', true],
            'thousands' => ['4,700', true],
            'its unit after it' => ['4700 Ω', true],
            'kilo with its unit' => ['4.7kΩ', true],
            'thai digits' => ['๔๗๐๐', true],
            'too far' => ['5000', false],
            'not a number' => ['lots', false],
        ];
    }

    #[DataProvider('numbers')]
    public function test_a_number_within_its_tolerance_as_a_percent(mixed $given, bool $right)
    {
        $question = $this->one(['kind' => 'number', 'prompt' => 'R?', 'answer' => 4700, 'tolerance' => 5, 'tolerance_kind' => 'percent', 'unit' => 'Ω']);

        $this->assertSame($right, Marking::right($question, $given));
    }

    public function test_a_number_within_an_amount_and_one_exactly()
    {
        $amount = $this->one(['kind' => 'number', 'prompt' => 'V?', 'answer' => 3.3, 'tolerance' => 0.1]);
        $exact = $this->one(['kind' => 'number', 'prompt' => 'Sum?', 'answer' => 0.3]);

        $this->assertTrue(Marking::right($amount, '3.39'));
        $this->assertFalse(Marking::right($amount, '3.45'));
        $this->assertTrue(Marking::right($exact, 0.1 + 0.2));
        $this->assertFalse(Marking::right($exact, '0.31'));
    }

    public function test_words_are_matched_without_case_spaces_or_punctuation()
    {
        $question = $this->one(['kind' => 'text', 'prompt' => 'Which law?', 'accepted' => ["Ohm's law", 'กฎของโอห์ม']]);

        $this->assertTrue(Marking::right($question, 'ohms LAW'));
        $this->assertTrue(Marking::right($question, '  Ohm’s   law. '));
        $this->assertTrue(Marking::right($question, 'กฎ ของ โอห์ม'));
        $this->assertTrue(Marking::right($question, 'ＯＨＭＳ ＬＡＷ'));
        $this->assertFalse(Marking::right($question, "Kirchhoff's law"));
    }

    public function test_one_choice_several_and_true_or_false()
    {
        $choice = $this->one(['kind' => 'choice', 'prompt' => 'Which?', 'options' => [['text' => 'A', 'right' => true], ['text' => 'B']]]);
        $choices = $this->one(['kind' => 'choices', 'prompt' => 'Which?', 'options' => [['text' => 'A', 'right' => true], ['text' => 'B'], ['text' => 'C', 'right' => true]]]);
        $truth = $this->one(['kind' => 'truefalse', 'prompt' => 'So?', 'answer' => false]);
        [$a, $b, $c] = array_column($choices['options'], 'id');

        $this->assertTrue(Marking::right($choice, $choice['options'][0]['id']));
        $this->assertFalse(Marking::right($choice, $choice['options'][1]['id']));
        $this->assertFalse(Marking::right($choice, 'not-an-option'));
        $this->assertTrue(Marking::right($choices, [$c, $a]));
        $this->assertFalse(Marking::right($choices, [$a]));
        $this->assertFalse(Marking::right($choices, [$a, $b, $c]));
        $this->assertTrue(Marking::right($truth, false));
        $this->assertFalse(Marking::right($truth, 'false'));
    }

    public function test_an_order_and_pairs()
    {
        $order = $this->one(['kind' => 'order', 'prompt' => 'Order', 'items' => ['Measure', 'Cut', 'Solder']]);
        $match = $this->one(['kind' => 'match', 'prompt' => 'Match', 'pairs' => [['left' => 'LED', 'right' => 'Light'], ['left' => 'Buzzer', 'right' => 'Sound']]]);
        $ids = array_column($order['items'], 'id');
        [$led, $buzzer] = $match['pairs'];

        $this->assertTrue(Marking::right($order, $ids));
        $this->assertFalse(Marking::right($order, array_reverse($ids)));
        $this->assertFalse(Marking::right($order, [$ids[0], $ids[1]]));
        $this->assertTrue(Marking::right($match, [$led['id'] => $led['rid'], $buzzer['id'] => $buzzer['rid']]));
        $this->assertFalse(Marking::right($match, [$led['id'] => $buzzer['rid'], $buzzer['id'] => $led['rid']]));
        // What is chosen between never gives the answer away
        $this->assertNotContains($led['id'], array_column($match['pairs'], 'rid'));
    }

    public function test_what_is_shown_has_no_answer_and_an_order_never_comes_in_order()
    {
        $question = $this->one(['kind' => 'order', 'prompt' => 'Order', 'items' => ['a', 'b']]);

        foreach (range(1, 20) as $seed) {
            $shown = Questions::shown($question, $seed, false);
            $this->assertNotSame(array_column($question['items'], 'id'), array_column($shown['items'], 'id'));
        }

        $choice = $this->one(['kind' => 'choice', 'prompt' => 'Which?', 'options' => [['text' => 'A', 'right' => true], ['text' => 'B']]]);
        $this->assertStringNotContainsString('right', (string) json_encode(Questions::shown($choice, 1, true)));
    }

    public function test_a_written_answer_is_right_only_when_the_doer_says_they_had_it()
    {
        $question = $this->one(['kind' => 'written', 'prompt' => 'Sense, think, act in a lift?', 'answer' => "Sense: the floor buttons.\n\nThink: its controller. Act: the motor."]);

        $this->assertTrue(Marking::right($question, ['text' => 'buttons, a controller, a motor', 'had' => true]));
        $this->assertFalse(Marking::right($question, ['text' => 'buttons, a controller, a motor', 'had' => false]));
        // Written but not yet said: not right, though an answer it takes
        $this->assertFalse(Marking::right($question, ['text' => 'buttons']));
        $this->assertTrue(Marking::fits($question, ['text' => 'buttons']));

        foreach ([
            'words alone' => 'buttons',
            'had not a truth' => ['text' => 'buttons', 'had' => 'yes'],
            'something else besides' => ['text' => 'buttons', 'had' => true, 'right' => true],
            'too long' => ['text' => str_repeat('a', 5001), 'had' => true],
            'nothing written' => ['had' => true],
        ] as $why => $given) {
            $this->assertFalse(Marking::fits($question, $given), $why);
        }

        // The model answer goes out only as a solution, never with the question
        $shown = (string) json_encode(Questions::shown($question, 1, true));
        $this->assertStringNotContainsString('floor buttons', $shown);
        $this->assertStringNotContainsString('"answer"', $shown);
        $this->assertStringContainsString('floor buttons', (string) json_encode(Questions::solution($question)['model'] ?? null));
    }

    public function test_a_written_question_without_its_model_answer_is_a_draft()
    {
        $given = [['kind' => 'written', 'prompt' => 'Sense, think, act?', 'answer' => '  ', 'why' => 'See lesson 1.']];

        try {
            Questions::clean($given);
            $this->fail('A written question with no model answer was kept.');
        } catch (ExerciseProblem $problem) {
            $this->assertStringContainsString('no model answer', $problem->getMessage());
        }

        $kept = Questions::clean($given, drafts: true)[0];
        $this->assertSame('written', $kept['kind']);
        $this->assertSame('', $kept['answer']);
        $this->assertSame('See lesson 1.', $kept['why']);
        $this->assertStringContainsString('no model answer', $kept['draft']);
        $this->assertSame([], Questions::live([$kept]));
    }

    public function test_a_question_written_wrong_is_refused_by_its_number_or_kept_as_a_draft()
    {
        $wrong = [
            ['kind' => 'truefalse', 'prompt' => 'Fine', 'answer' => true],
            ['kind' => 'choice', 'prompt' => 'Two right', 'options' => [['text' => 'A', 'right' => true], ['text' => 'B', 'right' => true]]],
        ];

        try {
            Questions::clean($wrong);
            $this->fail('A choice with two right options was kept.');
        } catch (ExerciseProblem $problem) {
            $this->assertStringStartsWith('Question 2:', $problem->getMessage());
        }

        $kept = Questions::clean($wrong, drafts: true);
        $this->assertArrayNotHasKey('draft', $kept[0]);
        $this->assertStringContainsString('one right option', $kept[1]['draft']);
        $this->assertCount(1, Questions::live($kept));
    }
}
