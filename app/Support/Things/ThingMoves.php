<?php

namespace App\Support\Things;

use App\Models\Thing\Thing;

/**
 * A thing's outputs moved by name, for a time, then back to rest (#172):
 * the page's controls and MCP's move-thing alike, capped the same way --
 * each output's value within what it can be, its time one of FOR and never
 * past its part's longest -- and Stop all, which rests everything.
 */
final class ThingMoves
{
    /** How long a move may be asked for, s; 3 unless said. */
    public const FOR = [1, 3, 5, 10];

    public const FOR_DEFAULT = 3;

    /**
     * What an output can be set to, low and high, and whether it is only off
     * and on.
     *
     * @param  array{name: string, kind: string, pins: array<string, string>, settings: array<string, mixed>}  $part
     * @return array{low: float, high: float, onOff: bool}
     */
    public static function rangeOf(array $part): array
    {
        $s = $part['settings'];

        return match ($part['kind']) {
            'servo' => ($s['turn'] ?? '180') === '360' ? ['low' => -1.0, 'high' => 1.0, 'onOff' => false] : ['low' => 0.0, 'high' => 180.0, 'onOff' => false],
            'motor' => ['low' => -1.0, 'high' => 1.0, 'onOff' => false],
            default => ['low' => 0.0, 'high' => 1.0, 'onOff' => ! ($s['pwm'] ?? false)],
        };
    }

    /**
     * An output set to a value for so long, then back at rest; what was sent.
     *
     * @return array{part: string, value: float, for: int|float}
     *
     * @throws ThingProblem
     */
    public static function move(Thing $thing, string $name, mixed $value, mixed $for = null): array
    {
        $part = collect($thing->partsOf())->firstWhere('name', $name);

        if ($part === null || ! (ThingParts::KINDS[$part['kind']]['out'] ?? false)) {
            throw new ThingProblem("It has no output called \"{$name}\": its outputs are ".(implode(', ', self::outputs($thing)) ?: 'none yet').'.');
        }

        if (! is_numeric($value) && ! is_bool($value)) {
            throw new ThingProblem('"value" is a number.');
        }

        $range = self::rangeOf($part);
        $value = is_bool($value) ? (float) $value : (float) $value;

        if ($value < $range['low'] || $value > $range['high']) {
            throw new ThingProblem("\"{$name}\" goes from {$range['low']} to {$range['high']}".($range['onOff'] ? ': 0 is off, 1 on.' : '.'));
        }

        if ($range['onOff']) {
            $value = $value >= 0.5 ? 1.0 : 0.0;
        }

        $for ??= self::FOR_DEFAULT;

        if (! in_array((int) $for, self::FOR, true) || (float) $for !== (float) (int) $for) {
            throw new ThingProblem('"for" is '.implode(', ', self::FOR).' seconds.');
        }

        // Never past its own longest, nor the thing's cap
        $most = min((float) ($part['settings']['most_on'] ?? ThingParts::ON_FOR), (float) $thing->settingsOf()['most_on_cap']);
        $for = min((int) $for, $most);

        self::tell($thing, ['set' => [$name => $value], 'for' => $for]);

        return ['part' => $name, 'value' => $value, 'for' => $for];
    }

    /** Everything at rest, now. */
    public static function stopAll(Thing $thing): void
    {
        self::tell($thing, ['stop' => true]);
    }

    /** @return list<string> */
    public static function outputs(Thing $thing): array
    {
        return array_values(array_map(
            fn (array $part) => $part['name'],
            array_filter($thing->partsOf(), fn (array $part) => ThingParts::KINDS[$part['kind']]['out'] ?? false),
        ));
    }

    /**
     * @param  array<string, mixed>  $message
     *
     * @throws ThingProblem
     */
    private static function tell(Thing $thing, array $message): void
    {
        try {
            Broker::publish($thing, $message);
        } catch (ThingUnreached $problem) {
            throw new ThingProblem($problem->getMessage());
        }
    }
}
