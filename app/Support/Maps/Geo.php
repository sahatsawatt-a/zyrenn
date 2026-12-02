<?php

namespace App\Support\Maps;

/**
 * Sums done on points of the earth: how far apart two are, and a line with
 * the points it can do without taken out.
 */
class Geo
{
    /** Metres between two points, along the earth's surface. */
    public static function metres(float $lat1, float $lng1, float $lat2, float $lng2): float
    {
        $rad = M_PI / 180;
        $h = sin(($lat2 - $lat1) * $rad / 2) ** 2
            + cos($lat1 * $rad) * cos($lat2 * $rad) * sin(($lng2 - $lng1) * $rad / 2) ** 2;

        return 12742000 * asin(sqrt($h));
    }

    /**
     * A line of [lng, lat] points with those that hardly bend it taken out
     * (Douglas-Peucker, `$tolerance` in degrees), to five decimal places --
     * about a metre.
     *
     * @param  list<array{float, float}>  $points
     * @return list<array{float, float}>
     */
    public static function simplify(array $points, float $tolerance): array
    {
        $count = count($points);

        if ($count < 3) {
            return array_map(fn (array $point) => [round($point[0], 5), round($point[1], 5)], $points);
        }

        $keep = array_fill(0, $count, false);
        $keep[0] = $keep[$count - 1] = true;
        $spans = [[0, $count - 1]];

        while ($spans) {
            [$first, $last] = array_pop($spans);
            $furthest = 0.0;
            $at = -1;

            for ($i = $first + 1; $i < $last; $i++) {
                $off = self::offLine($points[$i], $points[$first], $points[$last]);

                if ($off > $furthest) {
                    $furthest = $off;
                    $at = $i;
                }
            }

            if ($at !== -1 && $furthest > $tolerance) {
                $keep[$at] = true;
                $spans[] = [$first, $at];
                $spans[] = [$at, $last];
            }
        }

        $kept = [];

        foreach ($points as $i => $point) {
            if ($keep[$i]) {
                $kept[] = [round($point[0], 5), round($point[1], 5)];
            }
        }

        return $kept;
    }

    /**
     * @param  array{float, float}  $point
     * @param  array{float, float}  $a
     * @param  array{float, float}  $b
     */
    private static function offLine(array $point, array $a, array $b): float
    {
        [$dx, $dy] = [$b[0] - $a[0], $b[1] - $a[1]];
        $length = $dx * $dx + $dy * $dy;

        if ($length == 0.0) {
            return hypot($point[0] - $a[0], $point[1] - $a[1]);
        }

        $t = max(0, min(1, (($point[0] - $a[0]) * $dx + ($point[1] - $a[1]) * $dy) / $length));

        return hypot($point[0] - ($a[0] + $t * $dx), $point[1] - ($a[1] + $t * $dy));
    }
}
