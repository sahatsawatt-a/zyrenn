<?php

namespace App\Support\Browser;

use App\Models\Browser\BrowserRun;
use App\Models\Browser\BrowserSuite;
use App\Models\Chat\ChatMessage;
use App\Models\Chat\ChatRoom;
use App\Models\Project;
use App\Models\User;
use Illuminate\Database\UniqueConstraintViolationException;
use Illuminate\Support\Facades\Cache;

/**
 * A suite set to tell of it (settings.alert) says in Chat when it starts
 * failing: once, in a room of the owner's own, "Browser check alerts", and
 * not again until it has passed -- so a suite run every 15 minutes doesn't
 * say the same thing four times an hour. A run someone stopped, and a try,
 * say nothing. In a project it is the one who made the suite who hears,
 * while they are still in it. No ticket is needed for it.
 */
class CheckAlerts
{
    public const ROOM_KEY = 'alerts:browser-checks';

    public static function ended(BrowserRun $run, BrowserSuite $suite): void
    {
        if ($run->trial || $run->state === BrowserRun::STOPPED || ! ($suite->settings['alert'] ?? false)) {
            return;
        }

        $key = "browser-checks:alerted:{$suite->id}";

        // Passed: the next failure is news again
        if ($run->state === BrowserRun::PASSED) {
            Cache::forget($key);

            return;
        }

        $to = self::recipient($suite);

        if ($to === null || ! Cache::add($key, true)) {
            return;
        }

        $results = $run->results ?? [];
        $failed = count(array_filter($results, fn (array $check) => ! ($check['ok'] ?? false)));
        $first = collect($results)->first(fn (array $check) => ! ($check['ok'] ?? false));

        self::room($to)->messages()->create([
            'role' => ChatMessage::WORKFLOW,
            'content' => __('“:suite” started failing: :failed of :all checks, first “:check”. :url', [
                'suite' => $suite->title,
                'failed' => $failed,
                'all' => count($results),
                'check' => $first['title'] ?? '',
                'url' => route('checks.runs.show', $run),
            ]),
            'meta' => [
                'name' => 'Browser check alerts',
                'suite' => $suite->ref_id,
                'run' => $run->ref_id,
                'alert' => 'failed',
            ],
        ]);
    }

    /**
     * Whose suite it is, or in a project, who made it -- while they are in it.
     */
    private static function recipient(BrowserSuite $suite): ?User
    {
        $maker = $suite->creator;

        if ($suite->project_id === null) {
            return $suite->user ?? $maker;
        }

        return $maker !== null && $suite->project instanceof Project && $suite->project->roleOf($maker) !== null ? $maker : null;
    }

    private static function room(User $user): ChatRoom
    {
        $found = $user->chatRooms()->where('external_key', self::ROOM_KEY)->first();

        if ($found !== null) {
            return $found;
        }

        try {
            $room = new ChatRoom;
            $room->kind = ChatRoom::PERSONAL;
            $room->user_id = $user->id;
            $room->title = 'Browser check alerts';
            $room->external_key = self::ROOM_KEY;
            $room->save();

            return $room;
        } catch (UniqueConstraintViolationException) {
            return $user->chatRooms()->where('external_key', self::ROOM_KEY)->firstOrFail();
        }
    }
}
