<?php

namespace App\Support\Exercise;

/**
 * Part of a question's points, for an answer not wholly right, when its writer
 * asks for that with "partial". A question without it is worth all or nothing,
 * and never comes here. Its kinds:
 *
 *     choices  {"each": 1, "penalty": 0.5}  points for each right choice, its
 *              points shared out evenly when "each" is left out, and what each
 *              wrong choice takes off
 *     match    {"each": 1}                  points for each pair, the same way
 *     blanks   {"each": 1}                  points for each blank right, the same way
 *     robot    true                        a share of its points by how far its
 *              best program got (its outcome's score, RobotQuestion)
 *     number   {"bands": [{"within": 5, "share": 50}]}  a share of its points
 *              when within so much of the answer, as its tolerance is written
 *              (an amount or a percent)
 *
 * Marking gives what a question came to; what it holds is the filled-in question
 * (Values::asked), so a band is measured against the value that try was asked.
 * Never below nothing, never above the question's points, and to two places: a
 * score is added up from these in hundredths, so it adds up as shown.
 */
final class PartialMarks
{
    /** The kinds that can take it. */
    public const KINDS = ['choices', 'match', 'number', 'blanks', 'robot'];

    public const MAX_BANDS = 5;

    // ------------------------------------------------------------- Writing

    /**
     * "partial" as given, checked and kept in one shape: nothing when it is
     * left out or switched off.
     *
     * @param  array<string, mixed>  $question  the question as kept so far
     * @param  callable(string): never  $say
     * @return array{partial?: array<string, mixed>}
     */
    public static function clean(mixed $given, array $question, callable $say): array
    {
        if ($given === null || $given === false) {
            return [];
        }

        $kind = $question['kind'];

        if (! in_array($kind, self::KINDS, true)) {
            $say('"partial" is for several choices, a number, a match, blanks or a robot challenge.');
        }

        $given = $given === true ? [] : $given;

        if (! is_array($given)) {
            $say('"partial" is a list of settings: see how each kind writes it.');
        }

        return ['partial' => match ($kind) {
            'choices' => [
                'each' => self::each($given, 'a right choice', $say),
                'penalty' => self::amount($given['penalty'] ?? 0, '"penalty"', $say),
            ],
            'match' => ['each' => self::each($given, 'a pair', $say)],
            'blanks' => ['each' => self::each($given, 'a blank', $say)],
            'number' => ['bands' => self::bands($given['bands'] ?? null, (float) $question['tolerance'], $say)],
            'robot' => ['score' => true],
        }];
    }

    /**
     * What is written so far, kept with a question still being written, as near
     * as its kind allows.
     *
     * @return array{partial?: array<string, mixed>}
     */
    public static function draft(mixed $given, string $kind): array
    {
        if (! in_array($kind, self::KINDS, true) || ($given !== true && ! is_array($given))) {
            return [];
        }

        $given = $given === true ? [] : $given;
        $number = fn (mixed $value) => is_numeric($value) ? abs($value + 0) : 0;
        $each = is_numeric($given['each'] ?? null) ? abs($given['each'] + 0) : null;

        return ['partial' => match ($kind) {
            'choices' => ['each' => $each, 'penalty' => $number($given['penalty'] ?? 0)],
            'match', 'blanks' => ['each' => $each],
            'number' => ['bands' => array_values(array_map(
                fn (mixed $band) => ['within' => $number(is_array($band) ? ($band['within'] ?? 0) : 0), 'share' => $number(is_array($band) ? ($band['share'] ?? 0) : 0)],
                array_slice(is_array($given['bands'] ?? null) ? $given['bands'] : [], 0, self::MAX_BANDS),
            ))],
            'robot' => ['score' => true],
        }];
    }

    /**
     * @param  array<array-key, mixed>  $given
     * @param  callable(string): never  $say
     */
    private static function each(array $given, string $what, callable $say): int|float|null
    {
        if (($given['each'] ?? null) === null) {
            return null;
        }

        $each = self::amount($given['each'], '"each"', $say);

        if ($each === 0) {
            $say("\"each\" is what {$what} earns: above 0, or left out to share its points evenly.");
        }

        return $each;
    }

    /**
     * Points written, to two places.
     *
     * @param  callable(string): never  $say
     */
    private static function amount(mixed $value, string $what, callable $say): int|float
    {
        if (! is_numeric($value) || (float) $value < 0 || (float) $value > 100) {
            $say("{$what} is a number from 0 to 100.");
        }

        return self::tidy((float) $value);
    }

    /**
     * Bands from the nearest out: each wider than its question's tolerance and
     * the band before it, and earning less.
     *
     * @param  callable(string): never  $say
     * @return list<array{within: int|float, share: int|float}>
     */
    private static function bands(mixed $bands, float $tolerance, callable $say): array
    {
        if (! is_array($bands) || $bands === [] || count($bands) > self::MAX_BANDS) {
            $say('"partial" for a number has "bands": 1 to '.self::MAX_BANDS.', each {"within", "share"}.');
        }

        $kept = [];

        foreach (array_values($bands) as $band) {
            $within = is_array($band) ? ($band['within'] ?? null) : null;
            $share = is_array($band) ? ($band['share'] ?? null) : null;

            if (! is_numeric($within) || ! is_numeric($share) || (float) $share <= 0 || (float) $share >= 100) {
                $say('a band is {"within": 5, "share": 50}: "share" is a percent of its points, above 0 and below 100.');
            }

            if ((float) $within <= $tolerance) {
                $say('a band for part of its points goes wider than its "tolerance", which earns them all.');
            }

            $kept[] = ['within' => $within + 0, 'share' => self::tidy((float) $share)];
        }

        usort($kept, fn (array $a, array $b) => $a['within'] <=> $b['within']);

        foreach ($kept as $at => $band) {
            if ($at > 0 && ((float) $band['within'] === (float) $kept[$at - 1]['within'] || $band['share'] >= $kept[$at - 1]['share'])) {
                $say('each wider band earns less than the one inside it.');
            }
        }

        return $kept;
    }

    // ------------------------------------------------------------- Marking

    /**
     * What an answer not wholly right to a question with "partial" comes to.
     *
     * @param  array<string, mixed>  $question  as it is asked (Values::asked)
     */
    public static function earned(array $question, mixed $answer): int|float
    {
        $worth = (float) $question['points'];

        $earned = match ($question['kind']) {
            'choices' => self::forChoices($question, $answer, $worth),
            'match' => self::forPairs($question, $answer, $worth),
            'number' => self::forNumber($question, $answer, $worth),
            'blanks' => self::forBlanks($question, $answer, $worth),
            'robot' => $worth * RobotQuestion::share($answer),
            default => 0.0,
        };

        return self::tidy(max(0.0, min($worth, $earned)));
    }

    /**
     * An option taken away since is neither right nor wrong.
     *
     * @param  array<string, mixed>  $question
     */
    private static function forChoices(array $question, mixed $answer, float $worth): float
    {
        if (! is_array($answer)) {
            return 0.0;
        }

        $rightness = array_column($question['options'], 'right', 'id');
        $rights = count(array_filter($rightness));
        $got = 0;
        $wrong = 0;

        foreach (array_unique(array_filter($answer, is_string(...))) as $id) {
            if (isset($rightness[$id])) {
                $rightness[$id] ? $got++ : $wrong++;
            }
        }

        $each = $question['partial']['each'] ?? ($rights > 0 ? $worth / $rights : 0);

        return $got * $each - $wrong * (float) ($question['partial']['penalty'] ?? 0);
    }

    /**
     * @param  array<string, mixed>  $question
     */
    private static function forPairs(array $question, mixed $answer, float $worth): float
    {
        if (! is_array($answer) || $question['pairs'] === []) {
            return 0.0;
        }

        $got = count(array_filter($question['pairs'], fn (array $pair) => ($answer[$pair['id']] ?? null) === $pair['rid']));

        return $got * ($question['partial']['each'] ?? $worth / count($question['pairs']));
    }

    /**
     * @param  array<string, mixed>  $question
     */
    private static function forBlanks(array $question, mixed $answer, float $worth): float
    {
        $each = Blanks::each($question, $answer);

        if ($each === []) {
            return 0.0;
        }

        return count(array_filter($each)) * ($question['partial']['each'] ?? $worth / count($each));
    }

    /**
     * The best band it falls in.
     *
     * @param  array<string, mixed>  $question
     */
    private static function forNumber(array $question, mixed $answer, float $worth): float
    {
        $given = is_int($answer) || is_float($answer) || is_string($answer) ? Marking::number($answer, $question['unit'] ?? '') : null;

        if ($given === null) {
            return 0.0;
        }

        $share = 0.0;

        foreach ($question['partial']['bands'] ?? [] as $band) {
            if (Marking::near($given, (float) $question['answer'], (float) $band['within'], $question['tolerance_kind'])) {
                $share = max($share, (float) $band['share']);
            }
        }

        return $worth * $share / 100;
    }

    // ------------------------------------------------------------ Adding up

    /** Points as they are kept and shown: to two places, and whole as a whole number. */
    public static function tidy(int|float $points): int|float
    {
        if (is_int($points)) {
            return $points;
        }

        $points = round($points, 2);

        return floor($points) === $points ? (int) $points : $points;
    }

    /**
     * What marks add up to, without floating point's noise: 0.1 + 0.2 is 0.3.
     * Whole numbers are added as they always were.
     *
     * @param  array<array-key, mixed>  $marks  each {right, points}
     */
    public static function sum(array $marks): int|float
    {
        $points = array_column($marks, 'points');

        if (array_all($points, fn (mixed $one) => is_int($one))) {
            return array_sum($points);
        }

        $hundredths = array_sum(array_map(fn (int|float $one) => (int) round($one * 100), $points));

        return self::tidy($hundredths / 100);
    }

    /**
     * Whether any of these marks is part of a point.
     *
     * @param  array<array-key, mixed>  $marks
     */
    public static function hasFraction(array $marks): bool
    {
        return array_any(array_column($marks, 'points'), fn (mixed $one) => is_float($one) && floor($one) !== $one);
    }
}
