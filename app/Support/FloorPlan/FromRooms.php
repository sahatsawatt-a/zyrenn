<?php

namespace App\Support\FloorPlan;

use Illuminate\Support\Arr;
use Illuminate\Validation\ValidationException;

/**
 * A house described by its rooms (#140) -- each a box on its walls' centre
 * lines, in metres, x east and y north -- made into a floor plan's pieces:
 * an outside wall where only one room is, an inside one where two meet, none
 * where they are said to be open to each other, a balcony's railing where it
 * meets nothing; doors and windows put on the wall under the point given,
 * stairs turned the way they climb, furniture placed by its middle, fences
 * laid leg by leg along a path and gates put in the fence nearest. The same
 * as features/floorplans/samples.ts does for the sample houses (shared cases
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
     * @return array{settings: array<string, mixed>, items: list<array<string, mixed>>}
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
            self::fail('A house has one storey at least, in "storeys".');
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
                self::fail('A house is described with '.self::MOST_ROOMS.' rooms at most.');
            }

            foreach ($roomsHere as $room) {
                self::rect($room['rect'] ?? null, 'Room "'.($room['name'] ?? '?').'"');
            }

            $walls = $there;

            foreach (self::wallsOf($roomsHere, array_values((array) ($storey['open'] ?? []))) as $wall) {
                $a = self::at($wall['a'][0], $wall['a'][1]);
                $b = self::at($wall['b'][0], $wall['b'][1]);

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
                $point = self::point($pier['at'] ?? null, 'Columns');
                $at = self::at($point[0], $point[1]);

                foreach ($items as &$made) {
                    if ($made['kind'] === 'wall' && ($made['plan']['storey'] ?? null) === $level['id']) {
                        /** @var array{a: array{x: float, y: float}, b: array{x: float, y: float}} $line */
                        $line = $made['plan'];
                        $placed = self::project($line, $at);

                        if (abs($placed['off']) < 2 && $placed['at'] > 0 && $placed['at'] < self::length($line)) {
                            $made['plan']['piers'] = (int) ($pier['count'] ?? 2);
                        }
                    }
                }

                unset($made);
            }

            foreach ($roomsHere as $room) {
                [$x1, $y1, $x2, $y2] = self::rect($room['rect'], 'A room');
                $middle = self::at(($x1 + $x2) / 2, ($y1 + $y2) / 2);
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
                $point = self::point($opening['at'] ?? null, $opening['door'] ? 'A door' : 'A window');
                $at = self::at($point[0], $point[1]);
                $found = null;

                foreach ($walls as $wall) {
                    $placed = self::project($wall['plan'], $at);
                    $length = self::length($wall['plan']);

                    if (abs($placed['off']) < 25 && $placed['at'] > -5 && $placed['at'] < $length + 5 && ($found === null || abs($placed['off']) < abs($found['off']))) {
                        $found = ['wall' => $wall, ...$placed];
                    }
                }

                if ($found === null) {
                    self::fail(($opening['door'] ? 'A door' : 'A window')." at [{$point[0]}, {$point[1]}] is on no wall: put it on a room's edge where a wall is.");
                }

                $side = 'left';

                foreach ($roomsHere as $room) {
                    if (($room['name'] ?? null) === ($opening['into'] ?? false)) {
                        [$x1, $y1, $x2, $y2] = self::rect($room['rect'], 'A room');
                        $side = self::project($found['wall']['plan'], self::at(($x1 + $x2) / 2, ($y1 + $y2) / 2))['off'] > 0 ? 'left' : 'right';
                    }
                }

                $door = $opening['door'];
                $sill = $door ? 0 : (int) round((float) ($opening['sill'] ?? 0.9) * 100);
                $wallLen = self::length($found['wall']['plan']);
                $items[] = [
                    'id' => $id($door ? 'd' : 'n'),
                    'kind' => $door ? 'door' : 'window',
                    'plan' => [
                        'storey' => $level['id'],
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

            foreach (array_values((array) ($storey['stairs'] ?? [])) as $stair) {
                [$x1, $y1, $x2, $y2] = self::rect($stair['rect'] ?? null, 'A stair');
                $climbs = (string) ($stair['climbs'] ?? 'N');
                $alongY = $climbs === 'N' || $climbs === 'S';
                $placed = match ($climbs) {
                    'S' => [self::at($x2, $y2), 90],
                    'E' => [self::at($x1, $y2), 0],
                    'W' => [self::at($x2, $y1), 180],
                    default => [self::at($x1, $y1), -90],
                };
                $higher = array_filter($storeys, fn ($one) => $one['elevation'] > $level['elevation']);
                usort($higher, fn ($m, $n) => $m['elevation'] <=> $n['elevation']);
                $above = $higher[0]['id'] ?? null;
                $items[] = [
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

            // Fences, and a fence or a hedge laid as furniture along a path
            // (their old shorthand): a fence a leg, its ends shared so they join
            $fences = array_values(array_filter($existing, fn ($item) => ($item['kind'] ?? null) === 'fence' && ($item['plan']['storey'] ?? null) === $level['id']));
            $runs = [
                ...array_values((array) ($storey['fences'] ?? [])),
                ...array_values(array_filter(array_map(fn ($piece) => is_array($piece) && isset($piece['path'], self::FENCE_PIECES[$piece['piece'] ?? '']) ? [...$piece, 'style' => self::FENCE_PIECES[$piece['piece']]] : null, (array) ($storey['furniture'] ?? [])))),
            ];

            foreach ($runs as $run) {
                $run = (array) $run;
                $style = (string) ($run['style'] ?? 'mesh');

                if (! isset(PlanItems::FENCE_STYLES[$style])) {
                    self::fail("A fence's style is \"{$style}\": use ".implode(', ', array_keys(PlanItems::FENCE_STYLES)).'.');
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
                    $made = ['id' => $id('e'), 'kind' => 'fence', 'plan' => array_filter([
                        'storey' => $level['id'],
                        'a' => $from,
                        'b' => $to,
                        'style' => $style,
                        'thickness' => isset($run['depth']) ? round((float) $run['depth'] * 100, 2) : null,
                        'height' => isset($run['height']) ? round((float) $run['height'] * 100, 2) : null,
                    ], fn ($value) => $value !== null)];
                    $fences[] = $made;
                    $items[] = $made;
                }
            }

            // Gates: in the fence nearest, within a metre
            foreach (array_values((array) ($storey['gates'] ?? [])) as $gate) {
                $gate = (array) $gate;
                $point = self::point($gate['at'] ?? null, 'A gate');
                $at = self::at($point[0], $point[1]);
                $found = null;

                foreach ($fences as $fence) {
                    $placed = self::project($fence['plan'], $at);
                    $length = self::length($fence['plan']);
                    $along = max(0, min($length, $placed['at']));
                    // How far from the fence, its ends included
                    $off = hypot($placed['off'], $placed['at'] - $along);

                    if ($off <= 100 && ($found === null || $off < $found['off'])) {
                        $found = ['fence' => $fence, 'at' => $along, 'off' => $off];
                    }
                }

                if ($found === null) {
                    self::fail("A gate at [{$point[0]}, {$point[1]}] is on no fence: put it within 1 m of a fence on its storey.");
                }

                $style = (string) ($gate['style'] ?? 'sliding');

                if (! isset(PlanItems::GATE_STYLES[$style])) {
                    self::fail("A gate's style is \"{$style}\": use ".implode(', ', array_keys(PlanItems::GATE_STYLES)).'.');
                }

                $items[] = ['id' => $id('g'), 'kind' => 'gate', 'plan' => [
                    'storey' => $level['id'],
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

            // Room mapping with interior boundaries
            $roomMap = [];
            foreach ($roomsHere as $room) {
                [$rx1, $ry1, $rx2, $ry2] = self::rect($room['rect'], 'A room');
                $name = (string) ($room['name'] ?? 'Room');
                $tNorth = self::wallThicknessNear($walls, $rx1, $rx2, $ry2, 'y') / 200;
                $tSouth = self::wallThicknessNear($walls, $rx1, $rx2, $ry1, 'y') / 200;
                $tWest = self::wallThicknessNear($walls, $ry1, $ry2, $rx1, 'x') / 200;
                $tEast = self::wallThicknessNear($walls, $ry1, $ry2, $rx2, 'x') / 200;

                $roomMap[$name] = [
                    'name' => $name,
                    'rect' => [$rx1, $ry1, $rx2, $ry2],
                    'inner' => [
                        'x_min' => $rx1 + $tWest,
                        'x_max' => $rx2 - $tEast,
                        'y_min' => $ry1 + $tSouth,
                        'y_max' => $ry2 - $tNorth,
                    ],
                    'doors' => self::doorZonesOf($items, $walls, $level['id'], $rx1, $ry1, $rx2, $ry2),
                ];
            }

            // Collect all furniture from rooms and storey
            $rawFurniture = [];
            foreach ($roomsHere as $room) {
                if (! empty($room['furniture']) && is_array($room['furniture'])) {
                    foreach ($room['furniture'] as $item) {
                        if (is_array($item)) {
                            $rawFurniture[] = array_merge(['room' => $room['name'] ?? null], $item);
                        }
                    }
                }
            }
            foreach (array_values((array) ($storey['furniture'] ?? [])) as $item) {
                if (is_array($item)) {
                    $rawFurniture[] = $item;
                }
            }

            // Expand chain runs (e.g. chain: ["stove", "sink"])
            $expandedFurniture = [];
            foreach ($rawFurniture as $piece) {
                $expandedFurniture[] = $piece;
                if (! empty($piece['chain']) && is_array($piece['chain'])) {
                    foreach ($piece['chain'] as $chained) {
                        $chainedItem = is_string($chained) ? ['piece' => $chained] : (array) $chained;
                        $expandedFurniture[] = array_merge([
                            'room' => $piece['room'] ?? $piece['in'] ?? null,
                            'against' => $piece['against'] ?? null,
                        ], $chainedItem);
                    }
                }
            }

            $wallRuns = [];
            $placedPieces = [];
            $placedByPiece = [];

            foreach ($expandedFurniture as $piece) {
                // Laid as a fence above
                if (is_array($piece) && isset($piece['path'], self::FENCE_PIECES[$piece['piece'] ?? ''])) {
                    continue;
                }

                $size = Furniture::size((string) ($piece['piece'] ?? ''));

                if ($size === null) {
                    self::fail('"'.($piece['piece'] ?? '').'" is not a piece of furniture: use '.implode(', ', Furniture::ids()).'.');
                }

                $plan = array_filter([
                    'storey' => $level['id'],
                    'piece' => $piece['piece'],
                    'height' => isset($piece['height']) ? (float) $piece['height'] * 100 : $size['height'],
                    'lift' => $size['lift'] ?? null,
                ], fn ($value) => $value !== null);
                $draw = self::drawOf((string) $piece['piece']);

                // A run laid along a line: a piece a leg, as long as its leg
                if (isset($piece['path'])) {
                    if ($draw !== 'run') {
                        self::fail("\"{$piece['piece']}\" is not laid along a line: \"path\" is for ".implode(', ', self::drawn('run')).'.');
                    }

                    $depth = isset($piece['depth']) ? (float) $piece['depth'] * 100 : $size['depth'];

                    foreach (self::legs($piece['path'], (string) $piece['piece']) as [$from, $to]) {
                        $items[] = ['id' => $id('f'), 'kind' => 'furniture', ...self::along($from, $to, $depth), 'plan' => $plan];
                    }

                    continue;
                }

                // An area sized to its box
                if (isset($piece['rect'])) {
                    if ($draw !== 'area') {
                        self::fail("\"{$piece['piece']}\" is not sized to a box: \"rect\" is for ".implode(', ', self::drawn('area')).'.');
                    }

                    [$x1, $y1, $x2, $y2] = self::rect($piece['rect'], "\"{$piece['piece']}\"");

                    if ($x2 - $x1 < 0.1 || $y2 - $y1 < 0.1 || $x2 - $x1 > 50 || $y2 - $y1 > 50) {
                        self::fail("\"{$piece['piece']}\"'s rect is 0.1 to 50 m a side: lay a bigger one as several.");
                    }

                    $corner = self::at($x1, $y2);
                    $items[] = ['id' => $id('f'), 'kind' => 'furniture', 'x' => $corner['x'], 'y' => $corner['y'], 'width' => round(($x2 - $x1) * 100, 2), 'height' => round(($y2 - $y1) * 100, 2), 'rotation' => 0, 'plan' => $plan];

                    continue;
                }

                $placements = self::resolveFurniturePlacement(
                    $piece,
                    $size,
                    $roomMap,
                    $wallRuns,
                    $placedPieces,
                    $placedByPiece
                );

                foreach ($placements as $pl) {
                    $width = $pl['width'];
                    $depth = $pl['depth'];
                    $turn = $pl['turn'];
                    $radians = deg2rad($turn);
                    $centre = self::at($pl['point'][0], $pl['point'][1]);
                    $dx = $width / 2 * cos($radians) - $depth / 2 * sin($radians);
                    $dy = $width / 2 * sin($radians) + $depth / 2 * cos($radians);
                    $pieceId = $id('f');
                    $items[] = [
                        'id' => $pieceId,
                        'kind' => 'furniture',
                        'x' => round($centre['x'] - $dx),
                        'y' => round($centre['y'] - $dy),
                        'width' => $width,
                        'height' => $depth,
                        'rotation' => $turn,
                        'plan' => $plan,
                    ];

                    $record = [
                        'id' => $pieceId,
                        'piece' => (string) $piece['piece'],
                        'centre' => $pl['point'],
                        'width' => $width,
                        'height' => $depth,
                        'turn' => $turn,
                    ];
                    $placedPieces[$pieceId] = $record;
                    if (! empty($piece['id'])) {
                        $placedPieces[(string) $piece['id']] = $record;
                    }
                    $placedByPiece[(string) $piece['piece']][] = $record;
                }
            }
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

        $warnings = self::detectMistakes($items, $settings);

        return ['settings' => $settings, 'items' => $items, 'warnings' => $warnings];
    }

    /**
     * The turn that makes a piece face a way: unturned, its front (the side
     * one stands or sits at, a sign's face) looks south; 90 west, 180 north,
     * 270 east -- as features/floorplans/furniture.ts turnFacing has it.
     */
    public static function turnFacing(mixed $facing): int
    {
        $turns = ['south' => 0, 'west' => 90, 'north' => 180, 'east' => 270];
        $way = strtolower(trim((string) $facing));

        if (! isset($turns[$way])) {
            self::fail('"facing" is north, east, south or west, the way its front looks.');
        }

        return $turns[$way];
    }

    /**
     * How a piece is laid: "run" along a line (a fence), "area" sized to a
     * box (paving), or null, put by its middle.
     */
    public static function drawOf(string $piece): ?string
    {
        $draw = Arr::get(Furniture::all(), $piece.'.draw');

        return is_string($draw) ? $draw : null;
    }

    /**
     * The pieces laid one way.
     *
     * @return list<string>
     */
    private static function drawn(string $draw): array
    {
        return array_values(array_filter(Furniture::ids(), fn ($id) => self::drawOf($id) === $draw));
    }

    /** The run pieces laid as fences when given a "path", each its fence's style. */
    private const FENCE_PIECES = ['fence' => 'mesh', 'hedge' => 'hedge'];

    /** The most points a run's path has. */
    private const MOST_POINTS = 200;

    /** The longest one piece of a run is, cm: a longer leg is laid as several. */
    private const LONGEST = 5000;

    /**
     * A run's legs, board points: one longer than a piece can be split evenly
     * (a fence's never is).
     *
     * @return list<array{array{x: float, y: float}, array{x: float, y: float}}>
     */
    private static function legs(mixed $path, string $piece, bool $split = true): array
    {
        $piece = $split ? "\"{$piece}\"" : $piece;

        if (! is_array($path) || count($path) < 2 || count($path) > self::MOST_POINTS) {
            self::fail("{$piece} needs \"path\": [[x, y], [x, y], ...] in metres, 2 to ".self::MOST_POINTS.' points.');
        }

        $points = [];

        foreach (array_values($path) as $i => $point) {
            if (! is_array($point) || count($point) !== 2 || count(array_filter($point, 'is_numeric')) !== 2) {
                self::fail("{$piece}'s path point ".($i + 1).' is not [x, y] in metres.');
            }

            $points[] = array_map('floatval', array_values($point));
        }
        $legs = [];

        for ($i = 1; $i < count($points); $i++) {
            $from = self::at(...$points[$i - 1]);
            $to = self::at(...$points[$i]);
            $length = hypot($to['x'] - $from['x'], $to['y'] - $from['y']);

            if ($length < 5) {
                self::fail("{$piece}'s path has a leg under 5 cm, at point ".($i + 1).'.');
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
    private static function along(array $from, array $to, float $depth): array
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

    /**
     * The walls the rooms make, as features/floorplans/samples.ts wallsOf.
     *
     * @param  list<array<string, mixed>>  $rooms
     * @param  list<mixed>  $open
     * @return list<array{a: array{float, float}, b: array{float, float}, thickness: int, exterior: bool, height?: int}>
     */
    private static function wallsOf(array $rooms, array $open): array
    {
        $lines = [];

        foreach ($rooms as $room) {
            [$x1, $y1, $x2, $y2] = self::rect($room['rect'], 'A room');
            $outdoor = ! empty($room['outdoor']);

            foreach ([['y', $y1, $x1, $x2], ['y', $y2, $x1, $x2], ['x', $x1, $y1, $y2], ['x', $x2, $y1, $y2]] as [$axis, $at, $from, $to]) {
                $lines[$axis.':'.number_format($at, 3, '.', '')][] = ['axis' => $axis, 'at' => $at, 'from' => $from, 'to' => $to, 'outdoor' => $outdoor];
            }
        }

        $near = fn (float $m, float $n) => abs($m - $n) < 0.001;
        $openRects = array_map(fn ($rect) => self::rect($rect, 'An open edge'), $open);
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
            $one = self::project($wall['plan'], $a);
            $two = self::project($wall['plan'], $b);
            $length = self::length($wall['plan']);

            if (abs($one['off']) <= 1 && abs($two['off']) <= 1 && min($one['at'], $two['at']) >= -1 && max($one['at'], $two['at']) <= $length + 1) {
                return true;
            }
        }

        return false;
    }

    /** @return array{x: float, y: float} */
    private static function at(float $x, float $y): array
    {
        return ['x' => round($x * 100, 2), 'y' => round(-$y * 100, 2) + 0.0];
    }

    /**
     * @param  array{a: array{x: float, y: float}, b: array{x: float, y: float}}  $wall
     * @param  array{x: float, y: float}  $point
     * @return array{at: float, off: float}
     */
    private static function project(array $wall, array $point): array
    {
        $length = self::length($wall) ?: 1;
        $dx = ($wall['b']['x'] - $wall['a']['x']) / $length;
        $dy = ($wall['b']['y'] - $wall['a']['y']) / $length;
        $px = $point['x'] - $wall['a']['x'];
        $py = $point['y'] - $wall['a']['y'];

        return ['at' => $px * $dx + $py * $dy, 'off' => $px * $dy - $py * $dx];
    }

    /** @param  array{a: array{x: float, y: float}, b: array{x: float, y: float}}  $wall */
    private static function length(array $wall): float
    {
        return hypot($wall['b']['x'] - $wall['a']['x'], $wall['b']['y'] - $wall['a']['y']);
    }

    /** @return array{float, float, float, float} */
    private static function rect(mixed $rect, string $what): array
    {
        if (! is_array($rect) || count($rect) !== 4 || count(array_filter($rect, 'is_numeric')) !== 4) {
            self::fail("{$what} needs \"rect\": [x1, y1, x2, y2] in metres.");
        }

        [$x1, $y1, $x2, $y2] = array_map('floatval', array_values($rect));

        return [min($x1, $x2), min($y1, $y2), max($x1, $x2), max($y1, $y2)];
    }

    /** @return array{float, float} */
    private static function point(mixed $point, string $what): array
    {
        if (! is_array($point) || count($point) !== 2 || count(array_filter($point, 'is_numeric')) !== 2) {
            self::fail("{$what} needs \"at\": [x, y] in metres.");
        }

        $values = array_values($point);

        return [(float) $values[0], (float) $values[1]];
    }

    private static function wallThicknessNear(array $walls, float $min, float $max, float $coord, string $axis): int
    {
        $targetCm = $axis === 'y' ? round(-$coord * 100, 1) : round($coord * 100, 1);

        foreach ($walls as $wall) {
            $plan = $wall['plan'] ?? [];
            if ($axis === 'y') {
                if (abs(($plan['a']['y'] ?? 99999) - $targetCm) <= 2 && abs(($plan['b']['y'] ?? 99999) - $targetCm) <= 2) {
                    return (int) ($plan['thickness'] ?? self::INTERIOR);
                }
            } else {
                if (abs(($plan['a']['x'] ?? 99999) - $targetCm) <= 2 && abs(($plan['b']['x'] ?? 99999) - $targetCm) <= 2) {
                    return (int) ($plan['thickness'] ?? self::INTERIOR);
                }
            }
        }

        return self::INTERIOR;
    }

    /**
     * Resolves declarative or coordinate placements for a piece.
     *
     * @param  array<string, mixed>  $piece
     * @param  array{width: float|int, depth: float|int, height: float|int}  $size
     * @param  array<string, array{name: string, rect: array{float, float, float, float}, inner: array{x_min: float, x_max: float, y_min: float, y_max: float}}>  $roomMap
     * @param  array<string, array<string, float>>  $wallRuns
     * @param  array<string, array<string, mixed>>  $placedPieces
     * @param  array<string, list<array<string, mixed>>>  $placedByPiece
     * @return list<array{point: array{float, float}, turn: int, width: float, depth: float}>
     */
    private static function resolveFurniturePlacement(
        array $piece,
        array $size,
        array $roomMap,
        array &$wallRuns,
        array $placedPieces,
        array $placedByPiece,
    ): array {
        $pw = isset($piece['width']) ? (float) $piece['width'] * 100 : (float) $size['width'];
        $pd = isset($piece['depth']) ? (float) $piece['depth'] * 100 : (float) $size['depth'];
        $pwM = $pw / 100;
        $pdM = $pd / 100;

        // 1. Companion placement: beside another piece
        if (! empty($piece['beside'])) {
            $targetRef = (string) $piece['beside'];
            $target = $placedPieces[$targetRef] ?? (isset($placedByPiece[$targetRef]) ? end($placedByPiece[$targetRef]) : null);

            if ($target !== null) {
                $tc = $target['centre'];
                $tw = (float) $target['width'] / 100;
                $td = (float) $target['height'] / 100;
                $tTurn = (int) $target['turn'];
                $side = strtolower((string) ($piece['side'] ?? 'both'));
                $gap = (float) ($piece['gap'] ?? 0.05);
                $sides = $side === 'both' ? ['left', 'right'] : [$side];
                $res = [];

                foreach ($sides as $s) {
                    $cx = $tc[0];
                    $cy = $tc[1];
                    $turn = $tTurn;

                    if ($tTurn === 0) { // Facing South, head is North (+y in world)
                        $cy = ($tc[1] + $td / 2) - $pdM / 2;
                        $cx = $s === 'right' ? $tc[0] + $tw / 2 + $pwM / 2 + $gap : $tc[0] - $tw / 2 - $pwM / 2 - $gap;
                    } elseif ($tTurn === 180) { // Facing North, head is South (-y in world)
                        $cy = ($tc[1] - $td / 2) + $pdM / 2;
                        $cx = $s === 'right' ? $tc[0] + $tw / 2 + $pwM / 2 + $gap : $tc[0] - $tw / 2 - $pwM / 2 - $gap;
                    } elseif ($tTurn === 90) { // Facing West, head is East (+x in world)
                        $cx = ($tc[0] + $td / 2) - $pdM / 2;
                        $cy = $s === 'right' ? $tc[1] + $tw / 2 + $pwM / 2 + $gap : $tc[1] - $tw / 2 - $pwM / 2 - $gap;
                    } else { // 270 Facing East, head is West (-x in world)
                        $cx = ($tc[0] - $td / 2) + $pdM / 2;
                        $cy = $s === 'right' ? $tc[1] + $tw / 2 + $pwM / 2 + $gap : $tc[1] - $tw / 2 - $pwM / 2 - $gap;
                    }

                    $res[] = ['point' => [round($cx, 2), round($cy, 2)], 'turn' => $turn, 'width' => $pw, 'depth' => $pd];
                }

                return $res;
            }
        }

        // 2. Companion placement: in front of another piece (e.g. coffee table in front of sofa)
        if (! empty($piece['in_front_of'])) {
            $targetRef = (string) $piece['in_front_of'];
            $target = $placedPieces[$targetRef] ?? (isset($placedByPiece[$targetRef]) ? end($placedByPiece[$targetRef]) : null);

            if ($target !== null) {
                $tc = $target['centre'];
                $td = (float) $target['height'] / 100;
                $tTurn = (int) $target['turn'];
                $gap = (float) ($piece['gap'] ?? 0.45);
                $cx = $tc[0];
                $cy = $tc[1];
                $isSeat = in_array((string) ($piece['piece'] ?? ''), ['chair', 'office-chair', 'executive-chair', 'armchair', 'bar-stool'], true);
                $turn = $isSeat ? ($tTurn + 180) % 360 : $tTurn;

                if ($tTurn === 0) { // Front is South (-y)
                    $cy = $tc[1] - $td / 2 - $gap - $pdM / 2;
                } elseif ($tTurn === 180) { // Front is North (+y)
                    $cy = $tc[1] + $td / 2 + $gap + $pdM / 2;
                } elseif ($tTurn === 90) { // Front is West (-x)
                    $cx = $tc[0] - $td / 2 - $gap - $pdM / 2;
                } else { // 270 Front is East (+x)
                    $cx = $tc[0] + $td / 2 + $gap + $pdM / 2;
                }

                return [['point' => [round($cx, 2), round($cy, 2)], 'turn' => $turn, 'width' => $pw, 'depth' => $pd]];
            }
        }

        // 3. Declarative wall placement: against a wall
        if (! empty($piece['against'])) {
            $against = strtolower((string) $piece['against']);
            $roomName = (string) ($piece['room'] ?? $piece['in'] ?? '');
            $roomInfo = $roomMap[$roomName] ?? null;

            if ($roomInfo === null && isset($piece['at'])) {
                $pt = self::point($piece['at'], 'Furniture');
                foreach ($roomMap as $rm) {
                    [$x1, $y1, $x2, $y2] = $rm['rect'];
                    if ($pt[0] >= $x1 && $pt[0] <= $x2 && $pt[1] >= $y1 && $pt[1] <= $y2) {
                        $roomInfo = $rm;
                        $roomName = $rm['name'];
                        break;
                    }
                }
            }

            if ($roomInfo === null) {
                $first = reset($roomMap);
                $roomInfo = $first ?: ['name' => 'default', 'rect' => [0, 0, 10, 8], 'inner' => ['x_min' => 0.1, 'x_max' => 9.9, 'y_min' => 0.1, 'y_max' => 7.9]];
                $roomName = $roomInfo['name'] ?? 'default';
            }

            $inner = $roomInfo['inner'];
            $align = strtolower((string) ($piece['align'] ?? 'center'));
            $offset = isset($piece['offset']) ? (float) $piece['offset'] : null;
            $at = isset($piece['at']) ? self::point($piece['at'], 'Furniture') : null;

            if ($against === 'north') {
                $turn = isset($piece['facing']) ? self::turnFacing($piece['facing']) : (int) ($piece['turn'] ?? 0);
                $cy = $inner['y_max'] - $pdM / 2;
                if ($at !== null) {
                    $cx = $at[0];
                } elseif ($align === 'west' || $align === 'left') {
                    $cx = $inner['x_min'] + ($offset ?? 0.20) + $pwM / 2;
                } elseif ($align === 'east' || $align === 'right') {
                    $cx = $inner['x_max'] - ($offset ?? 0.20) - $pwM / 2;
                } elseif ($offset !== null) {
                    $cx = $inner['x_min'] + $offset + $pwM / 2;
                } elseif (isset($wallRuns[$roomName][$against])) {
                    $cx = $inner['x_min'] + $wallRuns[$roomName][$against] + $pwM / 2;
                    $wallRuns[$roomName][$against] += $pwM + 0.05;
                } else {
                    // Chains start from the wall's beginning so items don't overflow;
                    // standalone pieces are centered on the wall for a natural look.
                    if (! empty($piece['chain'])) {
                        $cx = $inner['x_min'] + 0.20 + $pwM / 2;
                        $wallRuns[$roomName][$against] = 0.20 + $pwM + 0.05;
                    } else {
                        $cx = ($inner['x_min'] + $inner['x_max']) / 2;
                        $wallRuns[$roomName][$against] = ($cx - $inner['x_min']) + $pwM / 2 + 0.05;
                    }
                }
            } elseif ($against === 'south') {
                $turn = isset($piece['facing']) ? self::turnFacing($piece['facing']) : (int) ($piece['turn'] ?? 180);
                $cy = $inner['y_min'] + $pdM / 2;
                if ($at !== null) {
                    $cx = $at[0];
                } elseif ($align === 'west' || $align === 'left') {
                    $cx = $inner['x_min'] + ($offset ?? 0.20) + $pwM / 2;
                } elseif ($align === 'east' || $align === 'right') {
                    $cx = $inner['x_max'] - ($offset ?? 0.20) - $pwM / 2;
                } elseif ($offset !== null) {
                    $cx = $inner['x_min'] + $offset + $pwM / 2;
                } elseif (isset($wallRuns[$roomName][$against])) {
                    $cx = $inner['x_min'] + $wallRuns[$roomName][$against] + $pwM / 2;
                    $wallRuns[$roomName][$against] += $pwM + 0.05;
                } else {
                    if (! empty($piece['chain'])) {
                        $cx = $inner['x_min'] + 0.20 + $pwM / 2;
                        $wallRuns[$roomName][$against] = 0.20 + $pwM + 0.05;
                    } else {
                        $cx = ($inner['x_min'] + $inner['x_max']) / 2;
                        $wallRuns[$roomName][$against] = ($cx - $inner['x_min']) + $pwM / 2 + 0.05;
                    }
                }
            } elseif ($against === 'west') {
                $turn = isset($piece['facing']) ? self::turnFacing($piece['facing']) : (int) ($piece['turn'] ?? 270);
                $cx = $inner['x_min'] + $pdM / 2;
                if ($at !== null) {
                    $cy = $at[1];
                } elseif ($align === 'south' || $align === 'left') {
                    $cy = $inner['y_min'] + ($offset ?? 0.20) + $pwM / 2;
                } elseif ($align === 'north' || $align === 'right') {
                    $cy = $inner['y_max'] - ($offset ?? 0.20) - $pwM / 2;
                } elseif ($offset !== null) {
                    $cy = $inner['y_min'] + $offset + $pwM / 2;
                } elseif (isset($wallRuns[$roomName][$against])) {
                    $cy = $inner['y_min'] + $wallRuns[$roomName][$against] + $pwM / 2;
                    $wallRuns[$roomName][$against] += $pwM + 0.05;
                } else {
                    if (! empty($piece['chain'])) {
                        $cy = $inner['y_min'] + 0.20 + $pwM / 2;
                        $wallRuns[$roomName][$against] = 0.20 + $pwM + 0.05;
                    } else {
                        $cy = ($inner['y_min'] + $inner['y_max']) / 2;
                        $wallRuns[$roomName][$against] = ($cy - $inner['y_min']) + $pwM / 2 + 0.05;
                    }
                }
            } else { // against east
                $turn = isset($piece['facing']) ? self::turnFacing($piece['facing']) : (int) ($piece['turn'] ?? 90);
                $cx = $inner['x_max'] - $pdM / 2;
                if ($at !== null) {
                    $cy = $at[1];
                } elseif ($align === 'south' || $align === 'left') {
                    $cy = $inner['y_min'] + ($offset ?? 0.20) + $pwM / 2;
                } elseif ($align === 'north' || $align === 'right') {
                    $cy = $inner['y_max'] - ($offset ?? 0.20) - $pwM / 2;
                } elseif ($offset !== null) {
                    $cy = $inner['y_min'] + $offset + $pwM / 2;
                } elseif (isset($wallRuns[$roomName][$against])) {
                    $cy = $inner['y_min'] + $wallRuns[$roomName][$against] + $pwM / 2;
                    $wallRuns[$roomName][$against] += $pwM + 0.05;
                } else {
                    if (! empty($piece['chain'])) {
                        $cy = $inner['y_min'] + 0.20 + $pwM / 2;
                        $wallRuns[$roomName][$against] = 0.20 + $pwM + 0.05;
                    } else {
                        $cy = ($inner['y_min'] + $inner['y_max']) / 2;
                        $wallRuns[$roomName][$against] = ($cy - $inner['y_min']) + $pwM / 2 + 0.05;
                    }
                }
            }

            // Avoid placing in front of doors: shift the piece to the nearest gap
            $doorZones = $roomInfo['doors'][$against] ?? [];

            if (! empty($doorZones)) {
                if ($against === 'north' || $against === 'south') {
                    $shifted = self::avoidDoors($cx, $pwM / 2, $doorZones, $inner['x_min'], $inner['x_max']);

                    if ($shifted !== $cx) {
                        $cx = $shifted;
                        $wallRuns[$roomName][$against] = ($cx - $inner['x_min']) + $pwM / 2 + 0.05;
                    }
                } else {
                    $shifted = self::avoidDoors($cy, $pwM / 2, $doorZones, $inner['y_min'], $inner['y_max']);

                    if ($shifted !== $cy) {
                        $cy = $shifted;
                        $wallRuns[$roomName][$against] = ($cy - $inner['y_min']) + $pwM / 2 + 0.05;
                    }
                }
            }

            return [['point' => [round($cx, 2), round($cy, 2)], 'turn' => $turn, 'width' => $pw, 'depth' => $pd]];
        }

        // 4. Default: coordinate placement at: [x, y]
        $point = self::point($piece['at'] ?? null, 'A piece of furniture');
        $turn = isset($piece['facing']) ? self::turnFacing($piece['facing']) : (int) ($piece['turn'] ?? 0);

        return [['point' => $point, 'turn' => $turn, 'width' => $pw, 'depth' => $pd]];
    }

    /**
     * Door exclusion zones for each wall direction of a room.
     *
     * Each zone is the door's centre along the wall and the clearance
     * (half the door's width + 30 cm swing room) a piece of furniture
     * should stay clear of.
     *
     * @return array{north: list<array{pos: float, clear: float}>, south: list<array{pos: float, clear: float}>, east: list<array{pos: float, clear: float}>, west: list<array{pos: float, clear: float}>}
     */
    private static function doorZonesOf(array $items, array $walls, string $storey, float $rx1, float $ry1, float $rx2, float $ry2): array
    {
        $zones = ['north' => [], 'south' => [], 'east' => [], 'west' => []];

        foreach ($items as $item) {
            if (($item['kind'] ?? '') !== 'door') {
                continue;
            }

            if (($item['plan']['storey'] ?? '') !== $storey) {
                continue;
            }

            $wallItem = null;

            foreach ($walls as $w) {
                if ($w['id'] === ($item['plan']['wall'] ?? '')) {
                    $wallItem = $w;

                    break;
                }
            }

            if ($wallItem === null) {
                continue;
            }

            $wPlan = $wallItem['plan'];
            $wLen = self::length($wPlan);

            if ($wLen < 1) {
                continue;
            }

            // Door's world position from its offset along the wall
            $dxDir = ($wPlan['b']['x'] - $wPlan['a']['x']) / $wLen;
            $dyDir = ($wPlan['b']['y'] - $wPlan['a']['y']) / $wLen;
            $doorWX = ($wPlan['a']['x'] + $dxDir * $item['plan']['at']) / 100;
            $doorWY = -($wPlan['a']['y'] + $dyDir * $item['plan']['at']) / 100;
            $doorWidthM = ($item['plan']['width'] ?? 80) / 100;
            $clearance = $doorWidthM / 2 + 0.30;

            $tol = 0.15;

            if (abs($doorWY - $ry1) < $tol && $doorWX >= $rx1 - 0.1 && $doorWX <= $rx2 + 0.1) {
                $zones['south'][] = ['pos' => $doorWX, 'clear' => $clearance];
            }

            if (abs($doorWY - $ry2) < $tol && $doorWX >= $rx1 - 0.1 && $doorWX <= $rx2 + 0.1) {
                $zones['north'][] = ['pos' => $doorWX, 'clear' => $clearance];
            }

            if (abs($doorWX - $rx1) < $tol && $doorWY >= $ry1 - 0.1 && $doorWY <= $ry2 + 0.1) {
                $zones['west'][] = ['pos' => $doorWY, 'clear' => $clearance];
            }

            if (abs($doorWX - $rx2) < $tol && $doorWY >= $ry1 - 0.1 && $doorWY <= $ry2 + 0.1) {
                $zones['east'][] = ['pos' => $doorWY, 'clear' => $clearance];
            }
        }

        return $zones;
    }

    /**
     * Shift a position along a wall so a piece of furniture does not stand
     * in front of a door. Returns the nearest position that fits in a gap
     * between door zones, or the original if it already clears them all.
     */
    private static function avoidDoors(float $pos, float $halfWidth, array $zones, float $min, float $max): float
    {
        // Does the current position overlap any door zone?
        $overlaps = false;

        foreach ($zones as $zone) {
            if (abs($pos - $zone['pos']) < $halfWidth + $zone['clear']) {
                $overlaps = true;

                break;
            }
        }

        if (! $overlaps) {
            return $pos;
        }

        // Build exclusion ranges from door zones (5 cm extra margin)
        $exclusions = [];
        $margin = 0.05;

        foreach ($zones as $zone) {
            $exclusions[] = [$zone['pos'] - $zone['clear'] - $margin, $zone['pos'] + $zone['clear'] + $margin];
        }

        usort($exclusions, fn ($a, $b) => $a[0] <=> $b[0]);

        // Merge overlapping exclusions
        $merged = [];

        foreach ($exclusions as $ex) {
            if (empty($merged) || $ex[0] > end($merged)[1]) {
                $merged[] = $ex;
            } else {
                $merged[count($merged) - 1][1] = max(end($merged)[1], $ex[1]);
            }
        }

        // Available gaps on the wall
        $gaps = [];
        $prev = $min;

        foreach ($merged as $ex) {
            if ($ex[0] > $prev) {
                $gaps[] = [$prev, min($ex[0], $max)];
            }
            $prev = max($prev, $ex[1]);
        }

        if ($prev < $max) {
            $gaps[] = [$prev, $max];
        }

        // Pick the gap that fits and is closest to the original position
        $best = null;
        $bestDist = PHP_FLOAT_MAX;

        foreach ($gaps as [$gStart, $gEnd]) {
            if ($gEnd - $gStart < $halfWidth * 2) {
                continue; // piece does not fit
            }

            $candidate = max($gStart + $halfWidth, min($gEnd - $halfWidth, $pos));
            $dist = abs($candidate - $pos);

            if ($dist < $bestDist) {
                $best = $candidate;
                $bestDist = $dist;
            }
        }

        return $best ?? $pos;
    }

    /**
     * Checks a floor plan for geometric mistakes: overlapping furniture (e.g. car over car),
     * furniture blocking doorways, furniture pushed into walls, and stairs emerging into walls.
     *
     * @param  list<array<string, mixed>>  $items
     * @param  array<string, mixed>  $settings
     * @return list<string>
     */
    public static function detectMistakes(array $items, array $settings): array
    {
        $warnings = [];
        $storeys = $settings['storeys'] ?? [];
        $storeyMap = [];
        foreach ($storeys as $s) {
            $storeyMap[$s['id']] = $s['name'] ?? $s['id'];
        }

        $walls = array_values(array_filter($items, fn ($i) => ($i['kind'] ?? '') === 'wall'));
        $doors = array_values(array_filter($items, fn ($i) => ($i['kind'] ?? '') === 'door'));
        $windows = array_values(array_filter($items, fn ($i) => ($i['kind'] ?? '') === 'window'));
        $furniture = array_values(array_filter($items, fn ($i) => ($i['kind'] ?? '') === 'furniture'));
        $stairs = array_values(array_filter($items, fn ($i) => ($i['kind'] ?? '') === 'stair'));

        $flatPieces = ['parking-lot', 'lawn', 'paving', 'floor-zone', 'rug', 'zone', 'wall-sign', 'access-pillar', 'cladding'];

        // 1. Check furniture overlapping furniture
        $solidFurniture = array_values(array_filter($furniture, fn ($f) => ! in_array($f['plan']['piece'] ?? '', $flatPieces, true)));

        for ($i = 0; $i < count($solidFurniture); $i++) {
            for ($j = $i + 1; $j < count($solidFurniture); $j++) {
                $f1 = $solidFurniture[$i];
                $f2 = $solidFurniture[$j];

                if (($f1['plan']['storey'] ?? '') !== ($f2['plan']['storey'] ?? '')) {
                    continue;
                }

                if (self::furnitureOverlap($f1, $f2)) {
                    $p1 = (string) ($f1['plan']['piece'] ?? 'furniture');
                    $p2 = (string) ($f2['plan']['piece'] ?? 'furniture');
                    $sName = $storeyMap[$f1['plan']['storey'] ?? ''] ?? 'floor';
                    $warnings[] = "The {$p1} and the {$p2} on '{$sName}' overlap.";
                }
            }
        }

        // 2. Check furniture standing in doorways
        foreach ($doors as $door) {
            $doorWall = null;
            foreach ($walls as $w) {
                if ($w['id'] === ($door['plan']['wall'] ?? '')) {
                    $doorWall = $w;
                    break;
                }
            }
            if ($doorWall === null) {
                continue;
            }

            $wPlan = $doorWall['plan'];
            $wLen = self::length($wPlan);
            if ($wLen < 1) {
                continue;
            }

            $dxDir = ($wPlan['b']['x'] - $wPlan['a']['x']) / $wLen;
            $dyDir = ($wPlan['b']['y'] - $wPlan['a']['y']) / $wLen;
            $nxDir = -$dyDir;
            $nyDir = $dxDir;

            $doorAt = (float) ($door['plan']['at'] ?? 0);
            $doorWidth = (float) ($door['plan']['width'] ?? 80);
            $wallThick = (float) ($wPlan['thickness'] ?? 10);
            $doorCx = $wPlan['a']['x'] + $dxDir * $doorAt;
            $doorCy = $wPlan['a']['y'] + $dyDir * $doorAt;

            $sId = (string) ($door['plan']['storey'] ?? '');
            foreach ($solidFurniture as $f) {
                if (($f['plan']['storey'] ?? '') !== $sId) {
                    continue;
                }

                if (self::furnitureInDoorway($f, $doorCx, $doorCy, $dxDir, $dyDir, $nxDir, $nyDir, $doorWidth / 2, $wallThick / 2 + 35)) {
                    $pName = (string) ($f['plan']['piece'] ?? 'furniture');
                    $sName = $storeyMap[$sId] ?? 'floor';
                    $warnings[] = "The {$pName} stands in the doorway on '{$sName}'.";
                }
            }
        }

        // 2b. Check furniture blocking windows
        foreach ($windows as $window) {
            $winWall = null;
            foreach ($walls as $w) {
                if ($w['id'] === ($window['plan']['wall'] ?? '')) {
                    $winWall = $w;
                    break;
                }
            }
            if ($winWall === null) {
                continue;
            }

            $wPlan = $winWall['plan'];
            $wLen = self::length($wPlan);
            if ($wLen < 1) {
                continue;
            }

            $dxDir = ($wPlan['b']['x'] - $wPlan['a']['x']) / $wLen;
            $dyDir = ($wPlan['b']['y'] - $wPlan['a']['y']) / $wLen;
            $nxDir = -$dyDir;
            $nyDir = $dxDir;

            $winAt = (float) ($window['plan']['at'] ?? 0);
            $winWidth = (float) ($window['plan']['width'] ?? 120);
            $winSill = (float) ($window['plan']['sill'] ?? 90);
            $wallThick = (float) ($wPlan['thickness'] ?? 10);
            $winCx = $wPlan['a']['x'] + $dxDir * $winAt;
            $winCy = $wPlan['a']['y'] + $dyDir * $winAt;

            $sId = (string) ($window['plan']['storey'] ?? '');
            foreach ($solidFurniture as $f) {
                if (($f['plan']['storey'] ?? '') !== $sId) {
                    continue;
                }

                $fHeight = (float) ($f['plan']['height'] ?? Furniture::size($f['plan']['piece'] ?? '')['height'] ?? 80);
                if ($fHeight <= $winSill) {
                    continue;
                }

                if (self::furnitureInDoorway($f, $winCx, $winCy, $dxDir, $dyDir, $nxDir, $nyDir, $winWidth / 2, $wallThick / 2 + 25)) {
                    $pName = (string) ($f['plan']['piece'] ?? 'furniture');
                    $sName = $storeyMap[$sId] ?? 'floor';
                    $warnings[] = "The {$pName} blocks a window on '{$sName}'.";
                }
            }
        }

        // 3. Check stairs emerging into walls on the floor above
        foreach ($stairs as $stair) {
            $sId = (string) ($stair['plan']['storey'] ?? '');
            $toId = $stair['plan']['to'] ?? null;
            if ($toId === null) {
                continue;
            }

            $aboveWalls = array_filter($walls, fn ($w) => ($w['plan']['storey'] ?? '') === $toId);
            $aboveDoors = array_filter($doors, fn ($d) => ($d['plan']['storey'] ?? '') === $toId);

            $width = (float) $stair['width'];
            $height = (float) $stair['height'];
            $rot = (float) ($stair['rotation'] ?? 0);

            $topPoints = [];
            foreach ([-10, 0, 10, 20, 30, 40] as $past) {
                foreach ([0.25, 0.5, 0.75] as $fraction) {
                    $topPoints[] = self::pointFromBox((float) $stair['x'], (float) $stair['y'], $width + $past, $height * $fraction, $rot);
                }
            }

            foreach ($aboveWalls as $aw) {
                foreach ($topPoints as $pt) {
                    if (self::pointInSolidWall($pt, $aw['plan'], (string) $aw['id'], $aboveDoors)) {
                        $sName = $storeyMap[$sId] ?? 'floor';
                        $warnings[] = "The stair on '{$sName}' emerges into a wall on the floor above.";
                        break 2;
                    }
                }
            }
        }

        // 3b. Check stairs running into walls on their own floor
        foreach ($stairs as $stair) {
            $sId = (string) ($stair['plan']['storey'] ?? '');
            $ownWalls = array_filter($walls, fn ($w) => ($w['plan']['storey'] ?? '') === $sId);
            $ownDoors = array_filter($doors, fn ($d) => ($d['plan']['storey'] ?? '') === $sId);

            $width = (float) $stair['width'];
            $height = (float) $stair['height'];
            $rot = (float) ($stair['rotation'] ?? 0);

            $stairPoints = [];
            foreach ([0.2, 0.5, 0.8] as $u) {
                foreach ([0.2, 0.5, 0.8] as $v) {
                    $stairPoints[] = self::pointFromBox((float) $stair['x'], (float) $stair['y'], $width * $u, $height * $v, $rot);
                }
            }

            foreach ($ownWalls as $ow) {
                foreach ($stairPoints as $pt) {
                    if (self::pointInSolidWall($pt, $ow['plan'], (string) $ow['id'], $ownDoors)) {
                        $sName = $storeyMap[$sId] ?? 'floor';
                        $warnings[] = "The stair on '{$sName}' runs into a wall.";
                        break 2;
                    }
                }
            }
        }

        // 3c. Check stairs sitting on top of each other across storeys
        foreach ($stairs as $stair1) {
            $toId = $stair1['plan']['to'] ?? null;
            if ($toId === null) {
                continue;
            }
            $s1Id = (string) ($stair1['plan']['storey'] ?? '');
            $s1Name = $storeyMap[$s1Id] ?? 'floor';
            $s2Name = $storeyMap[$toId] ?? 'floor above';

            $aboveStairs = array_filter($stairs, fn ($s) => ($s['plan']['storey'] ?? '') === $toId);
            foreach ($aboveStairs as $stair2) {
                if (self::furnitureOverlap($stair1, $stair2)) {
                    $warnings[] = "The stair on '{$s2Name}' sits directly on top of the stair on '{$s1Name}': offset them into a switchback core so users can walk between floors.";
                }
            }
        }

        // 4. Check furniture pushed into walls
        $wallHung = ['wall-sign', 'mirror', 'whiteboard', 'wall-screen', 'cctv-camera', 'light-line', 'wall-cabinet', 'artwork', 'hand-dryer', 'wall-light', 'urinal'];
        $nonWallFurniture = array_values(array_filter($solidFurniture, fn ($f) => ! in_array($f['plan']['piece'] ?? '', $wallHung, true)));

        foreach ($nonWallFurniture as $f) {
            $sId = (string) ($f['plan']['storey'] ?? '');
            $fWalls = array_filter($walls, fn ($w) => ($w['plan']['storey'] ?? '') === $sId);

            $fw = (float) $f['width'];
            $fh = (float) $f['height'];
            $fx = (float) $f['x'];
            $fy = (float) $f['y'];
            $fRot = (float) ($f['rotation'] ?? 0);

            $testPoints = [];
            foreach ([0.25, 0.5, 0.75] as $u) {
                foreach ([0.25, 0.5, 0.75] as $v) {
                    $testPoints[] = self::pointFromBox($fx, $fy, $fw * $u, $fh * $v, $fRot);
                }
            }

            foreach ($fWalls as $w) {
                $wPlan = $w['plan'];
                $wThick = (float) ($wPlan['thickness'] ?? 10);
                $wLen = self::length($wPlan);

                foreach ($testPoints as $pt) {
                    $proj = self::project($wPlan, $pt);
                    if ($proj['at'] >= 3.0 && $proj['at'] <= $wLen - 3.0 && abs($proj['off']) <= $wThick / 2 - 3.0) {
                        $pName = (string) ($f['plan']['piece'] ?? 'furniture');
                        $sName = $storeyMap[$sId] ?? 'floor';
                        $warnings[] = "The {$pName} on '{$sName}' is pushed into a wall.";
                        break 2;
                    }
                }
            }
        }

        return array_values(array_unique($warnings));
    }

    /**
     * Point in a turned box on the board.
     *
     * @return array{x: float, y: float}
     */
    private static function pointFromBox(float $bx, float $by, float $lx, float $ly, float $rot): array
    {
        $r = deg2rad($rot);
        $dx = $lx * cos($r) - $ly * sin($r);
        $dy = $lx * sin($r) + $ly * cos($r);

        return ['x' => $bx + $dx, 'y' => $by + $dy];
    }

    /**
     * The four corners of a piece of furniture.
     *
     * @param  array<string, mixed>  $item
     * @return list<array{x: float, y: float}>
     */
    private static function cornersOfItem(array $item): array
    {
        $x = (float) $item['x'];
        $y = (float) $item['y'];
        $w = (float) $item['width'];
        $h = (float) $item['height'];
        $rot = (float) ($item['rotation'] ?? 0);

        return [
            self::pointFromBox($x, $y, 0, 0, $rot),
            self::pointFromBox($x, $y, $w, 0, $rot),
            self::pointFromBox($x, $y, $w, $h, $rot),
            self::pointFromBox($x, $y, 0, $h, $rot),
        ];
    }

    /**
     * Whether two pieces of furniture overlap in 2D using Separating Axis Theorem (SAT).
     *
     * @param  array<string, mixed>  $f1
     * @param  array<string, mixed>  $f2
     */
    private static function furnitureOverlap(array $f1, array $f2): bool
    {
        $corners1 = self::cornersOfItem($f1);
        $corners2 = self::cornersOfItem($f2);

        // Axes to test: perpendicular normals of each box's edges
        $axes = [];
        foreach ([$corners1, $corners2] as $corners) {
            for ($k = 0; $k < 2; $k++) {
                $edge = ['x' => $corners[$k + 1]['x'] - $corners[$k]['x'], 'y' => $corners[$k + 1]['y'] - $corners[$k]['y']];
                $len = hypot($edge['x'], $edge['y']);
                if ($len > 0.001) {
                    $axes[] = ['x' => -$edge['y'] / $len, 'y' => $edge['x'] / $len];
                }
            }
        }

        $slack = 5.0; // 5 cm margin

        foreach ($axes as $axis) {
            $proj1 = array_map(fn ($c) => $c['x'] * $axis['x'] + $c['y'] * $axis['y'], $corners1);
            $proj2 = array_map(fn ($c) => $c['x'] * $axis['x'] + $c['y'] * $axis['y'], $corners2);

            $min1 = min($proj1);
            $max1 = max($proj1);
            $min2 = min($proj2);
            $max2 = max($proj2);

            if ($max1 - $slack < $min2 || $max2 - $slack < $min1) {
                return false; // Separating axis found: no overlap
            }
        }

        return true;
    }

    /**
     * Whether a piece of furniture stands in a doorway corridor.
     *
     * @param  array<string, mixed>  $f
     */
    private static function furnitureInDoorway(array $f, float $cx, float $cy, float $dx, float $dy, float $nx, float $ny, float $halfWidth, float $halfReach): bool
    {
        $corners = self::cornersOfItem($f);
        $slack = 4.0;

        // Project corners relative to door center
        $along = array_map(fn ($c) => ($c['x'] - $cx) * $dx + ($c['y'] - $cy) * $dy, $corners);
        $across = array_map(fn ($c) => ($c['x'] - $cx) * $nx + ($c['y'] - $cy) * $ny, $corners);

        $minAlong = min($along);
        $maxAlong = max($along);
        $minAcross = min($across);
        $maxAcross = max($across);

        // Does the piece overlap the doorway corridor?
        $alongOverlap = ! ($maxAlong - $slack < -$halfWidth || $minAlong + $slack > $halfWidth);
        $acrossOverlap = ! ($maxAcross - $slack < -$halfReach || $minAcross + $slack > $halfReach);

        return $alongOverlap && $acrossOverlap;
    }

    /**
     * Whether a point is inside a solid wall (outside of any door opening).
     *
     * @param  array{x: float, y: float}  $pt
     * @param  array<string, mixed>  $wPlan
     * @param  list<array<string, mixed>>  $doors
     */
    private static function pointInSolidWall(array $pt, array $wPlan, string $wId, array $doors): bool
    {
        $placed = self::project($wPlan, $pt);
        $thickness = (float) ($wPlan['thickness'] ?? 10);
        $length = self::length($wPlan);

        if ($placed['at'] <= 0 || $placed['at'] >= $length || abs($placed['off']) >= $thickness / 2) {
            return false;
        }

        // Check if point is inside a doorway opening in this wall
        foreach ($doors as $door) {
            if (($door['plan']['wall'] ?? '') === $wId) {
                $dAt = (float) ($door['plan']['at'] ?? 0);
                $dWidth = (float) ($door['plan']['width'] ?? 80);
                if (abs($placed['at'] - $dAt) < $dWidth / 2) {
                    return false; // Point is inside the doorway opening
                }
            }
        }

        return true;
    }

    private static function fail(string $message): never
    {
        throw ValidationException::withMessages(['house' => $message]);
    }
}
