<?php

namespace App\Support\FloorPlan;

use Illuminate\Validation\ValidationException;

/**
 * A house's description read (#140): its points and boxes in metres, x east
 * and y north, made board points (centimetres, y down); a point measured
 * along a wall and off it; and what is wrong with a description said back
 * in words, against "house". Shared by FromRooms and the parts it calls.
 */
final class Metres
{
    /**
     * A point in metres as a board point.
     *
     * @return array{x: float, y: float}
     */
    public static function at(float $x, float $y): array
    {
        return ['x' => round($x * 100, 2), 'y' => round(-$y * 100, 2) + 0.0];
    }

    /**
     * How far along a wall a point is, from its end a, and how far off it
     * (to its left, positive).
     *
     * @param  array{a: array{x: float, y: float}, b: array{x: float, y: float}}  $wall
     * @param  array{x: float, y: float}  $point
     * @return array{at: float, off: float}
     */
    public static function project(array $wall, array $point): array
    {
        $length = self::length($wall) ?: 1;
        $dx = ($wall['b']['x'] - $wall['a']['x']) / $length;
        $dy = ($wall['b']['y'] - $wall['a']['y']) / $length;
        $px = $point['x'] - $wall['a']['x'];
        $py = $point['y'] - $wall['a']['y'];

        return ['at' => $px * $dx + $py * $dy, 'off' => $px * $dy - $py * $dx];
    }

    /** @param  array{a: array{x: float, y: float}, b: array{x: float, y: float}}  $wall */
    public static function length(array $wall): float
    {
        return hypot($wall['b']['x'] - $wall['a']['x'], $wall['b']['y'] - $wall['a']['y']);
    }

    /**
     * A box [x1, y1, x2, y2] in metres, its corners put in order.
     *
     * @return array{float, float, float, float}
     */
    public static function rect(mixed $rect, string $what): array
    {
        if (! is_array($rect) || count($rect) !== 4 || count(array_filter($rect, 'is_numeric')) !== 4) {
            self::fail("{$what} needs \"rect\": [x1, y1, x2, y2] in metres.");
        }

        [$x1, $y1, $x2, $y2] = array_map('floatval', array_values($rect));

        return [min($x1, $x2), min($y1, $y2), max($x1, $x2), max($y1, $y2)];
    }

    /**
     * A point [x, y] in metres.
     *
     * @return array{float, float}
     */
    public static function point(mixed $point, string $what): array
    {
        if (! is_array($point) || count($point) !== 2 || count(array_filter($point, 'is_numeric')) !== 2) {
            self::fail("{$what} needs \"at\": [x, y] in metres.");
        }

        $values = array_values($point);

        return [(float) $values[0], (float) $values[1]];
    }

    public static function fail(string $message): never
    {
        throw ValidationException::withMessages(['house' => $message]);
    }
}
