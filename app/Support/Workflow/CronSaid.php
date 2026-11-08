<?php

namespace App\Support\Workflow;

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
    private const DAYS = ['Sundays', 'Mondays', 'Tuesdays', 'Wednesdays', 'Thursdays', 'Fridays', 'Saturdays'];

    private const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

    /**
     * The line in words, its next runs and the zone they're in; or that it
     * isn't a cron line.
     *
     * @return array{valid: bool, said: string, next: list<string>, zone: string}
     */
    public static function of(string $line, ?string $zone = null, int $count = 3): array
    {
        $zone = in_array($zone, DateTimeZone::listIdentifiers(), true) ? $zone : (string) config('app.timezone');
        $line = trim(preg_replace('/\s+/', ' ', $line) ?? '');

        if ($line === '' || ! CronExpression::isValidExpression($line)) {
            return ['valid' => false, 'said' => 'Not a schedule yet: five parts -- minute, hour, day, month, weekday -- such as "0 9 * * 1-5".', 'next' => [], 'zone' => $zone];
        }

        $cron = new CronExpression($line);
        $next = [];
        $from = Carbon::now($zone);

        for ($at = 0; $at < $count; $at++) {
            $from = Carbon::instance($cron->getNextRunDate($from, 0, false, $zone));
            $next[] = $from->toIso8601String();
        }

        return ['valid' => true, 'said' => self::words($line), 'next' => $next, 'zone' => $zone];
    }

    /** A valid cron line in words. */
    public static function words(string $line): string
    {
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
     * When in the day: a time or times (often false), or every so often.
     *
     * @return array{said: string, often: bool}|null
     */
    private static function time(string $minute, string $hour): ?array
    {
        $at = fn (int $h, int $m) => sprintf('%d:%02d', $h, $m);

        if ($minute === '*' && $hour === '*') {
            return ['said' => 'Every minute', 'often' => true];
        }

        if (preg_match('/^\*\/(\d+)$/', $minute, $every) && $hour === '*') {
            return ['said' => "Every {$every[1]} minutes", 'often' => true];
        }

        if (! ctype_digit($minute)) {
            return null;
        }

        $m = (int) $minute;

        if ($hour === '*') {
            return ['said' => $m === 0 ? 'Every hour' : sprintf('Every hour at :%02d', $m), 'often' => true];
        }

        if (preg_match('/^\*\/(\d+)$/', $hour, $every)) {
            return ['said' => "Every {$every[1]} hours".($m === 0 ? '' : sprintf(' at :%02d', $m)), 'often' => true];
        }

        if (preg_match('/^(\d+)-(\d+)$/', $hour, $span)) {
            return ['said' => 'Every hour from '.$at((int) $span[1], $m).' to '.$at((int) $span[2], $m), 'often' => true];
        }

        if (preg_match('/^\d+(,\d+)*$/', $hour)) {
            $times = array_map(fn (string $h) => $at((int) $h, $m), explode(',', $hour));

            return ['said' => self::listed($times), 'often' => false];
        }

        return null;
    }

    /** Which days: every day, weekdays, some weekdays, a day of the month. */
    private static function days(string $day, string $month, string $weekday): ?string
    {
        $weekday = str_replace('7', '0', $weekday);

        if ($day === '*' && $month === '*') {
            return match (true) {
                $weekday === '*' => 'Every day',
                $weekday === '1-5' => 'Weekdays',
                in_array($weekday, ['0,6', '6,0'], true) => 'Weekends',
                (bool) preg_match('/^[0-6](,[0-6])*$/', $weekday) => self::listed(array_map(fn (string $d) => self::DAYS[(int) $d], explode(',', $weekday))),
                default => null,
            };
        }

        if ($weekday === '*' && ctype_digit($day)) {
            $nth = self::ordinal((int) $day);

            return match (true) {
                $month === '*' => "The {$nth} of each month",
                ctype_digit($month) && (int) $month >= 1 && (int) $month <= 12 => 'Each '.self::MONTHS[(int) $month - 1]." {$nth}",
                default => null,
            };
        }

        return null;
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
