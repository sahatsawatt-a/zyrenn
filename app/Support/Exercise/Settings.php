<?php

namespace App\Support\Exercise;

use Illuminate\Validation\Rule;

/**
 * How an exercise is done: the percent that passes, how many tries each
 * person has (none said is as many as they like), when the right answers
 * are shown, and whether the questions come in a shuffled order, and each
 * question's options. "shuffle" is the questions' order; kept before the
 * options had a switch of their own, it shuffled both, so where
 * "shuffle_options" isn't kept it follows it.
 */
final class Settings
{
    /** Shown as each question is answered, once all are handed in, or never. */
    public const REVEALS = ['each', 'end', 'never'];

    public const DEFAULTS = ['pass' => 70, 'attempts' => null, 'reveal' => 'each', 'shuffle' => false, 'shuffle_options' => false];

    /**
     * The settings kept, each filled in with its default.
     *
     * @param  array<string, mixed>  $kept
     * @return array{pass: int, attempts: int|null, reveal: string, shuffle: bool, shuffle_options: bool}
     */
    public static function of(array $kept): array
    {
        $attempts = $kept['attempts'] ?? null;

        return [
            'pass' => max(0, min(100, (int) ($kept['pass'] ?? self::DEFAULTS['pass']))),
            'attempts' => $attempts === null || (int) $attempts < 1 ? null : (int) $attempts,
            'reveal' => in_array($kept['reveal'] ?? null, self::REVEALS, true) ? $kept['reveal'] : self::DEFAULTS['reveal'],
            'shuffle' => (bool) ($kept['shuffle'] ?? false),
            'shuffle_options' => (bool) ($kept['shuffle_options'] ?? $kept['shuffle'] ?? false),
        ];
    }

    /**
     * Rules for settings sent to be changed, each optional, under `$prefix`.
     *
     * @return array<string, mixed>
     */
    public static function rules(string $prefix = 'settings'): array
    {
        return [
            $prefix => ['sometimes', 'array:pass,attempts,reveal,shuffle,shuffle_options'],
            "{$prefix}.pass" => ['sometimes', 'integer', 'min:0', 'max:100'],
            "{$prefix}.attempts" => ['sometimes', 'nullable', 'integer', 'min:1', 'max:100'],
            "{$prefix}.reveal" => ['sometimes', Rule::in(self::REVEALS)],
            "{$prefix}.shuffle" => ['sometimes', 'boolean'],
            "{$prefix}.shuffle_options" => ['sometimes', 'boolean'],
        ];
    }
}
