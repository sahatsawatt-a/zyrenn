<?php

namespace App\Support\FloorPlan;

use Closure;

/**
 * A house described by its rooms (#140) -- each a box on its walls' centre
 * lines, in metres, x east and y north -- made into a floor plan's pieces:
 * an outside wall where only one room is, an inside one where two meet, none
 * where they are said to be open to each other, a balcony's railing where it
 * meets nothing; doors and windows put on the wall under the point given,
 * stairs turned the way they climb, furniture placed by its middle, fences
 * laid leg by leg along a path and gates put in the fence nearest. The same
 * as features/floorplans/samplePieces.ts does for the sample houses (shared cases
 * in tests/fixtures/floorplan-descriptions.json). Board units are centimetres
 * with y down, so north is up the plan.
 */
class FromRooms
{
    public const EXTERIOR = 20;

    public const INTERIOR = 10;

    /** How tall a balcony's railing is, cm. */
    private const RAILING = 110;

    /** The most rooms a description has, all storeys together. */
    public const MOST_ROOMS = 120;

    /**
     * Settings and pieces from a description.
     *
     * Given a plan already there -- its settings and pieces -- what is
     * described is added to it: on its storeys by id (a new id is a storey
     * above the top one), sharing the walls already there, its doors put on
     * those walls too.
     *
     * @param  array<string, mixed>  $house  storeys (each name, height in metres, rooms, open, doors, windows, stairs, furniture, fences, gates), and the roof, north, site
     * @param  list<array<string, mixed>>  $existing  the plan's pieces already there
     * @param  array<string, mixed>|null  $settings  the plan's settings already there
     * @param  list<string>  $taken  ids not to give again: those just taken away too
     * @return array{settings: array<string, mixed>, items: list<array<string, mixed>>, warnings: list<string>}
     */
    public static function build(array $house, array $existing = [], ?array $settings = null, array $taken = []): array
    {
        $storeys = $settings['storeys'] ?? [];
        $levels = [];
        $elevation = array_reduce($storeys, fn (float $top, array $one) => max($top, $one['elevation'] + $one['height']), 0.0);

        foreach (array_values((array) ($house['storeys'] ?? [])) as $index => $storey) {
            $id = (string) ($storey['id'] ?? ($index === 0 ? 'ground' : 'floor'.($index + 1)));
            $found = array_search($id, array_column($storeys, 'id'), true);

            if ($found !== false) {
                $levels[] = $storeys[$found];

                continue;
            }

            $height = (float) ($storey['height'] ?? 3.0) * 100;
            $made = [
                'id' => $id,
                'name' => trim((string) ($storey['name'] ?? ($index === 0 ? 'Ground floor' : 'Floor '.($index + 1)))),
                'elevation' => isset($storey['elevation']) ? (float) $storey['elevation'] * 100 : $elevation,
                'height' => $height,
            ];
            $storeys[] = $made;
            $levels[] = $made;
            $elevation = $made['elevation'] + $height;
        }

        if ($levels === []) {
            Metres::fail('A house has one storey at least, in "storeys".');
        }

        $taken = [...$taken, ...array_column($existing, 'id')];

        $used = array_flip($taken);
        $next = 0;
        $id = function (string $prefix) use (&$used, &$next): string {
            do {
                $made = $prefix.(++$next);
            } while (isset($used[$made]));

            $used[$made] = true;

            return $made;
        };

        $items = [];
        $rooms = 0;

        foreach (array_values((array) $house['storeys']) as $index => $storey) {
            $level = $levels[$index];
            // The walls already on this storey: shared, not doubled, and doors go on them too
            $there = array_values(array_filter($existing, fn ($item) => ($item['kind'] ?? null) === 'wall' && ($item['plan']['storey'] ?? null) === $level['id']));
            $roomsHere = array_values((array) ($storey['rooms'] ?? []));
            $rooms += count($roomsHere);

            if ($rooms > self::MOST_ROOMS) {
                Metres::fail('A house is described with '.self::MOST_ROOMS.' rooms at most.');
            }

            foreach ($roomsHere as $room) {
                Metres::rect($room['rect'] ?? null, 'Room "'.($room['name'] ?? '?').'"');
            }

            $walls = $there;

            foreach (self::wallsOf($roomsHere, array_values((array) ($storey['open'] ?? []))) as $wall) {
                $a = Metres::at($wall['a'][0], $wall['a'][1]);
                $b = Metres::at($wall['b'][0], $wall['b'][1]);

                if (self::covered($there, $a, $b)) {
                    continue;
                }

                $part = array_filter([
                    'storey' => $level['id'],
                    'a' => $a,
                    'b' => $b,
                    'thickness' => $wall['thickness'],
                    'exterior' => $wall['exterior'] ? true : null,
                    'height' => $wall['height'] ?? null,
                ], fn ($value) => $value !== null);
                $made = ['id' => $id('w'), 'kind' => 'wall', 'plan' => $part];
                $walls[] = $made;
                $items[] = $made;
            }

            // Columns cast in the walls: so many in the wall under each point
            foreach (array_values((array) ($storey['piers'] ?? [])) as $pier) {
                $point = Metres::point($pier['at'] ?? null, 'Columns');
                $at = Metres::at($point[0], $point[1]);

                foreach ($items as &$made) {
                    if ($made['kind'] === 'wall' && ($made['plan']['storey'] ?? null) === $level['id']) {
                        /** @var array{a: array{x: float, y: float}, b: array{x: float, y: float}} $line */
                        $line = $made['plan'];
                        $placed = Metres::project($line, $at);

                        if (abs($placed['off']) < 2 && $placed['at'] > 0 && $placed['at'] < Metres::length($line)) {
                            $made['plan']['piers'] = (int) ($pier['count'] ?? 2);
                        }
                    }
                }

                unset($made);
            }

            foreach ($roomsHere as $room) {
                [$x1, $y1, $x2, $y2] = Metres::rect($room['rect'], 'A room');
                $middle = Metres::at(($x1 + $x2) / 2, ($y1 + $y2) / 2);
                $items[] = [
                    'id' => $id('r'),
                    'kind' => 'room',
                    'x' => $middle['x'] - 100,
                    'y' => $middle['y'] - 30,
                    'width' => 200,
                    'height' => 60,
                    'text' => (string) ($room['name'] ?? 'Room'),
                    'plan' => ['storey' => $level['id'], 'floor' => $room['floor'] ?? 'tile', 'use' => $room['use'] ?? 'other', ...(! empty($room['open']) ? ['open' => true] : []), ...(! empty($room['void']) ? ['void' => true] : [])],
                ];
            }

            $items = [
                ...$items,
                ...self::openings($storey, $roomsHere, $level['id'], $walls, $id),
                ...self::stairs($storey, $level, $storeys, $id),
            ];

            // Fences, a leg each, and gates in them
            $fences = array_values(array_filter($existing, fn ($item) => ($item['kind'] ?? null) === 'fence' && ($item['plan']['storey'] ?? null) === $level['id']));
            $made = Runs::fences($storey, $level['id'], $id);
            $items = [...$items, ...$made, ...Runs::gates($storey, $level['id'], [...$fences, ...$made], $id)];

            $items = [...$items, ...FurnitureLaying::lay($storey, $roomsHere, $level['id'], $walls, $items, $id)];
        }

        $settings = ['storeys' => $storeys, 'exterior' => self::EXTERIOR, 'interior' => self::INTERIOR];

        foreach (['roof', 'site', 'walls'] as $part) {
            if (is_array($house[$part] ?? null)) {
                $settings[$part] = $house[$part];
            }
        }

        foreach (['north', 'raised'] as $number) {
            if (isset($house[$number])) {
                $settings[$number] = (float) $house[$number];
            }
        }

        $warnings = PlanMistakes::find($items, $settings);

        return ['settings' => $settings, 'items' => $items, 'warnings' => $warnings];
    }

    /**
     * A storey's doors and windows, given on it or in its rooms: each on the
     * wall nearest its point, a door opening into the room it is said to.
     *
     * @param  array<string, mixed>  $storey  as described
     * @param  list<array<string, mixed>>  $roomsHere  the storey's rooms, as described
     * @param  list<array<string, mixed>>  $walls  the storey's walls, those there and those just made
     * @param  Closure(string): string  $id  a new piece's id
     * @return list<array<string, mixed>>
     */
    private static function openings(array $storey, array $roomsHere, string $storeyId, array $walls, Closure $id): array
    {
        $made = [];

        $rawDoors = array_values((array) ($storey['doors'] ?? []));
        $rawWindows = array_values((array) ($storey['windows'] ?? []));
        foreach ($roomsHere as $room) {
            if (! empty($room['doors']) && is_array($room['doors'])) {
                foreach ($room['doors'] as $door) {
                    $rawDoors[] = array_merge(['into' => $room['name'] ?? null], (array) $door);
                }
            }
            if (! empty($room['windows']) && is_array($room['windows'])) {
                foreach ($room['windows'] as $window) {
                    $rawWindows[] = (array) $window;
                }
            }
        }

        $openings = [
            ...array_map(fn ($door) => [...(array) $door, 'door' => true], $rawDoors),
            ...array_map(fn ($window) => [...(array) $window, 'door' => false], $rawWindows),
        ];

        foreach ($openings as $opening) {
            $point = Metres::point($opening['at'] ?? null, $opening['door'] ? 'A door' : 'A window');
            $at = Metres::at($point[0], $point[1]);
            $found = null;

            foreach ($walls as $wall) {
                $placed = Metres::project($wall['plan'], $at);
                $length = Metres::length($wall['plan']);

                if (abs($placed['off']) < 25 && $placed['at'] > -5 && $placed['at'] < $length + 5 && ($found === null || abs($placed['off']) < abs($found['off']))) {
                    $found = ['wall' => $wall, ...$placed];
                }
            }

            if ($found === null) {
                Metres::fail(($opening['door'] ? 'A door' : 'A window')." at [{$point[0]}, {$point[1]}] is on no wall: put it on a room's edge where a wall is.");
            }

            $side = 'left';

            foreach ($roomsHere as $room) {
                if (($room['name'] ?? null) === ($opening['into'] ?? false)) {
                    [$x1, $y1, $x2, $y2] = Metres::rect($room['rect'], 'A room');
                    $side = Metres::project($found['wall']['plan'], Metres::at(($x1 + $x2) / 2, ($y1 + $y2) / 2))['off'] > 0 ? 'left' : 'right';
                }
            }

            $door = $opening['door'];
            $sill = $door ? 0 : (int) round((float) ($opening['sill'] ?? 0.9) * 100);
            $wallLen = Metres::length($found['wall']['plan']);
            $made[] = [
                'id' => $id($door ? 'd' : 'n'),
                'kind' => $door ? 'door' : 'window',
                'plan' => [
                    'storey' => $storeyId,
                    'wall' => $found['wall']['id'],
                    'at' => round(max(0.01, min($wallLen - 0.01, $found['at'])), 2),
                    'width' => (int) round((float) ($opening['width'] ?? ($door ? 0.8 : 1.2)) * 100),
                    'height' => isset($opening['height']) ? (int) round((float) $opening['height'] * 100) : ($door ? 205 : 210 - $sill),
                    'sill' => $sill,
                    'style' => $opening['style'] ?? ($door ? 'single' : 'sliding'),
                    'hinge' => 'a',
                    'side' => $side,
                ],
            ];
        }

        return $made;
    }

    /**
     * A storey's stairs, each turned the way it climbs, up to the storey
     * above.
     *
     * @param  array<string, mixed>  $storey  as described
     * @param  array{id: string, elevation: float|int, height: float|int}  $level  the storey
     * @param  list<array<string, mixed>>  $storeys  every storey
     * @param  Closure(string): string  $id  a new piece's id
     * @return list<array<string, mixed>>
     */
    private static function stairs(array $storey, array $level, array $storeys, Closure $id): array
    {
        $made = [];

        foreach (array_values((array) ($storey['stairs'] ?? [])) as $stair) {
            [$x1, $y1, $x2, $y2] = Metres::rect($stair['rect'] ?? null, 'A stair');
            $climbs = (string) ($stair['climbs'] ?? 'N');
            $alongY = $climbs === 'N' || $climbs === 'S';
            $placed = match ($climbs) {
                'S' => [Metres::at($x2, $y2), 90],
                'E' => [Metres::at($x1, $y2), 0],
                'W' => [Metres::at($x2, $y1), 180],
                default => [Metres::at($x1, $y1), -90],
            };
            $higher = array_filter($storeys, fn ($one) => $one['elevation'] > $level['elevation']);
            usort($higher, fn ($m, $n) => $m['elevation'] <=> $n['elevation']);
            $above = $higher[0]['id'] ?? null;
            $made[] = [
                'id' => $id('s'),
                'kind' => 'stair',
                'x' => $placed[0]['x'],
                'y' => $placed[0]['y'],
                'width' => (int) round(($alongY ? $y2 - $y1 : $x2 - $x1) * 100),
                'height' => (int) round(($alongY ? $x2 - $x1 : $y2 - $y1) * 100),
                'rotation' => $placed[1],
                'plan' => array_filter([
                    'storey' => $level['id'],
                    'to' => $above,
                    'risers' => isset($stair['risers']) ? (int) $stair['risers'] : null,
                ], fn ($value) => $value !== null),
            ];
        }

        return $made;
    }

    /**
     * The walls the rooms make, as features/floorplans/samplePieces.ts wallsOf.
     *
     * @param  list<array<string, mixed>>  $rooms
     * @param  list<mixed>  $open
     * @return list<array{a: array{float, float}, b: array{float, float}, thickness: int, exterior: bool, height?: int}>
     */
    private static function wallsOf(array $rooms, array $open): array
    {
        $lines = [];

        foreach ($rooms as $room) {
            [$x1, $y1, $x2, $y2] = Metres::rect($room['rect'], 'A room');
            $outdoor = ! empty($room['outdoor']);

            foreach ([['y', $y1, $x1, $x2], ['y', $y2, $x1, $x2], ['x', $x1, $y1, $y2], ['x', $x2, $y1, $y2]] as [$axis, $at, $from, $to]) {
                $lines[$axis.':'.number_format($at, 3, '.', '')][] = ['axis' => $axis, 'at' => $at, 'from' => $from, 'to' => $to, 'outdoor' => $outdoor];
            }
        }

        $near = fn (float $m, float $n) => abs($m - $n) < 0.001;
        $openRects = array_map(fn ($rect) => Metres::rect($rect, 'An open edge'), $open);
        $walls = [];

        foreach ($lines as $line) {
            $axis = $line[0]['axis'];
            $c = $line[0]['at'];
            $cuts = array_values(array_unique(array_merge(...array_map(fn ($edge) => [$edge['from'], $edge['to']], $line)), SORT_REGULAR));
            sort($cuts);
            /** @var array{from: float, to: float, kind: string}|null $run */
            $run = null;
            $flush = function () use (&$run, &$walls, $axis, $c) {
                if ($run === null) {
                    return;
                }

                [$kind, $height] = array_pad(explode('|', $run['kind']), 2, null);
                $walls[] = [
                    'a' => $axis === 'y' ? [$run['from'], $c] : [$c, $run['from']],
                    'b' => $axis === 'y' ? [$run['to'], $c] : [$c, $run['to']],
                    'thickness' => $kind === 'out' ? self::EXTERIOR : self::INTERIOR,
                    'exterior' => $kind === 'out',
                    ...($height ? ['height' => (int) $height] : []),
                ];
                $run = null;
            };

            for ($i = 0; $i + 1 < count($cuts); $i++) {
                $from = $cuts[$i];
                $to = $cuts[$i + 1];
                $middle = ($from + $to) / 2;
                $by = array_filter($line, fn ($edge) => $edge['from'] <= $middle && $edge['to'] >= $middle);
                $indoor = count(array_filter($by, fn ($edge) => ! $edge['outdoor']));
                $isOpen = false;

                foreach ($openRects as [$ox1, $oy1, $ox2, $oy2]) {
                    if ($axis === 'y'
                        ? $near($oy1, $c) && $near($oy2, $c) && min($ox1, $ox2) <= $middle && max($ox1, $ox2) >= $middle
                        : $near($ox1, $c) && $near($ox2, $c) && min($oy1, $oy2) <= $middle && max($oy1, $oy2) >= $middle) {
                        $isOpen = true;
                    }
                }

                $kind = $isOpen ? null : ($indoor === 1 ? 'out' : ($indoor >= 2 ? 'in' : (count($by) === 1 ? 'in|'.self::RAILING : null)));

                if ($run !== null && ($kind !== $run['kind'] || ! $near($run['to'], $from))) {
                    $flush();
                }

                if ($kind !== null) {
                    $run = $run !== null ? [...$run, 'to' => $to] : ['from' => $from, 'to' => $to, 'kind' => $kind];
                }
            }

            $flush();
        }

        return $walls;
    }

    /**
     * Whether a wall already runs the whole way along from a to b.
     *
     * @param  list<array<string, mixed>>  $walls
     * @param  array{x: float, y: float}  $a
     * @param  array{x: float, y: float}  $b
     */
    private static function covered(array $walls, array $a, array $b): bool
    {
        foreach ($walls as $wall) {
            $one = Metres::project($wall['plan'], $a);
            $two = Metres::project($wall['plan'], $b);
            $length = Metres::length($wall['plan']);

            if (abs($one['off']) <= 1 && abs($two['off']) <= 1 && min($one['at'], $two['at']) >= -1 && max($one['at'], $two['at']) <= $length + 1) {
                return true;
            }
        }

        return false;
    }
}
