<?php

namespace App\Support\Workflow;

use App\Models\Workflow\Workflow;
use App\Support\Lines;
use Closure;
use Cron\CronExpression;
use DateTimeZone;
use Illuminate\Support\Carbon;

/**
 * A schedule's cron line read back in words -- "Weekdays at 9:00", "Every 15
 * minutes" -- and the next times it runs, worked out as Inbound\Schedules
 * runs it: by CronExpression, in the trigger's own time zone. What the words
 * can't say plainly is said field by field; a line that isn't one says so.
 */
final class CronSaid
{
    /** How long after its minute a missed time once, on a date, is still caught up. */
    public const CATCH_UP = 24 * 60;

    private const DAYS = ['Sundays', 'Mondays', 'Tuesdays', 'Wednesdays', 'Thursdays', 'Fridays', 'Saturdays'];

    private const DAY = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

    private const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

    /**
     * The line in words, its next runs and the zone they're in; or that it
     * isn't a cron line.
     *
     * @return array{valid: bool, said: string, next: list<string>, zone: string}
     */
    public static function of(string $text, ?string $zone = null, int $count = 3, ?Closure $ran = null): array
    {
        $zone = in_array($zone, DateTimeZone::listIdentifiers(), true) ? $zone : (string) config('app.timezone');
        $lines = self::lines($text);

        if ($lines === []) {
            return ['valid' => false, 'said' => 'Not a schedule yet: five parts -- minute, hour, day, month, weekday -- such as "0 9 * * 1-5".', 'next' => [], 'zone' => $zone];
        }

        foreach ($lines as $at => $line) {
            if (! self::valid($line)) {
                $which = count($lines) > 1 ? ' (time '.($at + 1).')' : '';

                return ['valid' => false, 'said' => "Not a schedule yet{$which}: five parts -- minute, hour, day, month, weekday -- such as \"0 9 * * 1-5\".", 'next' => [], 'zone' => $zone];
            }
        }

        // The next runs of each line, together: the soonest, once each
        $next = [];

        foreach ($lines as $line) {
            // Once, on a date: its one time, while it is still to come
            if ($once = self::once($line, $zone)) {
                if ($once->isFuture()) {
                    $next[$once->getTimestamp()] = $once->toIso8601String();
                }

                continue;
            }

            $cron = new CronExpression($line);
            $from = Carbon::now($zone);

            for ($at = 0; $at < $count; $at++) {
                $from = Carbon::instance($cron->getNextRunDate($from, 0, false, $zone));
                $next[$from->getTimestamp()] = $from->toIso8601String();
            }
        }

        ksort($next);

        return [
            'valid' => true,
            'said' => implode(' · ', array_map(fn (string $line) => self::words($line, $zone).self::since($line, $zone, $ran), $lines)),
            'next' => array_slice(array_values($next), 0, $count),
            'zone' => $zone,
        ];
    }

    /**
     * A schedule's lines: one, or several -- a time each, one to a line.
     *
     * @return list<string>
     */
    public static function lines(string $text): array
    {
        $lines = array_map(fn (string $line) => trim(preg_replace('/\s+/', ' ', $line) ?? ''), Lines::of($text));

        return array_values(array_filter($lines, fn (string $line) => $line !== ''));
    }

    /**
     * A time a schedule runs at once, on a date -- "@once 2027-03-03T09:00",
     * which a cron line can't say (it has no year) -- in the schedule's zone;
     * null for any other line.
     */
    public static function once(string $line, ?string $zone = null): ?Carbon
    {
        if (! preg_match('/^@once (\d{4}-\d{2}-\d{2}T\d{2}:\d{2})$/', trim($line), $m)) {
            return null;
        }

        try {
            $at = Carbon::createFromFormat('Y-m-d\TH:i', $m[1], $zone ?: (string) config('app.timezone'));
        } catch (\Throwable) {
            return null;
        }

        // A date that doesn't exist (the 31st of June) isn't one
        return $at && $at->format('Y-m-d\TH:i') === $m[1] ? $at->startOfMinute() : null;
    }

    /**
     * Whether a step's runs began at or after `$at`: a time once, on a date,
     * that has run.
     */
    public static function ranSince(Workflow $workflow, string $node, Carbon $at): bool
    {
        return $workflow->runs()->where('trigger_node_id', $node)->where('created_at', '>=', $at->copy()->utc())->exists();
    }

    /**
     * What came of a time once, on a date, that is past: ran (late, if it
     * was), or missed -- as `$ran` finds its run (when, and whether late).
     * Nothing for any other line, one still to come, or with nothing to ask.
     *
     * @param  Closure(Carbon): (array{at: Carbon, late: bool}|null)|null  $ran
     */
    private static function since(string $line, ?string $zone, ?Closure $ran): string
    {
        $once = self::once($line, $zone);

        if (! $once || $once->isFuture() || ! $ran) {
            return '';
        }

        $run = $ran($once);

        return match (true) {
            $run && $run['late'] => ': ran late, at '.$run['at']->setTimezone($once->getTimezone())->format('G:i'),
            (bool) $run => ': ran',
            $once->diffInMinutes(now()) <= self::CATCH_UP => ': missed so far, runs as soon as it can',
            default => ': missed',
        };
    }

    /** A line a schedule can run by: a cron line, or once, on a date. */
    public static function valid(string $line): bool
    {
        return self::once($line) !== null || (CronExpression::isValidExpression($line) && ! self::backwards($line));
    }

    /**
     * Whether a span in it runs backwards -- "30-12/5", "9-5", "5-1" --
     * which CronExpression lets through but never runs at, nor finds a next
     * time for (it throws).
     */
    private static function backwards(string $line): bool
    {
        preg_match_all('/(\d+)-(\d+)/', $line, $spans, PREG_SET_ORDER);

        return array_any($spans, fn (array $span) => (int) $span[1] > (int) $span[2]);
    }

    /** A valid cron line in words, short: "Every 5 minutes, 9:00–9:30". */
    public static function words(string $line, ?string $zone = null): string
    {
        if ($once = self::once($line, $zone)) {
            return 'Once, '.$once->format('D j M Y').' at '.$once->format('G:i');
        }

        $parts = explode(' ', $line);

        if (count($parts) !== 5) {
            return "As written: {$line}";
        }

        [$minute, $hour, $day, $month, $weekday] = $parts;
        $days = self::days($day, $month, $weekday);
        $time = self::time($minute, $hour);

        if ($days === null || $time === null) {
            return "Minute {$minute}, hour {$hour}, day {$day}, month {$month}, weekday {$weekday}";
        }

        // Something done many times a day: how often first, then which days
        if ($time['often']) {
            return $days === 'Every day' ? $time['said'] : "{$time['said']}, ".lcfirst($days);
        }

        return "{$days} at {$time['said']}";
    }

    /**
     * One part of a line read: every one, a step (over a span, or all of it),
     * a list of values, or a span. Null when it isn't one of those, or a
     * span runs backwards.
     *
     * @return array{kind: 'any'}|array{kind: 'step', n: int, from: int, to: int}|array{kind: 'list', values: non-empty-list<int>}|null
     */
    private static function field(string $text, int $low, int $high): ?array
    {
        if ($text === '*') {
            return ['kind' => 'any'];
        }

        if (preg_match('/^(\*|(\d+)-(\d+))\/(\d+)$/', $text, $m)) {
            $from = $m[1] === '*' ? $low : (int) $m[2];
            $to = $m[1] === '*' ? $high : (int) $m[3];

            return (int) $m[4] >= 1 && $from <= $to ? ['kind' => 'step', 'n' => (int) $m[4], 'from' => $from, 'to' => $to] : null;
        }

        // A list, its spans spread out: "1-3,10" is 1, 2, 3 and 10
        $values = [];

        foreach (explode(',', $text) as $piece) {
            if (! preg_match('/^(\d+)(?:-(\d+))?$/', $piece, $m) || (int) ($m[2] ?? $m[1]) < (int) $m[1]) {
                return null;
            }

            $values = [...$values, ...range((int) $m[1], (int) ($m[2] ?? $m[1]))];
        }

        $values = array_values(array_unique($values));
        sort($values);

        return ['kind' => 'list', 'values' => $values];
    }

    /**
     * A list's values that run on one by one: 1, 2, 3, 4 but not 1, 3.
     *
     * @param  non-empty-list<int>  $values
     */
    private static function run(array $values): bool
    {
        return count($values) > 2 && end($values) - $values[0] === count($values) - 1;
    }

    /**
     * When in the day: a time or times (often false), or every so often.
     *
     * @return array{said: string, often: bool}|null
     */
    private static function time(string $minute, string $hour): ?array
    {
        $at = fn (int $h, int $m) => sprintf('%d:%02d', $h, $m);
        $mm = fn (int $m) => sprintf(':%02d', $m);
        $minutes = self::field($minute, 0, 59);
        $hours = self::field($hour, 0, 23);

        if ($minutes === null || $hours === null) {
            return null;
        }

        // The minutes it runs at, in an hour
        $each = match ($minutes['kind']) {
            'any' => range(0, 59),
            'step' => range($minutes['from'], $minutes['to'], $minutes['n']),
            'list' => $minutes['values'],
        };
        // Every so many minutes, said: "Every 5 minutes" (every minute too)
        $often = match (true) {
            $minutes['kind'] === 'any' => 'Every minute',
            $minutes['kind'] === 'step' => "Every {$minutes['n']} minutes",
            // A run of minutes, "5-10": every minute of them
            self::run($each) => 'Every minute',
            default => null,
        };
        $mFrom = $each[0];
        $mTo = $minutes['kind'] === 'step' ? $minutes['to'] : end($each);
        $wholeHour = $mFrom === 0 && $mTo >= 59 - ($minutes['n'] ?? 1) + 1;

        // ---- every hour of the day
        if ($hours['kind'] === 'any') {
            if ($often !== null) {
                return ['said' => $wholeHour ? $often : "{$often}, {$mm($mFrom)}–{$mm($mTo)} past each hour", 'often' => true];
            }

            $past = self::listed(array_map($mm, $each));

            return ['said' => $each === [0] ? 'Every hour' : "Every hour at {$past}", 'often' => true];
        }

        // The hours it runs in
        $within = $hours['kind'] === 'step'
            ? range($hours['from'], $hours['to'], $hours['n'])
            : $hours['values'];
        $first = $within[0];
        $last = end($within);
        $span = fn (int $fromMinute, int $toMinute) => $at($first, $fromMinute).'–'.$at($last, $toMinute);

        // ---- many times in each of those hours: every so many minutes
        if ($often !== null) {
            // The last minute it runs at, in an hour: a step's last one may come before its span ends
            $through = end($each);

            if (count($within) === 1 || self::run($within) || $hours['kind'] === 'step' && $hours['n'] === 1) {
                return ['said' => "{$often}, ".$span($each[0], $through), 'often' => true];
            }

            return null;
        }

        // ---- once (or a few times) an hour, in a span of hours
        if ($hours['kind'] === 'step' && count($each) === 1) {
            $every = $hours['n'] === 1 ? 'Every hour' : "Every {$hours['n']} hours";
            $whole = $hours['from'] === 0 && $hours['to'] === 23;

            return ['said' => $whole ? $every.($each[0] === 0 ? '' : " at {$mm($each[0])}") : "{$every}, ".$span($each[0], $each[0]), 'often' => true];
        }

        if (self::run($within) && count($each) <= 2) {
            $past = $each === [0] ? '' : ' at '.self::listed(array_map($mm, $each));

            return ['said' => "Every hour{$past}, ".$span($each[0], end($each)), 'often' => true];
        }

        // ---- set times: each hour at each minute, while they are few
        $times = [];

        foreach ($within as $h) {
            foreach ($each as $m) {
                $times[] = $at($h, $m);
            }
        }

        return count($times) <= 6 ? ['said' => self::listed($times), 'often' => false] : null;
    }

    /** Which days: every day, some weekdays, days of the month, in some months. */
    private static function days(string $day, string $month, string $weekday): ?string
    {
        $dates = self::field($day, 1, 31);
        $months = self::field($month, 1, 12);
        $weekdays = self::field(str_replace('7', '0', $weekday), 0, 6);

        if ($dates === null || $months === null || $weekdays === null) {
            return null;
        }

        // ---- the parts in words
        $week = match (true) {
            $weekdays['kind'] === 'any' => null,
            $weekdays['kind'] === 'step' => null,
            $weekdays['values'] === [1, 2, 3, 4, 5] => 'weekdays',
            $weekdays['values'] === [0, 6] => 'weekends',
            self::run($weekdays['values']) => self::DAY[$weekdays['values'][0]].' to '.self::DAY[end($weekdays['values'])],
            default => self::listed(array_map(fn (int $d) => self::DAYS[$d], $weekdays['values'])),
        };

        if ($weekdays['kind'] === 'step') {
            return null;
        }

        $in = match (true) {
            $months['kind'] === 'any' => null,
            $months['kind'] === 'step' => null,
            self::run($months['values']) => self::MONTHS[$months['values'][0] - 1].' to '.self::MONTHS[end($months['values']) - 1],
            default => self::listed(array_map(fn (int $m) => self::MONTHS[$m - 1], $months['values'])),
        };

        if ($months['kind'] === 'step') {
            return null;
        }

        $on = match ($dates['kind']) {
            'any' => null,
            // The 1st, then every so many days: said whole, month and all
            'step' => $dates['from'] === 1 && $dates['to'] === 31
                ? ($dates['n'] === 2 ? 'odd days of the month' : 'days 1, '.(1 + $dates['n']).', '.(1 + 2 * $dates['n']).'… of the month')
                : null,
            'list' => self::run($dates['values'])
                ? 'days '.$dates['values'][0].'–'.end($dates['values'])
                : 'the '.self::listed(array_map(fn (int $d) => self::ordinal($d), $dates['values'])),
        };

        if ($dates['kind'] === 'step' && $on === null) {
            return null;
        }

        // ---- put together
        // One date in one month: "Each December 25th"
        if ($on !== null && $week === null && $dates['kind'] === 'list' && count($dates['values']) === 1 && $months['kind'] === 'list' && count($months['values']) === 1) {
            return 'Each '.self::MONTHS[$months['values'][0] - 1].' '.self::ordinal($dates['values'][0]);
        }

        $said = match (true) {
            $on === null && $week === null => $in === null ? 'Every day' : "every day in {$in}",
            $on === null => $week.($in === null ? '' : " in {$in}"),
            $week === null && $dates['kind'] === 'step' => $on.($in === null ? '' : " in {$in}"),
            $week === null => $on.' of '.($in ?? 'each month'),
            // Both: cron runs on either
            default => "{$on} of ".($in ?? 'each month').", and {$week}",
        };

        return ucfirst($said);
    }

    /** @param  list<string>  $items */
    private static function listed(array $items): string
    {
        return count($items) === 1 ? $items[0] : implode(', ', array_slice($items, 0, -1)).' and '.end($items);
    }

    private static function ordinal(int $n): string
    {
        return $n.(in_array($n % 100, [11, 12, 13], true) ? 'th' : (['th', 'st', 'nd', 'rd'][$n % 10] ?? 'th'));
    }
}
