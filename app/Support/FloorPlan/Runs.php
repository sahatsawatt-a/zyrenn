<?php

namespace App\Support\FloorPlan;

use Closure;

/**
 * What a house's description lays along a path (#140): fences, a leg each,
 * their ends shared so they join (a fence or a hedge given as furniture with
 * a "path" too, their old shorthand); gates put in the fence nearest; and
 * the pieces of a furniture run, each as long as its leg. Metres in, board
 * points out, as FromRooms has them.
 */
final class Runs
{
    /** The run pieces laid as fences when given a "path", each its fence's style. */
    public const FENCE_PIECES = ['fence' => 'mesh', 'hedge' => 'hedge'];

    /** The most points a run's path has. */
    private const MOST_POINTS = 200;

    /** The longest one piece of a run is, cm: a longer leg is laid as several. */
    private const LONGEST = 5000;

    /** Whether a piece of furniture described is a fence or hedge laid along its path. */
    public static function isFence(mixed $piece): bool
    {
        return is_array($piece) && isset($piece['path'], self::FENCE_PIECES[$piece['piece'] ?? '']);
    }

    /**
     * A storey's fences, leg by leg, and its fences and hedges given as
     * furniture along a path.
     *
     * @param  array<string, mixed>  $storey  as described
     * @param  Closure(string): string  $id  a new piece's id
     * @return list<array<string, mixed>>
     */
    public static function fences(array $storey, string $storeyId, Closure $id): array
    {
        $runs = [
            ...array_values((array) ($storey['fences'] ?? [])),
            ...array_values(array_filter(array_map(fn ($piece) => self::isFence($piece) ? [...$piece, 'style' => self::FENCE_PIECES[$piece['piece']]] : null, (array) ($storey['furniture'] ?? [])))),
        ];
        $made = [];

        foreach ($runs as $run) {
            $run = (array) $run;
            $style = (string) ($run['style'] ?? 'mesh');

            if (! isset(PlanItems::FENCE_STYLES[$style])) {
                Metres::fail("A fence's style is \"{$style}\": use ".implode(', ', array_keys(PlanItems::FENCE_STYLES)).'.');
            }

            $path = $run['path'] ?? null;

            // Closed: the last point joined to the first, unless it is the first
            if (! empty($run['closed']) && is_array($path) && count($path) > 2) {
                $path = array_values($path);
                $ends = array_map(fn ($point) => is_array($point) ? array_map('floatval', array_values($point)) : null, [$path[0], end($path)]);

                if ($ends[0] !== $ends[1]) {
                    $path[] = $path[0];
                }
            }

            foreach (self::legs($path, 'A fence', false) as [$from, $to]) {
                $made[] = ['id' => $id('e'), 'kind' => 'fence', 'plan' => array_filter([
                    'storey' => $storeyId,
                    'a' => $from,
                    'b' => $to,
                    'style' => $style,
                    'thickness' => isset($run['depth']) ? round((float) $run['depth'] * 100, 2) : null,
                    'height' => isset($run['height']) ? round((float) $run['height'] * 100, 2) : null,
                ], fn ($value) => $value !== null)];
            }
        }

        return $made;
    }

    /**
     * A storey's gates, each in the fence nearest, within a metre.
     *
     * @param  array<string, mixed>  $storey  as described
     * @param  list<array<string, mixed>>  $fences  the storey's fences, those there and those just made
     * @param  Closure(string): string  $id  a new piece's id
     * @return list<array<string, mixed>>
     */
    public static function gates(array $storey, string $storeyId, array $fences, Closure $id): array
    {
        $made = [];

        foreach (array_values((array) ($storey['gates'] ?? [])) as $gate) {
            $gate = (array) $gate;
            $point = Metres::point($gate['at'] ?? null, 'A gate');
            $at = Metres::at($point[0], $point[1]);
            $found = null;

            foreach ($fences as $fence) {
                $placed = Metres::project($fence['plan'], $at);
                $length = Metres::length($fence['plan']);
                $along = max(0, min($length, $placed['at']));
                // How far from the fence, its ends included
                $off = hypot($placed['off'], $placed['at'] - $along);

                if ($off <= 100 && ($found === null || $off < $found['off'])) {
                    $found = ['fence' => $fence, 'at' => $along, 'off' => $off];
                }
            }

            if ($found === null) {
                Metres::fail("A gate at [{$point[0]}, {$point[1]}] is on no fence: put it within 1 m of a fence on its storey.");
            }

            $style = (string) ($gate['style'] ?? 'sliding');

            if (! isset(PlanItems::GATE_STYLES[$style])) {
                Metres::fail("A gate's style is \"{$style}\": use ".implode(', ', array_keys(PlanItems::GATE_STYLES)).'.');
            }

            $made[] = ['id' => $id('g'), 'kind' => 'gate', 'plan' => [
                'storey' => $storeyId,
                'wall' => $found['fence']['id'],
                'at' => round($found['at'], 2),
                'width' => isset($gate['width']) ? round((float) $gate['width'] * 100, 2) : PlanItems::GATE_STYLES[$style],
                'height' => isset($gate['height']) ? round((float) $gate['height'] * 100, 2) : 200,
                'sill' => 0,
                'style' => $style,
                'hinge' => 'a',
                'side' => 'left',
            ]];
        }

        return $made;
    }

    /**
     * A run's legs, board points: one longer than a piece can be split evenly
     * (a fence's never is).
     *
     * @return list<array{array{x: float, y: float}, array{x: float, y: float}}>
     */
    public static function legs(mixed $path, string $piece, bool $split = true): array
    {
        $piece = $split ? "\"{$piece}\"" : $piece;

        if (! is_array($path) || count($path) < 2 || count($path) > self::MOST_POINTS) {
            Metres::fail("{$piece} needs \"path\": [[x, y], [x, y], ...] in metres, 2 to ".self::MOST_POINTS.' points.');
        }

        $points = [];

        foreach (array_values($path) as $i => $point) {
            if (! is_array($point) || count($point) !== 2 || count(array_filter($point, 'is_numeric')) !== 2) {
                Metres::fail("{$piece}'s path point ".($i + 1).' is not [x, y] in metres.');
            }

            $points[] = array_map('floatval', array_values($point));
        }
        $legs = [];

        for ($i = 1; $i < count($points); $i++) {
            $from = Metres::at(...$points[$i - 1]);
            $to = Metres::at(...$points[$i]);
            $length = hypot($to['x'] - $from['x'], $to['y'] - $from['y']);

            if ($length < 5) {
                Metres::fail("{$piece}'s path has a leg under 5 cm, at point ".($i + 1).'.');
            }

            $pieces = $split ? (int) ceil($length / self::LONGEST) : 1;

            // Whole, its ends the very points: the legs either side share them
            if ($pieces === 1) {
                $legs[] = [$from, $to];

                continue;
            }

            for ($j = 0; $j < $pieces; $j++) {
                $legs[] = [
                    ['x' => $from['x'] + ($to['x'] - $from['x']) * $j / $pieces, 'y' => $from['y'] + ($to['y'] - $from['y']) * $j / $pieces],
                    ['x' => $from['x'] + ($to['x'] - $from['x']) * ($j + 1) / $pieces, 'y' => $from['y'] + ($to['y'] - $from['y']) * ($j + 1) / $pieces],
                ];
            }
        }

        return $legs;
    }

    /**
     * A piece laid from one point to another, its middle line on that line:
     * as long as the leg, turned to it about its corner (an unturned piece
     * lies along +x from its top-left corner).
     *
     * @param  array{x: float, y: float}  $from
     * @param  array{x: float, y: float}  $to
     * @return array{x: float, y: float, width: float, height: float, rotation: float}
     */
    public static function along(array $from, array $to, float $depth): array
    {
        $turn = atan2($to['y'] - $from['y'], $to['x'] - $from['x']);

        return [
            'x' => round($from['x'] + $depth / 2 * sin($turn), 2),
            'y' => round($from['y'] - $depth / 2 * cos($turn), 2) + 0.0,
            'width' => round(hypot($to['x'] - $from['x'], $to['y'] - $from['y']), 2),
            'height' => $depth,
            'rotation' => round(rad2deg($turn), 2) + 0.0,
        ];
    }
}
