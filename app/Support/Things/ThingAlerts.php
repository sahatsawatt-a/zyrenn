<?php

namespace App\Support\Things;

use App\Models\Chat\ChatMessage;
use App\Models\Chat\ChatRoom;
use App\Models\Connection;
use App\Models\Project;
use App\Models\Thing\Thing;
use App\Models\User;
use App\Support\Connections\Line;
use App\Support\Connections\Services;
use App\Support\Connections\Telegram;
use Illuminate\Database\UniqueConstraintViolationException;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Throwable;

/**
 * Simple alerts kept on a thing (#173), with no workflow to build: "soil
 * below 30 % for 10 min", "offline for 5 min" -- told once each time it
 * starts, then quiet for a while, and "back to normal" when it ends if
 * asked. Its readings as calibrated (#172). Told in Zyrenn Chat (a room of
 * the person's own, "Thing alerts"), or through one of its owner's Telegram
 * or LINE connections. Checked as it says each thing and every minute
 * (things:alerts), so one that lasts N minutes, or a thing that went quiet,
 * is caught. Kept in settings.alerts, how each stands in
 * settings.alert_state.
 */
final class ThingAlerts
{
    public const MOST = 12;

    public const OFFLINE = 'offline';

    /** Quiet after telling, unless the alert says, minutes. */
    public const QUIET = 60;

    public const ROOM_KEY = 'alerts:things';

    // ------------------------------------------------------------- Kept

    /**
     * Its alerts, checked: each its reading (a path its parts say, or
     * "offline"), below and/or above, for how long, where to, how quiet
     * after, and whether to say when it is back to normal.
     *
     * @param  callable(string): never  $say
     * @return list<array<string, mixed>>
     */
    public static function clean(Thing $thing, mixed $given, ?User $by, callable $say): array
    {
        if (! is_array($given) || ! array_is_list($given) || count($given) > self::MOST) {
            $say('"alerts" is a list of up to '.self::MOST.' alerts.');
        }

        $paths = array_column(self::readable($thing), 'path');
        $kept = [];

        foreach ($given as $at => $alert) {
            $alert = is_array($alert) ? $alert : [];
            $which = 'Alert '.($at + 1);
            $reading = (string) ($alert['reading'] ?? '');

            if ($reading !== self::OFFLINE && ! in_array($reading, $paths, true)) {
                $say("{$which}: \"reading\" is one of its readings (".(implode(', ', $paths) ?: 'none yet').') or "offline".');
            }

            $below = $alert['below'] ?? null;
            $above = $alert['above'] ?? null;

            if ($reading !== self::OFFLINE && ! is_numeric($below) && ! is_numeric($above)) {
                $say("{$which}: say when, \"below\" a number, \"above\" one, or both.");
            }

            foreach (['for_minutes' => 0, 'quiet_minutes' => self::QUIET] as $key => $default) {
                $minutes = $alert[$key] ?? $default;

                if (! is_numeric($minutes) || $minutes < 0 || $minutes > 1440) {
                    $say("{$which}: \"{$key}\" is 0 to 1440 minutes.");
                }
            }

            $to = $alert['to'] ?? 'chat';

            if ($to !== 'chat') {
                $connection = is_string($to) ? self::connection($thing, $to) : null;

                if ($connection === null) {
                    $say("{$which}: \"to\" is \"chat\", or one of its owner's Telegram or LINE connections by ref_id.");
                }

                if (trim((string) ($alert['chat'] ?? '')) === '') {
                    $say("{$which}: with a connection, \"chat\" is who it goes to there: a Telegram chat id, a LINE user or group id.");
                }
            }

            $kept[] = [
                'id' => is_string($alert['id'] ?? null) && $alert['id'] !== '' ? substr($alert['id'], 0, 16) : Str::lower(Str::random(8)),
                'name' => mb_substr(trim((string) ($alert['name'] ?? '')), 0, 80),
                'reading' => $reading,
                'below' => is_numeric($below) ? $below + 0 : null,
                'above' => is_numeric($above) ? $above + 0 : null,
                'for_minutes' => (int) ($alert['for_minutes'] ?? 0),
                'to' => $to,
                'chat' => $to === 'chat' ? null : trim((string) $alert['chat']),
                'quiet_minutes' => (int) ($alert['quiet_minutes'] ?? self::QUIET),
                'back_to_normal' => (bool) ($alert['back_to_normal'] ?? false),
                'on' => (bool) ($alert['on'] ?? true),
                'by' => is_int($alert['by'] ?? null) ? $alert['by'] : $by?->id,
            ];
        }

        return $kept;
    }

    /**
     * Its alerts kept, each as it stands.
     *
     * @throws ThingProblem
     */
    public static function save(Thing $thing, mixed $given, ?User $by): void
    {
        $alerts = self::clean($thing, $given, $by, fn (string $problem) => throw new ThingProblem($problem));

        self::locked($thing, function (array $settings) use ($alerts) {
            $state = array_intersect_key((array) ($settings['alert_state'] ?? []), array_flip(array_column($alerts, 'id')));

            return [...$settings, 'alerts' => $alerts, 'alert_state' => $state];
        });
    }

    /**
     * Its alerts, each with how it stands now.
     *
     * @return list<array<string, mixed>>
     */
    public static function of(Thing $thing): array
    {
        $settings = $thing->getAttribute('settings');
        $settings = is_array($settings) ? $settings : [];

        return array_map(fn (array $alert) => [
            ...$alert,
            'state' => $settings['alert_state'][$alert['id']] ?? ['since' => null, 'firing' => false, 'told_at' => null],
        ], array_values(array_filter((array) ($settings['alerts'] ?? []), 'is_array')));
    }

    /**
     * What its alerts can watch: each reading its parts say, named.
     *
     * @return list<array{path: string, label: string, unit: string}>
     */
    public static function readable(Thing $thing): array
    {
        $readings = [];

        foreach ($thing->partsOf() as $part) {
            $paths = $part['kind'] === 'dht22'
                ? [["sensors.{$part['name']}_temp", "{$part['name']} temperature", '°C'], ["sensors.{$part['name']}_humidity", "{$part['name']} humidity", '%']]
                : ((ThingParts::KINDS[$part['kind']]['out'] ?? false) ? [] : [["sensors.{$part['name']}", $part['name'], (string) ($part['settings']['unit'] ?? '')]]);

            foreach ($paths as [$path, $label, $unit]) {
                $readings[] = compact('path', 'label', 'unit');
            }
        }

        return $readings;
    }

    // ------------------------------------------------------------- Checked

    /**
     * Its alerts checked against how it is now -- what it said last, and
     * whether it is on -- each told once as it starts (then quiet), and
     * back to normal when it ends if asked.
     */
    public static function check(Thing $thing): void
    {
        $settings = $thing->getAttribute('settings');

        // Most things have none: nothing locked for those
        if (! is_array($settings) || empty($settings['alerts'])) {
            return;
        }

        $tell = [];

        self::locked($thing, function (array $settings) use ($thing, &$tell) {
            $now = now();
            $values = collect(ThingParts::readingsOf($thing->partsOf(), $thing->last_message))->keyBy('path');
            $state = (array) ($settings['alert_state'] ?? []);

            foreach ((array) ($settings['alerts'] ?? []) as $alert) {
                if (! is_array($alert) || ! ($alert['on'] ?? true)) {
                    continue;
                }

                $was = $state[$alert['id']] ?? ['since' => null, 'firing' => false, 'told_at' => null];
                $offline = $alert['reading'] === self::OFFLINE;
                $reading = $offline ? null : $values->get($alert['reading']);
                $value = $reading['value'] ?? null;
                $on = $offline
                    ? ! $thing->online
                    : $value !== null && ((is_numeric($alert['below']) && $value < $alert['below']) || (is_numeric($alert['above']) && $value > $alert['above']));
                $is = $was;

                if ($on) {
                    $is['since'] ??= $now->toIso8601String();
                    $long = Carbon::parse($is['since'])->diffInMinutes($now, true) >= (int) $alert['for_minutes'];

                    if ($long && ! $was['firing']) {
                        $is['firing'] = true;
                        $quiet = $was['told_at'] !== null && Carbon::parse($was['told_at'])->diffInMinutes($now, true) < (int) $alert['quiet_minutes'];

                        if (! $quiet) {
                            $is['told_at'] = $now->toIso8601String();
                            $is['told'] = true;
                            $tell[] = [$alert, self::words($thing, $alert, $reading, true)];
                        } else {
                            $is['told'] = false;
                        }
                    }
                } else {
                    if ($was['firing'] && ($was['told'] ?? false) && $alert['back_to_normal']) {
                        $tell[] = [$alert, self::words($thing, $alert, $reading, false)];
                    }

                    $is = ['since' => null, 'firing' => false, 'told_at' => $was['told_at']];
                }

                $state[$alert['id']] = $is;
            }

            return [...$settings, 'alert_state' => $state];
        });

        // Told once what it changed is kept, outside the lock
        foreach ($tell as [$alert, $words]) {
            self::tell($thing, $alert, $words);
        }
    }

    /** Every thing with alerts checked: the minute's sweep. */
    public static function sweep(): int
    {
        $checked = 0;

        Thing::query()->whereNotNull('settings')->each(function (Thing $thing) use (&$checked) {
            $settings = $thing->getAttribute('settings');

            if (is_array($settings) && ! empty($settings['alerts'])) {
                self::check($thing);
                $checked++;
            }
        });

        return $checked;
    }

    /**
     * @param  array<string, mixed>  $alert
     * @param  array{path: string, label: string, unit: string, value: float, raw: float}|null  $reading
     */
    public static function words(Thing $thing, array $alert, ?array $reading, bool $starts): string
    {
        $name = $alert['name'] !== '' ? "{$alert['name']} -- " : '';

        if ($alert['reading'] === self::OFFLINE) {
            return $starts
                ? "{$name}{$thing->name} has been offline".($alert['for_minutes'] > 0 ? " for {$alert['for_minutes']} min" : '').'.'
                : "{$name}{$thing->name} is back online.";
        }

        $unit = $reading['unit'] ?? '';
        $now = $reading !== null ? self::amount($reading['value'], $unit) : 'no reading';
        $label = $reading['label'] ?? $alert['reading'];

        if (! $starts) {
            return "{$name}{$thing->name}: {$label} is back to normal ({$now}).";
        }

        $when = collect([
            is_numeric($alert['below']) && $reading !== null && $reading['value'] < $alert['below'] ? 'below '.self::amount($alert['below'], $unit) : null,
            is_numeric($alert['above']) && $reading !== null && $reading['value'] > $alert['above'] ? 'above '.self::amount($alert['above'], $unit) : null,
        ])->filter()->implode(' and ');

        return "{$name}{$thing->name}: {$label} is {$now}, {$when}".($alert['for_minutes'] > 0 ? " for {$alert['for_minutes']} min" : '').'.';
    }

    // ------------------------------------------------------------- Told

    /**
     * Told where the alert says: the "Thing alerts" chat of whoever it is
     * for, or through one of its owner's connections.
     *
     * @param  array<string, mixed>  $alert
     */
    private static function tell(Thing $thing, array $alert, string $words): void
    {
        try {
            if ($alert['to'] === 'chat') {
                $who = self::recipient($thing, $alert);

                if ($who !== null) {
                    self::roomFor($who)->messages()->create([
                        'role' => ChatMessage::WORKFLOW,
                        'content' => $words,
                        'meta' => ['name' => 'Thing alerts', 'thing' => $thing->ref_id, 'alert' => $alert['id']],
                    ]);
                }

                return;
            }

            $connection = self::connection($thing, (string) $alert['to']);

            if ($connection?->service === Services::TELEGRAM) {
                Telegram::post($connection, 'sendMessage', ['chat_id' => $alert['chat'], 'text' => $words]);
            } elseif ($connection?->service === Services::LINE) {
                Line::http($connection)->post(Line::api('message/push'), ['to' => $alert['chat'], 'messages' => [['type' => 'text', 'text' => $words]]]);
            }
        } catch (Throwable $problem) {
            report($problem);
        }
    }

    /**
     * Whose "Thing alerts" it goes to: the owner's own thing's owner; a
     * project's, whoever set the alert, while they are in the project.
     *
     * @param  array<string, mixed>  $alert
     */
    private static function recipient(Thing $thing, array $alert): ?User
    {
        $owner = $thing->owner();

        if ($owner instanceof User) {
            return $owner;
        }

        $by = is_int($alert['by'] ?? null) ? User::query()->find($alert['by']) : null;

        return $by !== null && $owner instanceof Project && $owner->roleOf($by) !== null ? $by : null;
    }

    /** Its "Thing alerts" room, made the first time. */
    public static function roomFor(User $user): ChatRoom
    {
        $found = $user->chatRooms()->where('external_key', self::ROOM_KEY)->first();

        if ($found !== null) {
            return $found;
        }

        try {
            $room = new ChatRoom;
            $room->kind = ChatRoom::PERSONAL;
            $room->user_id = $user->id;
            $room->title = 'Thing alerts';
            $room->external_key = self::ROOM_KEY;
            $room->save();

            return $room;
        } catch (UniqueConstraintViolationException) {
            return $user->chatRooms()->where('external_key', self::ROOM_KEY)->firstOrFail();
        }
    }

    /** One of its owner's Telegram or LINE connections. */
    private static function connection(Thing $thing, string $ref): ?Connection
    {
        return Connection::query()->of($thing->owner())->where('ref_id', $ref)
            ->whereIn('service', [Services::TELEGRAM, Services::LINE])->first();
    }

    private static function amount(int|float $value, string $unit): string
    {
        $text = rtrim(rtrim(number_format((float) $value, 2, '.', ''), '0'), '.');

        return $unit === '' ? $text : (in_array($unit, ['%', '°', '°C'], true) ? $text.$unit : "{$text} {$unit}");
    }

    /**
     * Its settings changed with the thing held, so two checks don't cross.
     *
     * @param  callable(array<string, mixed>): array<string, mixed>  $change
     */
    private static function locked(Thing $thing, callable $change): void
    {
        DB::transaction(function () use ($thing, $change) {
            $held = Thing::query()->whereKey($thing->getKey())->lockForUpdate()->firstOrFail();
            $settings = $held->getAttribute('settings');
            $held->forceFill(['settings' => $change(is_array($settings) ? $settings : [])])->save();
            $thing->setRawAttributes($held->getAttributes(), true);
        });
    }
}
