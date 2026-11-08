<?php

namespace App\Support\Exercise;

use Normalizer;

/**
 * Whether an answer to a question is right, on the server, where the right
 * answers are: one option, several (all of them and no others), true or
 * false, a number within the question's tolerance, words matched without
 * minding case, spaces or punctuation (Thai or English), an order, pairs;
 * and a written answer, right when the doer says they had it once they have
 * seen the model answer; and blanks, every one of them (Blanks). A question
 * is worth its points when it is wholly
 * right, nothing when not.
 */
final class Marking
{
    /** SI prefixes a number may be written with: "4.7k", "220 m". */
    private const PREFIXES = ['p' => 1e-12, 'n' => 1e-9, 'u' => 1e-6, 'µ' => 1e-6, 'μ' => 1e-6, 'm' => 1e-3, 'k' => 1e3, 'K' => 1e3, 'M' => 1e6, 'G' => 1e9];

    /** Thai digits, as Arabic ones. */
    private const THAI_DIGITS = ['๐' => '0', '๑' => '1', '๒' => '2', '๓' => '3', '๔' => '4', '๕' => '5', '๖' => '6', '๗' => '7', '๘' => '8', '๙' => '9'];

    /**
     * Whether an answer has the shape the question takes -- an option's id,
     * a list of them, a number -- before it is kept or checked.
     *
     * @param  array<string, mixed>  $question
     */
    public static function fits(array $question, mixed $answer): bool
    {
        return match ($question['kind']) {
            'choice' => is_string($answer) && in_array($answer, array_column($question['options'], 'id'), true),
            'choices' => is_array($answer) && array_is_list($answer) && self::strings($answer)
                && array_diff($answer, array_column($question['options'], 'id')) === [],
            'truefalse' => is_bool($answer),
            'number' => (is_int($answer) || is_float($answer) || is_string($answer)) && self::number($answer, $question['unit'] ?? '') !== null,
            'text' => is_string($answer) && mb_strlen($answer) <= 1000,
            'order' => is_array($answer) && array_is_list($answer) && self::strings($answer)
                && self::sameIds($answer, array_column($question['items'], 'id')),
            'match' => is_array($answer) && ! array_is_list($answer) && self::strings($answer)
                && array_diff(array_keys($answer), array_column($question['pairs'], 'id')) === []
                && array_diff(array_values($answer), array_column($question['pairs'], 'rid')) === [],
            // What they wrote, and once they have seen the model answer, whether they had it
            'written' => is_array($answer) && array_diff(array_keys($answer), ['text', 'had']) === []
                && is_string($answer['text'] ?? null) && mb_strlen($answer['text']) <= 5000
                && (! array_key_exists('had', $answer) || is_bool($answer['had'])),
            // What was typed in each blank, in order
            'blanks' => Blanks::fits($question, $answer),
            // Its programs handed in, each judged on the server (RobotQuestion)
            'robot' => RobotQuestion::fits($answer),
            default => false,
        };
    }

    /**
     * Whether the answer is right; one not given, or of the wrong shape, isn't.
     *
     * @param  array<string, mixed>  $question
     */
    public static function right(array $question, mixed $answer): bool
    {
        if ($answer === null || ! self::fits($question, $answer)) {
            return false;
        }

        return match ($question['kind']) {
            'choice', 'truefalse' => $answer === Questions::rightAnswer($question),
            'choices' => self::sameIds($answer, Questions::rightAnswer($question)),
            'number' => self::near((float) self::number($answer, $question['unit']), (float) $question['answer'], (float) $question['tolerance'], $question['tolerance_kind']),
            'text' => in_array(self::normal($answer), array_map(self::normal(...), $question['accepted']), true),
            'order' => array_values($answer) === Questions::rightAnswer($question),
            'match' => self::pairedRight($answer, Questions::rightAnswer($question)),
            'written' => ($answer['had'] ?? null) === true,
            'blanks' => ! in_array(false, Blanks::each($question, $answer), true),
            'robot' => (RobotQuestion::best($answer)['passed'] ?? false) === true,
            default => false,
        };
    }

    /**
     * What a question's answer is worth: its points when right. Not wholly
     * right, a question whose writer asked for it gives part of them
     * (PartialMarks); any other gives nothing, as it always has.
     *
     * @param  array<string, mixed>  $question
     * @return array{right: bool, points: int|float}
     */
    public static function mark(array $question, mixed $answer): array
    {
        $right = self::right($question, $answer);

        if ($right || ! isset($question['partial'])) {
            return ['right' => $right, 'points' => $right ? (int) $question['points'] : 0];
        }

        return ['right' => false, 'points' => PartialMarks::earned($question, $answer)];
    }

    /**
     * A number as written: "4.7", "4,7", "1,000", "4.7e3", "4.7k", "4.7 kΩ"
     * with the question's unit after it or not. Null when it isn't one.
     */
    public static function number(int|float|string $given, string $unit = ''): ?float
    {
        if (! is_string($given)) {
            return (float) $given;
        }

        $text = trim(strtr($given, self::THAI_DIGITS));

        // The question's own unit, written after it, says nothing more
        if ($unit !== '' && str_ends_with(mb_strtolower($text), mb_strtolower($unit))) {
            $text = trim(mb_substr($text, 0, mb_strlen($text) - mb_strlen($unit)));
        }

        $text = str_replace([' ', "\u{00A0}", '−'], ['', '', '-'], $text);

        // A comma is a thousands mark in "1,000" and a decimal one in "4,7"
        if (str_contains($text, ',')) {
            $text = str_contains($text, '.') || preg_match('/^-?\d{1,3}(,\d{3})+$/', $text)
                ? str_replace(',', '', $text)
                : str_replace(',', '.', $text);
        }

        if (is_numeric($text)) {
            return (float) $text;
        }

        if (preg_match('/^(-?\d+(?:\.\d+)?(?:e[-+]?\d+)?)(\p{L})$/ui', $text, $match) && isset(self::PREFIXES[$match[2]])) {
            return (float) $match[1] * self::PREFIXES[$match[2]];
        }

        return null;
    }

    /** Whether a number is within the tolerance of the answer, as an amount or a percent of it. */
    public static function near(float $given, float $answer, float $tolerance, string $kind): bool
    {
        $allowed = $kind === 'percent' ? abs($answer) * $tolerance / 100 : $tolerance;

        // A hair's breadth more, so 0.1 + 0.2 is 0.3
        return abs($given - $answer) <= $allowed + max(1e-9, abs($answer) * 1e-9);
    }

    /**
     * Words as they are compared: the same letters whatever their width,
     * lower case, Thai digits as Arabic ones, with no spaces, punctuation or
     * invisible marks -- so "Ohm's law" is "ohms law", and "กฎของโอห์ม" is
     * "กฎ ของ โอห์ม".
     */
    public static function normal(string $words): string
    {
        $words = Normalizer::normalize($words, Normalizer::FORM_KC) ?: $words;
        $words = mb_strtolower(strtr($words, self::THAI_DIGITS));

        return (string) preg_replace('/[\p{P}\p{Z}\p{Cf}\s]+/u', '', $words);
    }

    /**
     * @param  array<array-key, mixed>  $list
     */
    private static function strings(array $list): bool
    {
        return array_all($list, fn (mixed $one) => is_string($one));
    }

    /**
     * @param  array<array-key, mixed>  $given
     * @param  array<array-key, mixed>  $right
     */
    private static function sameIds(array $given, array $right): bool
    {
        $given = array_values(array_unique(array_map('strval', $given)));
        $right = array_values(array_map('strval', $right));
        sort($given);
        sort($right);

        return $given === $right;
    }

    /**
     * @param  array<array-key, mixed>  $given
     * @param  array<array-key, mixed>  $right
     */
    private static function pairedRight(array $given, array $right): bool
    {
        foreach ($right as $left => $rid) {
            if (($given[$left] ?? null) !== $rid) {
                return false;
            }
        }

        return true;
    }
}
