<?php

namespace App\Support\Board\Items;

use App\Support\Board\PathData;

/**
 * BoardItems: what is drawn as a line of points -- a pencil stroke's ink,
 * and a vector path -- measured from what a client sends and put where its
 * points say.
 */
trait DrawsInk
{
    /**
     * A path's points and a pencil stroke's ink, as a spec gives them, and
     * whether that put the item where its points are.
     *
     * @param  array<string, mixed>  $item
     * @param  array<string, mixed>  $spec
     * @return array{0: array<string, mixed>, 1: bool}
     */
    private static function inked(array $item, array $spec, string $kind): array
    {
        $placed = false;

        // A path's points: measured, moved to start at its corner, and the
        // item put where they were -- or, given x and y, where those say
        if ($kind === self::PATH && is_string($spec['d'] ?? null)) {
            $segments = PathData::parse($spec['d']);
            $box = PathData::bounds($segments);
            $given = is_numeric($spec['x'] ?? null) && is_numeric($spec['y'] ?? null);
            $item['d'] = PathData::toString(PathData::translate($segments, -$box['x'], -$box['y']));
            $item['viewWidth'] = max(1.0, $box['width']);
            $item['viewHeight'] = max(1.0, $box['height']);
            $item['x'] = ($given ? (float) $spec['x'] : 0.0) + $box['x'];
            $item['y'] = ($given ? (float) $spec['y'] : 0.0) + $box['y'];
            $item['width'] = is_numeric($spec['width'] ?? null) ? (float) $spec['width'] : $item['viewWidth'];
            $item['height'] = is_numeric($spec['height'] ?? null) ? (float) $spec['height'] : $item['viewHeight'];
            $placed = true;
        }

        // A pencil stroke's points, in board units -- from x and y when
        // given, else where they say -- kept from its first point, as a
        // hand's are
        // -- or drawn along path data, straight and curved as it says
        $drawn = $kind === 'draw' && ! is_array($spec['points'] ?? null) && is_string($spec['d'] ?? null)
            ? PathData::sample(PathData::parse($spec['d']))
            : null;

        if ($kind === 'draw' && (is_array($spec['points'] ?? null) || $drawn !== null)) {
            $flat = self::flatPoints($drawn ?? $spec['points']);

            if (count($flat) >= 2) {
                $given = is_numeric($spec['x'] ?? null) && is_numeric($spec['y'] ?? null);
                [$firstX, $firstY] = [$flat[0], $flat[1]];
                $item['points'] = array_map(
                    fn (float $value, int $at) => round($value - ($at % 2 === 0 ? $firstX : $firstY), 2),
                    $flat,
                    array_keys($flat),
                );
                $item['x'] = ($given ? (float) $spec['x'] : 0.0) + $firstX;
                $item['y'] = ($given ? (float) $spec['y'] : 0.0) + $firstY;
                $placed = true;

                // Drawn by hand, a little unsteady: as much as asked
                if (is_numeric($spec['rough'] ?? null) || ($spec['rough'] ?? false) === true) {
                    $item['points'] = self::wobbled($item['points'], $spec['rough'] === true ? 1.0 : (float) $spec['rough'], (string) ($spec['id'] ?? ''));
                }
            }
        }

        // How hard a stylus pressed at each point, 0 to 1: kept only
        // with one for every point, as the canvas draws them
        if ($kind === 'draw' && is_array($spec['pressures'] ?? null)) {
            $pressures = array_map(fn ($value) => round(max(0.0, min(1.0, (float) $value)), 2), array_values(array_filter($spec['pressures'], 'is_numeric')));

            if (count($pressures) === intdiv(count($item['points'] ?? []), 2) && $pressures !== []) {
                $item['pressures'] = $pressures;
            }
        }

        // How heavy pencil ink is: its own width, 3 as a hand draws it
        if ($kind === 'draw' && is_numeric($spec['lineWidth'] ?? null)) {
            $item['inkWidth'] = max(0.5, min(40.0, (float) $spec['lineWidth']));
        }

        return [$item, $placed];
    }

    /**
     * Points a little unsteady, as a hand draws: each moved across the line
     * by a smooth wobble up to `$how` units (0-3) -- the same each time for
     * one id, so writing a board again does not redraw its sketch.
     *
     * @param  list<float>  $points
     * @return list<float>
     */
    public static function wobbled(array $points, float $how, string $id): array
    {
        $how = max(0.0, min(3.0, $how));
        $seed = (crc32($id) % 1000) / 100;

        foreach ($points as $at => $value) {
            $n = intdiv($at, 2);
            $points[$at] = round($value + $how * (sin($n * 0.9 + $seed + ($at % 2) * 2.1) + 0.5 * sin($n * 0.37 + $seed * 1.7)), 2);
        }

        return $points;
    }

    /**
     * Pencil strokes asked for along path data that lifts off and goes on
     * (several M): one stroke each, as a hand draws them -- the first under
     * the id given, the rest after it (id-2, id-3 ...).
     *
     * @param  list<array<string, mixed>>  $specs
     * @return list<array<string, mixed>>
     */
    public static function strokesApart(array $specs): array
    {
        $apart = [];

        foreach ($specs as $spec) {
            if (($spec['kind'] ?? null) !== 'draw' || isset($spec['points']) || ! is_string($spec['d'] ?? null)) {
                $apart[] = $spec;

                continue;
            }

            $pieces = [];

            foreach (PathData::parse($spec['d']) as $segment) {
                if ($segment['type'] === 'M' || $pieces === []) {
                    $pieces[] = [];
                }

                $pieces[count($pieces) - 1][] = $segment;
            }

            foreach ($pieces as $n => $piece) {
                $apart[] = [
                    ...$spec,
                    'd' => PathData::toString($piece),
                    ...(is_string($spec['id'] ?? null) && $n > 0 ? ['id' => $spec['id'].'-'.($n + 1)] : []),
                ];
            }
        }

        return $apart;
    }

    /**
     * Points as [x, y, x, y, ...] -- given that way, or as [x, y] pairs --
     * numbers only, at most MOST_POINTS of them.
     *
     * @param  array<mixed>  $points
     * @return list<float>
     */
    public static function flatPoints(array $points): array
    {
        $flat = [];

        foreach ($points as $point) {
            if (is_array($point) && is_numeric($point[0] ?? null) && is_numeric($point[1] ?? null)) {
                array_push($flat, (float) $point[0], (float) $point[1]);
            } elseif (is_numeric($point)) {
                $flat[] = (float) $point;
            }
        }

        $flat = array_slice($flat, 0, self::MOST_POINTS);

        return count($flat) % 2 === 0 ? $flat : array_slice($flat, 0, -1);
    }
}
