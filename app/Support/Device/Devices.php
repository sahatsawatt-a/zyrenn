<?php

namespace App\Support\Device;

use App\Models\Browser\BrowserSuite;
use App\Models\User;
use Illuminate\Validation\ValidationException;

/**
 * The phones and tablets on this machine, and who may use them. A device is
 * the machine's own hardware, shared by everyone on it, and a check on one
 * installs apps and changes its settings: only the app's admins build on a
 * device or run a check there -- or the timetable, a workflow or a ticket of
 * a suite an admin made.
 */
final class Devices
{
    public static function allowed(?User $user): bool
    {
        return $user?->is_admin === true;
    }

    /** Whether a run of `$suite` started by `$by` (none: by itself) may use a device. */
    public static function allowedFor(?User $by, BrowserSuite $suite): bool
    {
        return self::allowed($by ?? $suite->creator);
    }

    /** @throws ValidationException naming why not */
    public static function mustBeAllowed(?User $user): void
    {
        if (! self::allowed($user)) {
            throw ValidationException::withMessages(['device' => 'Only the app\'s admins can use the Android devices.']);
        }
    }

    /**
     * The devices there are: each by its serial, with its model, Android,
     * screen, battery, and whether it is on USB or Wi-Fi -- and, when it
     * cannot be used yet, why.
     *
     * @return list<array<string, mixed>>
     */
    public static function all(): array
    {
        /** @var list<array<string, mixed>> $devices */
        $devices = Android::ask('/devices', timeout: 30)->json('devices') ?? [];

        return $devices;
    }

    /**
     * A device on the Wi-Fi: paired with the code its Wireless debugging
     * screen shows (`$code`), then connected to at the address it shows.
     *
     * @return array<string, mixed>
     */
    public static function connect(string $address, ?string $code = null): array
    {
        return Android::ask('/connect', array_filter(['address' => $address, 'code' => $code]), 30)->json();
    }
}
