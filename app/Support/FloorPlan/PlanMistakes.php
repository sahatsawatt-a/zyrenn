<?php

namespace App\Support\FloorPlan;

/**
 * What is drawn wrong in a floor plan's pieces (#140), said in words for an
 * agent that made or changed it over MCP: furniture on furniture, in a
 * doorway, in front of a window or pushed into a wall; a stair into a wall,
 * on its own storey or where it comes out above, or right on top of the
 * stair below. features/floorplans/mistakes.ts finds them on the page.
 */
final class PlanMistakes
{
    /**
     * Checks a floor plan for geometric mistakes: overlapping furniture (e.g. car over car),
     * furniture blocking doorways, furniture pushed into walls, and stairs emerging into walls.
     *
     * @param  list<array<string, mixed>>  $items
     * @param  array<string, mixed>  $settings
     * @return list<string>
     */
    public static function find(array $items, array $settings): array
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
            $wLen = Metres::length($wPlan);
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
            $wLen = Metres::length($wPlan);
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
            $aboveDoors = array_values(array_filter($doors, fn ($d) => ($d['plan']['storey'] ?? '') === $toId));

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
            $ownDoors = array_values(array_filter($doors, fn ($d) => ($d['plan']['storey'] ?? '') === $sId));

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
                $wLen = Metres::length($wPlan);

                foreach ($testPoints as $pt) {
                    $proj = Metres::project($wPlan, $pt);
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
     * @return non-empty-list<array{x: float, y: float}>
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
     * @param  array{a: array{x: float, y: float}, b: array{x: float, y: float}, thickness?: float|int}  $wPlan
     * @param  list<array<string, mixed>>  $doors
     */
    private static function pointInSolidWall(array $pt, array $wPlan, string $wId, array $doors): bool
    {
        $placed = Metres::project($wPlan, $pt);
        $thickness = (float) ($wPlan['thickness'] ?? 10);
        $length = Metres::length($wPlan);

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
}
