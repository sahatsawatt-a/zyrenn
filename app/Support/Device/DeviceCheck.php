<?php

namespace App\Support\Device;

use App\Support\Browser\BrowserCheck;
use App\Support\Browser\Limits;

/**
 * A check done on a real Android device rather than in the browser: a
 * check of a suite that names a `device`. Its steps are BrowserCheck's,
 * kept and said the same way -- those a device can do (tap, type, scroll,
 * back, press, see, gone, picture) and its own: open an app, install one
 * from the Drive, clear its data, and set the device as a test needs it
 * (airplane mode, Wi-Fi, turned, a phone's width, taps shown). Done by
 * docker/android/device.mjs, which puts back every setting a check changed.
 */
final class DeviceCheck
{
    /** The kinds of step a device does. */
    public const KINDS = ['launch', 'install', 'clear', 'set', 'click', 'type', 'scroll', 'back', 'press', 'see', 'gone', 'shot'];

    /** What a "set" step sets, and what each may be set to. */
    public const SETTINGS = [
        'airplane' => ['on', 'off'],
        'wifi' => ['on', 'off'],
        'rotation' => ['portrait', 'landscape', 'auto'],
        'width' => ['phone', 'reset'],
        'touches' => ['on', 'off'],
    ];

    /** What a check's `device` may be: a serial, a model, or "any". */
    public const DEVICE = '/^[\w.:@\-]{1,64}$/';

    /** What a check's `log_tag` may be: the tag the app logs its own lines under. */
    public const LOG_TAG = '/^[\w.\-]{1,64}$/';

    /** Seconds more for a filmed check: its film is pulled from the device and made into MP4. */
    private const FILMING = 180;

    /**
     * Does one check's steps on the device: answers as BrowserCheck::run
     * does -- what each step did, the film -- and with `device` (which it was)
     * and `device_log` (its crashes and, by `$logTag`, the app's own lines).
     *
     * @param  list<array<string, mixed>>  $steps
     * @param  array{glide: int, typing: int, pause: int}  $pace
     * @param  array<string, string>  $values
     * @param  array{step: int, check: int}  $limits
     * @return array{steps: list<array<string, mixed>>, url: string, title: string, refused: list<string>, video: string|null, halted: bool, log: list<array<string, mixed>>, device: array<string, mixed>|null, device_log: array{crash: string, app: string}}
     */
    public static function run(array $steps, array $pace, bool $captions, bool $record, array $values, ?string $device, ?string $token = null, array $limits = Limits::DEFAULT, ?string $logTag = null): array
    {
        $steps = array_map(fn (array $step) => BrowserCheck::filled(BrowserCheck::tidy($step), $values), $steps);
        $held = $captions ? array_sum(array_map(fn (array $step) => match (true) {
            isset($step['wait']) => (int) ((float) $step['wait'] * 1000),
            isset($step['note']) => BrowserCheck::noteHold($step['note']),
            default => 0,
        }, $steps)) : 0;

        /** @var array{steps: list<array<string, mixed>>, url: string, title: string, refused: list<string>, video?: string|null, halted?: bool, device?: array<string, mixed>, device_log?: array{crash: string, app: string}} $answer */
        $answer = Android::ask('/check', [
            'device' => $device,
            'steps' => $steps,
            'pace' => $pace,
            'captions' => $captions,
            'record' => $record,
            'token' => $token,
            'limits' => ['step' => $limits['step'] * 1000, 'check' => $limits['check'] * 1000],
            'logTag' => $logTag,
        ], $limits['check'] + 60 + (int) ceil((count($steps) * (3000 + $pace['pause']) + $held) / 1000) + ($record ? self::FILMING : 0))->json();

        return $answer + ['video' => null, 'halted' => false, 'log' => [], 'device' => null, 'device_log' => ['crash' => '', 'app' => '']];
    }

    /** Asks the device doing the check known by `$token` to stop after the step in hand. */
    public static function stop(string $token): bool
    {
        return (bool) Android::ask('/check/stop', ['token' => $token], 10)->json('running');
    }

    /**
     * What is on the device's screen now: each thing by the name a step goes
     * by and where it is in the picture, and the picture.
     *
     * @return array<string, mixed>
     */
    public static function look(?string $device): array
    {
        return Android::ask('/look', ['device' => $device], 60)->json();
    }

    /**
     * Holds the device while a check is built on it, step by step: `steps`
     * done there first. Answers as BrowserCheck::openLive does.
     *
     * @param  list<array<string, mixed>>  $steps
     * @param  array<string, string>  $values
     * @return array<string, mixed>
     */
    public static function openLive(?string $device, array $steps, array $values = []): array
    {
        return Android::ask('/live', [
            'device' => $device,
            'steps' => array_map(fn (array $step) => BrowserCheck::filled(BrowserCheck::tidy($step), $values), $steps),
        ], 300)->json();
    }

    /**
     * @param  array<string, mixed>  $step
     * @param  array<string, string>  $values
     * @return array<string, mixed>
     */
    public static function stepLive(string $id, array $step, array $values = []): array
    {
        return Android::ask("/live/{$id}/step", ['step' => BrowserCheck::filled(BrowserCheck::tidy($step), $values)], 300)->json();
    }

    public static function closeLive(string $id): void
    {
        rescue(fn () => Android::ask("/live/{$id}/close", [], 30), report: false);
    }
}
