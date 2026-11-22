<?php

namespace App\Support\FloorPlan;

use Closure;

/**
 * A storey's furniture as a house's description gives it (#140), laid: a
 * piece by its middle ("at"), against a room's wall ("against", along it by
 * "align" or "offset", or one after another as they come, and kept out of
 * the doorways in that wall), beside or in front of a piece laid before it
 * ("beside", "in_front_of"), a chain of pieces along a wall after the first;
 * a run along a path, a piece a leg; an area sized to its box. Metres in,
 * board pieces out, as FromRooms has them.
 *
 * @phpstan-type Zone array{pos: float, clear: float}
 * @phpstan-type Zones array{north: list<Zone>, south: list<Zone>, east: list<Zone>, west: list<Zone>}
 * @phpstan-type RoomInfo array{name: string, rect: array{float, float, float, float}, inner: array{x_min: float, x_max: float, y_min: float, y_max: float}, doors: Zones}
 * @phpstan-type Laid array{id: string, piece: string, centre: array{float, float}, width: float, height: float, turn: int}
 * @phpstan-type Placement array{point: array{float, float}, turn: int, width: float, depth: float}
 */
final class FurnitureLaying
{
    /** The pieces one sits on, turned to face what they are put in front of. */
    private const SEATS = ['chair', 'office-chair', 'executive-chair', 'armchair', 'bar-stool'];

    /**
     * A storey's furniture: given in each room and on the storey.
     *
     * @param  array<string, mixed>  $storey  as described
     * @param  list<array<string, mixed>>  $rooms  the storey's rooms, as described
     * @param  list<array<string, mixed>>  $walls  the storey's walls, those there and those just made
     * @param  list<array<string, mixed>>  $items  the pieces made so far: the doors to keep clear
     * @param  Closure(string): string  $id  a new piece's id
     * @return list<array<string, mixed>>
     */
    public static function lay(array $storey, array $rooms, string $storeyId, array $walls, array $items, Closure $id): array
    {
        $roomMap = self::roomsOf($rooms, $storeyId, $walls, $items);

        // Collect all furniture from rooms and storey
        $rawFurniture = [];
        foreach ($rooms as $room) {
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

        $made = [];
        $wallRuns = [];
        $placedPieces = [];
        $placedByPiece = [];

        foreach ($expandedFurniture as $piece) {
            // Laid as a fence (Runs::fences)
            if (Runs::isFence($piece)) {
                continue;
            }

            $size = Furniture::size((string) ($piece['piece'] ?? ''));

            if ($size === null) {
                Metres::fail('"'.($piece['piece'] ?? '').'" is not a piece of furniture: use '.implode(', ', Furniture::ids()).'.');
            }

            $plan = array_filter([
                'storey' => $storeyId,
                'piece' => $piece['piece'],
                'height' => isset($piece['height']) ? (float) $piece['height'] * 100 : $size['height'],
                'lift' => $size['lift'] ?? null,
            ], fn ($value) => $value !== null);
            $draw = Furniture::drawOf((string) $piece['piece']);

            // A run laid along a line: a piece a leg, as long as its leg
            if (isset($piece['path'])) {
                if ($draw !== 'run') {
                    Metres::fail("\"{$piece['piece']}\" is not laid along a line: \"path\" is for ".implode(', ', Furniture::drawn('run')).'.');
                }

                $depth = isset($piece['depth']) ? (float) $piece['depth'] * 100 : $size['depth'];

                foreach (Runs::legs($piece['path'], (string) $piece['piece']) as [$from, $to]) {
                    $made[] = ['id' => $id('f'), 'kind' => 'furniture', ...Runs::along($from, $to, $depth), 'plan' => $plan];
                }

                continue;
            }

            // An area sized to its box
            if (isset($piece['rect'])) {
                if ($draw !== 'area') {
                    Metres::fail("\"{$piece['piece']}\" is not sized to a box: \"rect\" is for ".implode(', ', Furniture::drawn('area')).'.');
                }

                [$x1, $y1, $x2, $y2] = Metres::rect($piece['rect'], "\"{$piece['piece']}\"");

                if ($x2 - $x1 < 0.1 || $y2 - $y1 < 0.1 || $x2 - $x1 > 50 || $y2 - $y1 > 50) {
                    Metres::fail("\"{$piece['piece']}\"'s rect is 0.1 to 50 m a side: lay a bigger one as several.");
                }

                $corner = Metres::at($x1, $y2);
                $made[] = ['id' => $id('f'), 'kind' => 'furniture', 'x' => $corner['x'], 'y' => $corner['y'], 'width' => round(($x2 - $x1) * 100, 2), 'height' => round(($y2 - $y1) * 100, 2), 'rotation' => 0, 'plan' => $plan];

                continue;
            }

            foreach (self::placements($piece, $size, $roomMap, $wallRuns, $placedPieces, $placedByPiece) as $pl) {
                $width = $pl['width'];
                $depth = $pl['depth'];
                $turn = $pl['turn'];
                $radians = deg2rad($turn);
                $centre = Metres::at($pl['point'][0], $pl['point'][1]);
                $dx = $width / 2 * cos($radians) - $depth / 2 * sin($radians);
                $dy = $width / 2 * sin($radians) + $depth / 2 * cos($radians);
                $pieceId = $id('f');
                $made[] = [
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

        return $made;
    }

    /**
     * Each room by its name: its box, its inside (the walls' faces), and the
     * doorways along each of its walls.
     *
     * @param  list<array<string, mixed>>  $rooms
     * @param  list<array<string, mixed>>  $walls
     * @param  list<array<string, mixed>>  $items
     * @return array<string, RoomInfo>
     */
    private static function roomsOf(array $rooms, string $storeyId, array $walls, array $items): array
    {
        $roomMap = [];
        foreach ($rooms as $room) {
            [$rx1, $ry1, $rx2, $ry2] = Metres::rect($room['rect'], 'A room');
            $name = (string) ($room['name'] ?? 'Room');
            $tNorth = self::wallThicknessNear($walls, $ry2, 'y') / 200;
            $tSouth = self::wallThicknessNear($walls, $ry1, 'y') / 200;
            $tWest = self::wallThicknessNear($walls, $rx1, 'x') / 200;
            $tEast = self::wallThicknessNear($walls, $rx2, 'x') / 200;

            $roomMap[$name] = [
                'name' => $name,
                'rect' => [$rx1, $ry1, $rx2, $ry2],
                'inner' => [
                    'x_min' => $rx1 + $tWest,
                    'x_max' => $rx2 - $tEast,
                    'y_min' => $ry1 + $tSouth,
                    'y_max' => $ry2 - $tNorth,
                ],
                'doors' => self::doorZonesOf($items, $walls, $storeyId, $rx1, $ry1, $rx2, $ry2),
            ];
        }

        return $roomMap;
    }

    /**
     * How thick the wall along a room's edge is, cm: the first wall lying on
     * the line x (or y) = `$coord` metres; an inside wall's when none does.
     *
     * @param  list<array<string, mixed>>  $walls
     */
    private static function wallThicknessNear(array $walls, float $coord, string $axis): int
    {
        $targetCm = $axis === 'y' ? round(-$coord * 100, 1) : round($coord * 100, 1);

        foreach ($walls as $wall) {
            $plan = $wall['plan'] ?? [];
            if ($axis === 'y') {
                if (abs(($plan['a']['y'] ?? 99999) - $targetCm) <= 2 && abs(($plan['b']['y'] ?? 99999) - $targetCm) <= 2) {
                    return (int) ($plan['thickness'] ?? FromRooms::INTERIOR);
                }
            } else {
                if (abs(($plan['a']['x'] ?? 99999) - $targetCm) <= 2 && abs(($plan['b']['x'] ?? 99999) - $targetCm) <= 2) {
                    return (int) ($plan['thickness'] ?? FromRooms::INTERIOR);
                }
            }
        }

        return FromRooms::INTERIOR;
    }

    /**
     * Where a piece goes, turned which way and at what size: beside or in
     * front of a piece laid before it, against a wall, or at its point.
     *
     * @param  array<string, mixed>  $piece
     * @param  array{width: float|int, depth: float|int, height: float|int}  $size
     * @param  array<string, RoomInfo>  $roomMap
     * @param  array<string, array<string, float>>  $wallRuns  how far along each room's wall the pieces put one after another reach, metres
     * @param  array<string, Laid>  $placedPieces  by id: their own and the one given
     * @param  array<string, list<Laid>>  $placedByPiece
     * @return list<Placement>
     */
    private static function placements(array $piece, array $size, array $roomMap, array &$wallRuns, array $placedPieces, array $placedByPiece): array
    {
        $pw = isset($piece['width']) ? (float) $piece['width'] * 100 : (float) $size['width'];
        $pd = isset($piece['depth']) ? (float) $piece['depth'] * 100 : (float) $size['depth'];
        $laid = fn (string $ref) => $placedPieces[$ref] ?? self::last($placedByPiece[$ref] ?? []);

        // 1. Companion placement: beside another piece
        if (! empty($piece['beside']) && ($target = $laid((string) $piece['beside'])) !== null) {
            return self::beside($piece, $target, $pw, $pd);
        }

        // 2. Companion placement: in front of another piece (e.g. coffee table in front of sofa)
        if (! empty($piece['in_front_of']) && ($target = $laid((string) $piece['in_front_of'])) !== null) {
            return [self::inFrontOf($piece, $target, $pw, $pd)];
        }

        // 3. Declarative wall placement: against a wall
        if (! empty($piece['against'])) {
            return [self::against($piece, $roomMap, $wallRuns, $pw, $pd)];
        }

        // 4. Default: coordinate placement at: [x, y]
        $point = Metres::point($piece['at'] ?? null, 'A piece of furniture');
        $turn = isset($piece['facing']) ? Furniture::turnFacing($piece['facing']) : (int) ($piece['turn'] ?? 0);

        return [['point' => $point, 'turn' => $turn, 'width' => $pw, 'depth' => $pd]];
    }

    /**
     * The last piece of a kind laid, or null for none.
     *
     * @param  list<Laid>  $laid
     * @return Laid|null
     */
    private static function last(array $laid): ?array
    {
        return $laid === [] ? null : $laid[array_key_last($laid)];
    }

    /**
     * Beside a piece, on its left, its right or both: lined up with its back
     * (a nightstand's with a bed's head), turned as it is.
     *
     * @param  array<string, mixed>  $piece
     * @param  Laid  $target
     * @return list<Placement>
     */
    private static function beside(array $piece, array $target, float $pw, float $pd): array
    {
        $pwM = $pw / 100;
        $pdM = $pd / 100;
        $tc = $target['centre'];
        $tw = $target['width'] / 100;
        $td = $target['height'] / 100;
        $tTurn = $target['turn'];
        $side = strtolower((string) ($piece['side'] ?? 'both'));
        $gap = (float) ($piece['gap'] ?? 0.05);
        $sides = $side === 'both' ? ['left', 'right'] : [$side];
        $res = [];

        foreach ($sides as $s) {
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

            $res[] = ['point' => [round($cx, 2), round($cy, 2)], 'turn' => $tTurn, 'width' => $pw, 'depth' => $pd];
        }

        return $res;
    }

    /**
     * In front of a piece, a gap from it: turned as it is, or to face it for
     * a seat.
     *
     * @param  array<string, mixed>  $piece
     * @param  Laid  $target
     * @return Placement
     */
    private static function inFrontOf(array $piece, array $target, float $pw, float $pd): array
    {
        $pdM = $pd / 100;
        $tc = $target['centre'];
        $td = $target['height'] / 100;
        $tTurn = $target['turn'];
        $gap = (float) ($piece['gap'] ?? 0.45);
        $cx = $tc[0];
        $cy = $tc[1];
        $turn = in_array((string) ($piece['piece'] ?? ''), self::SEATS, true) ? ($tTurn + 180) % 360 : $tTurn;

        if ($tTurn === 0) { // Front is South (-y)
            $cy = $tc[1] - $td / 2 - $gap - $pdM / 2;
        } elseif ($tTurn === 180) { // Front is North (+y)
            $cy = $tc[1] + $td / 2 + $gap + $pdM / 2;
        } elseif ($tTurn === 90) { // Front is West (-x)
            $cx = $tc[0] - $td / 2 - $gap - $pdM / 2;
        } else { // 270 Front is East (+x)
            $cx = $tc[0] + $td / 2 + $gap + $pdM / 2;
        }

        return ['point' => [round($cx, 2), round($cy, 2)], 'turn' => $turn, 'width' => $pw, 'depth' => $pd];
    }

    /**
     * Against a room's wall, its back to it: along it at the point given, at
     * one end ("align", "offset" from it), or after the pieces put against
     * it before (a chain from its start, a piece alone in its middle) -- and
     * moved along out of the way of a doorway in that wall.
     *
     * @param  array<string, mixed>  $piece
     * @param  array<string, RoomInfo>  $roomMap
     * @param  array<string, array<string, float>>  $wallRuns
     * @return Placement
     */
    private static function against(array $piece, array $roomMap, array &$wallRuns, float $pw, float $pd): array
    {
        $pwM = $pw / 100;
        $pdM = $pd / 100;
        $against = strtolower((string) $piece['against']);
        $roomName = (string) ($piece['room'] ?? $piece['in'] ?? '');
        $roomInfo = $roomMap[$roomName] ?? null;

        if ($roomInfo === null && isset($piece['at'])) {
            $pt = Metres::point($piece['at'], 'Furniture');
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
            $roomInfo = reset($roomMap) ?: ['name' => 'default', 'rect' => [0.0, 0.0, 10.0, 8.0], 'inner' => ['x_min' => 0.1, 'x_max' => 9.9, 'y_min' => 0.1, 'y_max' => 7.9], 'doors' => ['north' => [], 'south' => [], 'east' => [], 'west' => []]];
            $roomName = $roomInfo['name'];
        }

        $inner = $roomInfo['inner'];
        $align = strtolower((string) ($piece['align'] ?? 'center'));
        $offset = isset($piece['offset']) ? (float) $piece['offset'] : null;
        $at = isset($piece['at']) ? Metres::point($piece['at'], 'Furniture') : null;

        // Each wall: the piece's turn unless said, which way along it runs
        // (and the ends' names), and where its back is; any other word is east
        [$turned, $axis, $low, $high, $off] = match ($against) {
            'north' => [0, 'x', 'west', 'east', $inner['y_max'] - $pdM / 2],
            'south' => [180, 'x', 'west', 'east', $inner['y_min'] + $pdM / 2],
            'west' => [270, 'y', 'south', 'north', $inner['x_min'] + $pdM / 2],
            default => [90, 'y', 'south', 'north', $inner['x_max'] - $pdM / 2],
        };
        $turn = isset($piece['facing']) ? Furniture::turnFacing($piece['facing']) : (int) ($piece['turn'] ?? $turned);
        [$min, $max] = $axis === 'x' ? [$inner['x_min'], $inner['x_max']] : [$inner['y_min'], $inner['y_max']];

        if ($at !== null) {
            $pos = $axis === 'x' ? $at[0] : $at[1];
        } elseif ($align === $low || $align === 'left') {
            $pos = $min + ($offset ?? 0.20) + $pwM / 2;
        } elseif ($align === $high || $align === 'right') {
            $pos = $max - ($offset ?? 0.20) - $pwM / 2;
        } elseif ($offset !== null) {
            $pos = $min + $offset + $pwM / 2;
        } elseif (isset($wallRuns[$roomName][$against])) {
            $pos = $min + $wallRuns[$roomName][$against] + $pwM / 2;
            $wallRuns[$roomName][$against] += $pwM + 0.05;
        } elseif (! empty($piece['chain'])) {
            // Chains start from the wall's beginning so items don't overflow;
            // standalone pieces are centered on the wall for a natural look.
            $pos = $min + 0.20 + $pwM / 2;
            $wallRuns[$roomName][$against] = 0.20 + $pwM + 0.05;
        } else {
            $pos = ($min + $max) / 2;
            $wallRuns[$roomName][$against] = ($pos - $min) + $pwM / 2 + 0.05;
        }

        // Avoid placing in front of doors: shift the piece to the nearest gap
        $doorZones = $roomInfo['doors'][$against] ?? [];

        if (! empty($doorZones)) {
            $shifted = self::avoidDoors($pos, $pwM / 2, $doorZones, $min, $max);

            if ($shifted !== $pos) {
                $pos = $shifted;
                $wallRuns[$roomName][$against] = ($pos - $min) + $pwM / 2 + 0.05;
            }
        }

        [$cx, $cy] = $axis === 'x' ? [$pos, $off] : [$off, $pos];

        return ['point' => [round($cx, 2), round($cy, 2)], 'turn' => $turn, 'width' => $pw, 'depth' => $pd];
    }

    /**
     * Door exclusion zones for each wall direction of a room.
     *
     * Each zone is the door's centre along the wall and the clearance
     * (half the door's width + 30 cm swing room) a piece of furniture
     * should stay clear of.
     *
     * @param  list<array<string, mixed>>  $items
     * @param  list<array<string, mixed>>  $walls
     * @return Zones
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
            $wLen = Metres::length($wPlan);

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
     *
     * @param  list<Zone>  $zones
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
}
