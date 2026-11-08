<?php

namespace App\Support\Workflow\Inbound;

use App\Models\Thing\Thing;
use App\Models\Workflow\WorkflowListener;
use App\Support\Workflow\Ingest;
use App\Support\Workflow\Listeners;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Str;

/**
 * Workflows started by what a thing says (trigger.thing). A board says
 * where it is several times a second, so a workflow hears only what it
 * asks for: a message with something in it, one that differs from the one
 * before, and no more often than its gap allows. The broker passes a
 * thing's messages on at most about once a second (docker/mqtt), and
 * nothing at all is kept for a thing nobody listens to.
 */
final class ThingHeard
{
    /** The listener kind, and the trigger it stands for. */
    public const KIND = 'thing';

    /** Seconds between runs, unless the trigger says otherwise. */
    public const GAP = 5;

    /**
     * Start what listens to this thing and wants this message.
     *
     * @param  array<string, mixed>  $message
     * @param  array<string, mixed>|null  $before  what it said last time
     * @return int how many runs were started
     */
    public static function heard(Thing $thing, array $message, ?array $before): int
    {
        $listeners = Listeners::for(self::KIND, $thing->ref_id)
            // Only a workflow of the thing's own owner hears it, whatever was saved in its settings
            ->filter(fn (WorkflowListener $listener) => DriveWatch::key($listener->workflow->owner()) === DriveWatch::key($thing->owner())
                && self::wants((array) $listener->settings, $message, $before)
                && self::due($listener))
            ->values();

        if ($listeners->isEmpty()) {
            return 0;
        }

        return Ingest::fire(
            "thing:{$thing->ref_id}",
            (string) Str::uuid(),
            [
                'thing' => ['ref_id' => $thing->ref_id, 'name' => $thing->name],
                'message' => $message,
                'at' => now()->toIso8601String(),
            ],
            $listeners,
        );
    }

    /**
     * Whether a trigger's settings take this message: it has what is asked
     * for ("has", a path like sensors.distance), and -- when only changes
     * count -- that differs from what was said before.
     *
     * @param  array<string, mixed>  $settings
     * @param  array<string, mixed>  $message
     * @param  array<string, mixed>|null  $before
     */
    public static function wants(array $settings, array $message, ?array $before): bool
    {
        $path = trim((string) ($settings['has'] ?? ''));

        if ($path !== '' && data_get($message, $path) === null) {
            return false;
        }

        if (($settings['on'] ?? 'changed') === 'each') {
            return true;
        }

        $now = $path === '' ? $message : data_get($message, $path);
        $then = $path === '' ? $before : data_get($before ?? [], $path);

        return json_encode($now) !== json_encode($then);
    }

    /** Whether a listener's gap since its last run is over; taken when it is. */
    private static function due(WorkflowListener $listener): bool
    {
        $gap = $listener->settings['gap'] ?? self::GAP;
        $gap = is_numeric($gap) ? (int) $gap : self::GAP;

        return $gap <= 0 || Cache::add("things:heard:{$listener->id}", true, $gap);
    }
}
