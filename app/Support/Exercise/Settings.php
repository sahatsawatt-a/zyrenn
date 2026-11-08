<?php

namespace App\Support\Exercise;

use Illuminate\Support\Carbon;
use Illuminate\Validation\Rule;
use Throwable;

/**
 * How an exercise is done: the percent that passes, how many tries each
 * person has (none said is as many as they like), when the right answers
 * are shown, and whether the questions come in a shuffled order, and each
 * question's options. "shuffle" is the questions' order; kept before the
 * options had a switch of their own, it shuffled both, so where
 * "shuffle_options" isn't kept it follows it. How long a try has and the
 * dates it can be done between are read by Window. "choose" lets the one
 * doing it say, as a try starts, whether its answers show after each
 * question or at the end ("reveal" is then what is picked for them); never
 * with answers that never show. "draw" asks only that many of its questions
 * in each try, drawn afresh each time (Attempts::picked); none said, all.
 * "draw_even" draws them evenly from each of its questions' topics.
 */
final class Settings
{
    /** Shown as each question is answered, once all are handed in, or never. */
    public const REVEALS = ['each', 'end', 'never'];

    /** What the one doing it may choose between, when it is theirs to choose. */
    public const CHOICES = ['each', 'end'];

    /** The longest a try can be timed for, in minutes. */
    public const LONGEST = 1440;

    public const DEFAULTS = ['pass' => 70, 'attempts' => null, 'reveal' => 'each', 'choose' => false, 'draw' => null, 'draw_even' => false, 'shuffle' => false, 'shuffle_options' => false, 'minutes' => null, 'opens_at' => null, 'closes_at' => null];

    /**
     * The settings kept, each filled in with its default.
     *
     * @param  array<string, mixed>  $kept
     * @return array{pass: int, attempts: int|null, reveal: string, choose: bool, draw: int|null, draw_even: bool, shuffle: bool, shuffle_options: bool, minutes: int|null, opens_at: string|null, closes_at: string|null}
     */
    public static function of(array $kept): array
    {
        $attempts = $kept['attempts'] ?? null;
        $minutes = $kept['minutes'] ?? null;
        $draw = $kept['draw'] ?? null;
        $reveal = in_array($kept['reveal'] ?? null, self::REVEALS, true) ? $kept['reveal'] : self::DEFAULTS['reveal'];

        return [
            'pass' => max(0, min(100, (int) ($kept['pass'] ?? self::DEFAULTS['pass']))),
            'attempts' => $attempts === null || (int) $attempts < 1 ? null : (int) $attempts,
            'reveal' => $reveal,
            'choose' => (bool) ($kept['choose'] ?? false) && in_array($reveal, self::CHOICES, true),
            'draw' => $draw === null || (int) $draw < 1 ? null : min(Questions::MAX, (int) $draw),
            'draw_even' => (bool) ($kept['draw_even'] ?? false),
            'shuffle' => (bool) ($kept['shuffle'] ?? false),
            'shuffle_options' => (bool) ($kept['shuffle_options'] ?? $kept['shuffle'] ?? false),
            'minutes' => $minutes === null || (int) $minutes < 1 ? null : min(self::LONGEST, (int) $minutes),
            'opens_at' => self::moment($kept['opens_at'] ?? null),
            'closes_at' => self::moment($kept['closes_at'] ?? null),
        ];
    }

    /** A moment as it is kept, the same whichever zone it was written in. */
    private static function moment(mixed $value): ?string
    {
        if (! is_string($value) || trim($value) === '') {
            return null;
        }

        try {
            return Carbon::parse($value)->utc()->toIso8601String();
        } catch (Throwable) {
            return null;
        }
    }

    /**
     * Rules for settings sent to be changed, each optional, under `$prefix`.
     *
     * @return array<string, mixed>
     */
    public static function rules(string $prefix = 'settings'): array
    {
        return [
            $prefix => ['sometimes', 'array:pass,attempts,reveal,choose,draw,draw_even,shuffle,shuffle_options,minutes,opens_at,closes_at'],
            "{$prefix}.pass" => ['sometimes', 'integer', 'min:0', 'max:100'],
            "{$prefix}.attempts" => ['sometimes', 'nullable', 'integer', 'min:1', 'max:100'],
            "{$prefix}.reveal" => ['sometimes', Rule::in(self::REVEALS)],
            "{$prefix}.choose" => ['sometimes', 'boolean'],
            "{$prefix}.draw" => ['sometimes', 'nullable', 'integer', 'min:1', 'max:'.Questions::MAX],
            "{$prefix}.draw_even" => ['sometimes', 'boolean'],
            "{$prefix}.shuffle" => ['sometimes', 'boolean'],
            "{$prefix}.shuffle_options" => ['sometimes', 'boolean'],
            "{$prefix}.minutes" => ['sometimes', 'nullable', 'integer', 'min:1', 'max:'.self::LONGEST],
            "{$prefix}.opens_at" => ['sometimes', 'nullable', 'date'],
            "{$prefix}.closes_at" => ['sometimes', 'nullable', 'date'],
        ];
    }
}
