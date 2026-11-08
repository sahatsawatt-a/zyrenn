<?php

namespace App\Support\Workflow\Inbound;

use App\Models\Workflow\WorkflowListener;
use App\Support\Workflow\CronSaid;
use App\Support\Workflow\Ingest;
use App\Support\Workflow\Listeners;
use App\Support\Workflow\RunStatus;
use Cron\CronExpression;
use DateTimeZone;
use Throwable;

/**
 * Times come round, every minute (workflows:schedules): each switched-on
 * schedule that is due starts a run -- once for that minute, whatever
 * happens, since the minute is its id. One whose last run is still going
 * lets it finish, and this time is skipped.
 */
final class Schedules
{
    /**
     * @return int how many runs were started
     */
    public static function tick(): int
    {
        $started = 0;

        foreach (Listeners::forKind('schedule') as $listener) {
            try {
                $started += self::due($listener);
            } catch (Throwable $e) {
                report($e);
            }
        }

        return $started;
    }

    private static function due(WorkflowListener $listener): int
    {
        $settings = $listener->settings ?? [];
        $zone = $settings['timezone'] ?? '';
        $zone = in_array($zone, DateTimeZone::listIdentifiers(), true) ? $zone : (string) config('app.timezone');
        // One line, or several -- a time each -- any of them due
        $lines = CronSaid::lines((string) ($settings['cron'] ?? ''));
        $lines = array_filter($lines, CronSaid::valid(...));

        if ($lines === []) {
            return 0;
        }

        $now = now($zone)->startOfMinute();
        // A time once, on a date, missed -- the machine asleep, a deploy, a run
        // still going -- is caught up within a day, once, and said to be late
        $late = null;
        $due = array_filter($lines, function (string $line) use ($now, $zone, $listener, &$late) {
            $once = CronSaid::once($line, $zone);

            if (! $once) {
                return (new CronExpression($line))->isDue($now);
            }

            if ($once->equalTo($now)) {
                return true;
            }

            if ($once->lessThan($now) && $once->diffInMinutes($now) <= CronSaid::CATCH_UP && ! CronSaid::ranSince($listener->workflow, $listener->node_id, $once)) {
                $late = $once;

                return true;
            }

            return false;
        });

        if ($due === []) {
            return 0;
        }

        $going = $listener->workflow->runs()
            ->where('trigger_node_id', $listener->node_id)
            ->whereIn('status', [RunStatus::Queued->value, RunStatus::Running->value, RunStatus::Waiting->value])
            ->exists();

        if ($going) {
            return 0;
        }

        return Ingest::fire(
            "schedule:{$listener->workflow_id}:{$listener->node_id}",
            ($late ?? $now)->copy()->utc()->format('Y-m-d H:i'),
            ['service' => 'schedule', 'type' => 'time', 'at' => $now->toIso8601String(), 'timezone' => $zone,
                ...($late ? ['late' => true, 'due' => $late->toIso8601String()] : [])],
            collect([$listener]),
        );
    }
}
