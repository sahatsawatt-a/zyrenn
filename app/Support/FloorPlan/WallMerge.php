<?php

namespace App\Support\FloorPlan;

/**
 * Walls lying on each other made one (#187), as features/floorplans/merge.ts
 * does on the page: of two walls running the same way closer than their half
 * thicknesses, the stronger is kept (an outside wall, then the thicker, then
 * the longer) and the other cut back to what the kept one doesn't cover --
 * taken away, shortened, or split in two. Its doors and windows go into the
 * kept wall; the walls that met it there are carried onto the kept one's
 * line. Used for MCP's merge_walls and for putting a room type down
 * (RoomTypes). Board units are centimetres.
 */
final class WallMerge
{
    public const SLACK = 2;

    /** Alongside for less than this, two walls only touch. */
    private const TOUCH = 5;

    /**
     * @param  array<string, array<string, mixed>>  $walls  by id: each a wall's plan part (a, b, thickness, exterior?)
     * @param  array<string, array<string, mixed>>  $openings  by id: each a door's or window's plan part
     * @param  callable(): string  $newId
     * @param  array<string, bool>|null  $among  only pairs with one of these in them; null: all
     * @param  array<string, bool>  $prefer  kept over any other, whatever their strength
     * @param  array<string, bool>|null  $movable  the only walls whose ends may be carried; null: any
     * @return array{changed: array<string, array<string, mixed>>, added: array<string, array<string, mixed>>, removed: list<string>, openings: array<string, array<string, mixed>>, merges: int}
     */
    public static function merge(array $walls, array $openings, callable $newId, ?array $among = null, array $prefer = [], ?array $movable = null): array
    {
        $live = $walls;
        $gaps = $openings;
        $born = [];
        $touched = [];
        $movedGaps = [];
        $removed = [];
        $merges = 0;

        // By reference: each cut changes what the next ranks (a split wall's pieces)
        $rank = function (string $id) use (&$live, $prefer): float {
            return (isset($prefer[$id]) ? 1e15 : 0) + self::strength($live[$id]);
        };
        $weaker = fn (string $i, string $j) => $rank($i) < $rank($j) || ($rank($i) === $rank($j) && strcmp($i, $j) > 0) ? $i : $j;

        $keepGaps = function (string $id, array $before, array $after) use (&$gaps, &$movedGaps) {
            foreach ($gaps as $gid => $gap) {
                if (($gap['wall'] ?? null) !== $id) {
                    continue;
                }

                $at = self::project($after, self::pointAlong($before, $gap['at']))['at'];

                if (abs($at - $gap['at']) > 0.01) {
                    $gaps[$gid] = [...$gap, 'at' => self::clampAt($after, $gap['width'], $at)];
                    $movedGaps[$gid] = true;
                }
            }
        };

        for ($guard = 0; $guard < 10000; $guard++) {
            $found = null;
            $ids = array_map('strval', array_keys($live));
            $count = count($ids);

            for ($i = 0; $i < $count && ! $found; $i++) {
                for ($j = $i + 1; $j < $count; $j++) {
                    [$p, $q] = [$ids[$i], $ids[$j]];

                    if ($among !== null && ! isset($among[$p]) && ! isset($among[$q])) {
                        continue;
                    }

                    $s = $weaker($p, $q);
                    $e = $s === $p ? $q : $p;
                    $span = self::alongside($live[$s], $live[$e]);

                    if ($span && $span['to'] - $span['from'] > self::TOUCH) {
                        $found = [$s, $e, $span];
                        break;
                    }
                }
            }

            if (! $found) {
                break;
            }

            [$sid, $eid, $span] = $found;
            $s = $live[$sid];
            $e = $live[$eid];
            $l = self::length($s);
            $drop = max($s['thickness'], $e['thickness']);
            $keepHead = $span['from'] > $drop;
            $keepTail = $l - $span['to'] > $drop;
            $from = $keepHead ? $span['from'] : 0.0;
            $to = $keepTail ? $span['to'] : $l;
            $head = $keepHead ? [...$s, 'b' => self::rounded(self::pointAlong($s, $from))] : null;
            $tail = $keepTail ? [...$s, 'a' => self::rounded(self::pointAlong($s, $to))] : null;
            $tailId = $keepTail && $keepHead ? $newId() : $sid;
            $ed = self::along($e);
            $reversed = self::dot(self::along($s), $ed) < 0;

            foreach ($gaps as $gid => $gap) {
                if (($gap['wall'] ?? null) !== $sid) {
                    continue;
                }

                if ($head && $gap['at'] < $from) {
                    continue;
                }

                if ($tail && $gap['at'] > $to) {
                    $gaps[$gid] = [...$gap, 'wall' => $tailId, 'at' => self::clampAt($tail, $gap['width'], $gap['at'] - $to)];
                    $movedGaps[$gid] = true;

                    continue;
                }

                $at = self::project($e, self::pointAlong($s, $gap['at']))['at'];
                $gaps[$gid] = [
                    ...$gap,
                    'wall' => $eid,
                    'at' => self::clampAt($e, $gap['width'], $at),
                    ...($reversed ? ['hinge' => ($gap['hinge'] ?? 'a') === 'a' ? 'b' : 'a', 'side' => ($gap['side'] ?? 'left') === 'left' ? 'right' : 'left'] : []),
                ];
                $movedGaps[$gid] = true;
            }

            // The walls that met it where it goes, carried onto the kept one's line
            $reach = $s['thickness'] / 2 + self::SLACK;

            foreach ($live as $wid => $wall) {
                $wid = (string) $wid;

                if ($wid === $sid || $wid === $eid || ($movable !== null && ! isset($movable[$wid]))) {
                    continue;
                }

                $next = $wall;

                foreach (['a', 'b'] as $end) {
                    $at = self::project($s, $wall[$end]);

                    if (abs($at['off']) > $reach || $at['at'] < $from - $reach || $at['at'] > $to + $reach
                        || ($head && $at['at'] < $from - self::SLACK) || ($tail && $at['at'] > $to + self::SLACK)) {
                        continue;
                    }

                    $onto = self::crossing($wall[$end], self::along($wall), $e['a'], $ed);
                    $far = $onto ? hypot($onto['x'] - $wall[$end]['x'], $onto['y'] - $wall[$end]['y']) : INF;

                    if ($far < 0.01 || $far > $s['thickness'] + $e['thickness'] + self::SLACK) {
                        continue;
                    }

                    $next = [...$next, $end => self::rounded($onto)];
                }

                if ($next !== $wall) {
                    $keepGaps($wid, $wall, $next);
                    $live[$wid] = $next;
                    $touched[$wid] = true;
                }
            }

            if ($head && $tail) {
                $live[$sid] = $head;
                $live[$tailId] = $tail;
                $born[$tailId] = true;
                $touched[$sid] = true;

                if ($among !== null && isset($among[$sid])) {
                    $among[$tailId] = true;
                }

                if ($movable !== null && isset($movable[$sid])) {
                    $movable[$tailId] = true;
                }
            } elseif ($head || $tail) {
                $live[$sid] = $head ?? $tail;
                $touched[$sid] = true;
            } else {
                unset($live[$sid]);
                $removed[] = $sid;
            }

            $merges++;
        }

        $changed = [];

        foreach (array_keys($touched) as $id) {
            if (! isset($born[$id]) && isset($live[$id])) {
                $changed[(string) $id] = $live[$id];
            }
        }

        $added = [];

        foreach (array_keys($born) as $id) {
            if (isset($live[$id])) {
                $added[(string) $id] = $live[$id];
            }
        }

        $opened = [];

        foreach (array_keys($movedGaps) as $id) {
            $opened[(string) $id] = $gaps[$id];
        }

        return ['changed' => $changed, 'added' => $added, 'removed' => $removed, 'openings' => $opened, 'merges' => $merges];
    }

    /**
     * Where along `one` (from its a end) `other` lies on it, or null.
     *
     * @param  array<string, mixed>  $one
     * @param  array<string, mixed>  $other
     * @return array{from: float, to: float}|null
     */
    public static function alongside(array $one, array $other): ?array
    {
        $d = self::along($one);

        if (abs(self::dot($d, self::along($other))) < cos(3 * M_PI / 180)) {
            return null;
        }

        $n = ['x' => $d['y'], 'y' => -$d['x']];
        $l = self::length($one);
        $minus = fn (array $p) => ['x' => $p['x'] - $one['a']['x'], 'y' => $p['y'] - $one['a']['y']];
        $ta = self::dot($minus($other['a']), $d);
        $tb = self::dot($minus($other['b']), $d);
        $oa = self::dot($minus($other['a']), $n);
        $ob = self::dot($minus($other['b']), $n);
        $reach = ($one['thickness'] + $other['thickness']) / 2 - self::SLACK;
        $from = max(0, min($ta, $tb));
        $to = min($l, max($ta, $tb));

        if (abs($tb - $ta) > 1e-6) {
            $slope = ($ob - $oa) / ($tb - $ta);

            if (abs($slope) > 1e-9) {
                $at = fn (float $off) => $ta + ($off - $oa) / $slope;
                $low = min($at(-$reach), $at($reach));
                $high = max($at(-$reach), $at($reach));
                $from = max($from, $low);
                $to = min($to, $high);
            } elseif (abs($oa) >= $reach) {
                return null;
            }
        }

        return $to > $from ? ['from' => (float) $from, 'to' => (float) $to] : null;
    }

    /** @param  array<string, mixed>  $wall */
    public static function strength(array $wall): float
    {
        return (! empty($wall['exterior']) ? 1e9 : 0) + $wall['thickness'] * 1e5 + self::length($wall);
    }

    // ---------------------------------------------------------- Arithmetic

    /** @param  array<string, mixed>  $wall */
    public static function length(array $wall): float
    {
        return hypot($wall['b']['x'] - $wall['a']['x'], $wall['b']['y'] - $wall['a']['y']);
    }

    /**
     * @param  array<string, mixed>  $wall
     * @return array{x: float, y: float}
     */
    public static function along(array $wall): array
    {
        $l = self::length($wall) ?: 1;

        return ['x' => ($wall['b']['x'] - $wall['a']['x']) / $l, 'y' => ($wall['b']['y'] - $wall['a']['y']) / $l];
    }

    /**
     * @param  array<string, mixed>  $wall
     * @return array{x: float, y: float}
     */
    public static function pointAlong(array $wall, float $distance): array
    {
        $d = self::along($wall);

        return ['x' => $wall['a']['x'] + $d['x'] * $distance, 'y' => $wall['a']['y'] + $d['y'] * $distance];
    }

    /**
     * How far along a wall a point lies, from a, and how far off it (positive on its left).
     *
     * @param  array<string, mixed>  $wall
     * @param  array<string, mixed>  $point
     * @return array{at: float, off: float}
     */
    public static function project(array $wall, array $point): array
    {
        $d = self::along($wall);
        $dx = $point['x'] - $wall['a']['x'];
        $dy = $point['y'] - $wall['a']['y'];

        return ['at' => $dx * $d['x'] + $dy * $d['y'], 'off' => $dx * $d['y'] - $dy * $d['x']];
    }

    /** @param  array<string, mixed>  $wall */
    public static function clampAt(array $wall, float $width, float $at): float
    {
        $l = self::length($wall);
        $margin = $width / 2 + min($wall['thickness'] / 2, 10);

        if ($l <= $margin * 2) {
            return $l / 2;
        }

        return min($l - $margin, max($margin, $at));
    }

    /**
     * @param  array<string, mixed>  $p
     * @param  array<string, mixed>  $d
     * @param  array<string, mixed>  $q
     * @param  array<string, mixed>  $e
     * @return array{x: float, y: float}|null
     */
    public static function crossing(array $p, array $d, array $q, array $e): ?array
    {
        $det = $d['x'] * $e['y'] - $d['y'] * $e['x'];

        if (abs($det) < 1e-9) {
            return null;
        }

        $t = (($q['x'] - $p['x']) * $e['y'] - ($q['y'] - $p['y']) * $e['x']) / $det;

        return ['x' => $p['x'] + $d['x'] * $t, 'y' => $p['y'] + $d['y'] * $t];
    }

    /**
     * @param  array<string, mixed>  $a
     * @param  array<string, mixed>  $b
     */
    public static function dot(array $a, array $b): float
    {
        return $a['x'] * $b['x'] + $a['y'] * $b['y'];
    }

    /**
     * @param  array<string, mixed>  $p
     * @return array{x: float, y: float}
     */
    public static function rounded(array $p): array
    {
        return ['x' => round($p['x'], 2), 'y' => round($p['y'], 2)];
    }
}
