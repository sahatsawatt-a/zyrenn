<?php

namespace App\Support\Exercise;

use App\Models\Exercise\ExerciseAttempt;
use Carbon\CarbonInterface;
use Illuminate\Support\Carbon;

/**
 * When an exercise can be done: the dates it opens and closes, and how long
 * one try has. The clock is here, not on the page, so reloading or leaving a
 * page gains nothing: a try past its time is handed in with what was kept.
 */
final class Window
{
    /** Seconds after the end still taken, for a page handing in as time runs out. */
    public const GRACE = 30;

    /**
     * @param  array<string, mixed>  $rules  Settings::of()
     * @return 'before'|'open'|'after'
     */
    public static function state(array $rules): string
    {
        $now = Carbon::now();

        return match (true) {
            $rules['opens_at'] !== null && $now->lt($rules['opens_at']) => 'before',
            $rules['closes_at'] !== null && $now->gte($rules['closes_at']) => 'after',
            default => 'open',
        };
    }

    /**
     * When a try must be in: its time up or the exercise closing, whichever
     * comes first. Null when neither applies.
     *
     * @param  array<string, mixed>  $rules
     */
    public static function deadline(ExerciseAttempt $attempt, array $rules): ?CarbonInterface
    {
        $ends = array_filter([
            $rules['minutes'] !== null ? $attempt->started_at->copy()->addMinutes($rules['minutes']) : null,
            $rules['closes_at'] !== null ? Carbon::parse($rules['closes_at']) : null,
        ]);

        return $ends === [] ? null : collect($ends)->min();
    }

    /**
     * Whether a try still going is past when it had to be in.
     *
     * @param  array<string, mixed>  $rules
     */
    public static function over(ExerciseAttempt $attempt, array $rules): bool
    {
        $deadline = self::deadline($attempt, $rules);

        return $deadline !== null && Carbon::now()->gt($deadline->copy()->addSeconds(self::GRACE));
    }

    /**
     * What a page doing it needs told. Seconds rather than a time, so a
     * wrong clock on their machine changes nothing.
     *
     * @param  array<string, mixed>  $rules
     * @return array{state: string, minutes: int|null, opens_at: string|null, closes_at: string|null, seconds_left: int|null, must_start: bool}
     */
    public static function shown(array $rules, ?ExerciseAttempt $open): array
    {
        $deadline = $open ? self::deadline($open, $rules) : null;

        return [
            'state' => self::state($rules),
            'minutes' => $rules['minutes'],
            'opens_at' => $rules['opens_at'],
            'closes_at' => $rules['closes_at'],
            'seconds_left' => $deadline ? max(0, (int) Carbon::now()->diffInSeconds($deadline, false)) : null,
            'must_start' => $rules['minutes'] !== null && $open === null,
        ];
    }
}
