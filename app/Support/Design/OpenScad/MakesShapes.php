<?php

namespace App\Support\Design\OpenScad;

use App\Support\Design\OpenScad;

/**
 * OpenScad: the shapes themselves -- cube, cylinder, sphere and the flat
 * ones extruded -- made parts where they land.
 *
 * @phpstan-import-type Val from Formula
 * @phpstan-import-type Part from OpenScad
 */
trait MakesShapes
{
    /**
     * @param  array<int|string, Val>  $args
     * @param  array<string, mixed>  $s
     * @return list<Part>
     */
    private function extrude(array $args, array $s, Scope $scope, Place $place): array
    {
        $line = $s['line'];

        foreach (['twist', 'scale', 'slices'] as $not) {
            $given = $args[$not] ?? null;

            if ($given !== null && ! ($not === 'scale' && Formula::number_of($given) == 1) && ! ($not === 'twist' && Formula::number_of($given) == 0) && $not !== 'slices') {
                throw new Failed("linear_extrude with a {$not} isn't something a design can make yet", $line);
            }
        }

        $height = self::arg($args, 0, 'height') ?? Formula::number(100);
        $centre = Formula::truthy(self::arg($args, 99, 'center') ?? ['bool', false]);

        return $this->run($s['children'], $scope->inner(), $place->extruded($height, $centre));
    }

    /**
     * cube, cylinder or sphere, as a part where it stands.
     *
     * @param  array<int|string, Val>  $args
     * @return Part
     */
    private function solid(string $name, array $args, Scope $scope, Place $place, int $line): array
    {
        if ($place->extrude !== null) {
            throw new Failed("{$name} is solid, and can't be inside a linear_extrude", $line);
        }

        $centre = Formula::truthy(self::arg($args, 99, 'center') ?? ['bool', false]);
        $options = [];

        if ($name === 'cube') {
            $size = self::arg($args, 0, 'size') ?? Formula::number(1);
            [$w, $d, $h] = $size[0] === 'vec' ? $this->vector($size, $line) : [$size, $size, $size];
            $offset = $centre ? [Formula::number(0), Formula::number(0), Formula::neg(Formula::half($h))] : [Formula::half($w), Formula::half($d), Formula::number(0)];

            return $this->part($place, $line, 'box', [$w, $d, $h], $offset, $options);
        }

        if ($name === 'sphere') {
            $diameter = isset($args['d']) ? $args['d'] : Formula::twice(self::arg($args, 0, 'r') ?? Formula::number(1));

            return $this->part($place, $line, 'sphere', [$diameter], [Formula::number(0), Formula::number(0), Formula::neg(Formula::half($diameter))], $options);
        }

        // cylinder(h, r1, r2, center): r and d for both ends, r1 r2 d1 d2 for one each
        $h = self::arg($args, 0, 'h') ?? Formula::number(1);
        $both = isset($args['d']) ? $args['d'] : (isset($args['r']) ? Formula::twice($args['r']) : null);
        $bottom = isset($args['d1']) ? $args['d1'] : (($r1 = self::arg($args, 1, 'r1')) !== null ? Formula::twice($r1) : $both);
        $top = isset($args['d2']) ? $args['d2'] : (($r2 = self::arg($args, 2, 'r2')) !== null ? Formula::twice($r2) : $both);
        $bottom ??= Formula::number(2);
        $top ??= $bottom;
        $sides = $this->sides($args, $scope);

        if ($sides !== null) {
            $options['sides'] = $sides;
        }

        $offset = [Formula::number(0), Formula::number(0), $centre ? Formula::neg(Formula::half($h)) : Formula::number(0)];

        return $bottom[0] === $top[0] && $bottom[1] == $top[1]
            ? $this->part($place, $line, 'cylinder', [$bottom, $h], $offset, $options)
            : $this->part($place, $line, 'cone', [$bottom, $top, $h], $offset, $options);
    }

    /**
     * square, circle, polygon or text inside a linear_extrude, as the part
     * it makes, as tall as the extrude.
     *
     * @param  array<int|string, Val>  $args
     * @return Part
     */
    private function flat(string $name, array $args, Scope $scope, Place $place, int $line): array
    {
        [$height, $centre] = $place->extrude;
        $z = $centre ? Formula::neg(Formula::half($height)) : Formula::number(0);

        if ($name === 'square') {
            $size = self::arg($args, 0, 'size') ?? Formula::number(1);
            [$w, $d] = $size[0] === 'vec' ? array_slice([...$this->vector($size, $line, 2)], 0, 2) : [$size, $size];
            $mid = Formula::truthy(self::arg($args, 1, 'center') ?? ['bool', false]);

            return $this->part($place, $line, 'box', [$w, $d, $height], $mid ? [Formula::number(0), Formula::number(0), $z] : [Formula::half($w), Formula::half($d), $z], []);
        }

        if ($name === 'circle') {
            $diameter = isset($args['d']) ? $args['d'] : Formula::twice(self::arg($args, 0, 'r') ?? Formula::number(1));
            $sides = $this->sides($args, $scope);

            return $this->part($place, $line, 'cylinder', [$diameter, $height], [Formula::number(0), Formula::number(0), $z], $sides === null ? [] : ['sides' => $sides]);
        }

        if ($name === 'polygon') {
            if (isset($args['paths']) || isset($args[1])) {
                throw new Failed('a polygon with paths (holes in it) is not something a design can make yet; cut the holes with difference', $line);
            }

            $points = self::arg($args, 0, 'points');

            if ($points === null || $points[0] !== 'vec' || count($points[1]) < 3) {
                throw new Failed('a polygon needs three corners at least', $line);
            }

            $corners = array_values(array_map(fn (array $p) => array_slice($this->vector($p, $line, 2), 0, 2), $points[1]));

            return $this->part($place, $line, 'prism', [$height], [Formula::number(0), Formula::number(0), $z], [], $corners);
        }

        // text("WORDS", size, font, halign, valign)
        $words = self::arg($args, 0, 'text');

        if ($words === null || $words[0] !== 'str' || trim($words[1]) === '' || str_contains($words[1], '"')) {
            throw new Failed('text() needs its words, and a design takes them without quotes in them', $line);
        }

        $halign = self::arg($args, 99, 'halign');
        $valign = self::arg($args, 99, 'valign');

        if (($halign[1] ?? 'left') !== 'center' || ($valign[1] ?? 'baseline') !== 'center') {
            $this->notes[] = "Line {$line}: the words \"{$words[1]}\" are centred on their place, as a design puts text; OpenSCAD lines them up by their left and foot unless told halign=\"center\", valign=\"center\"";
        }

        if ($place->reflected()) {
            throw new Failed('mirrored words are not something a design can make', $line);
        }

        $size = self::arg($args, 1, 'size') ?? Formula::number(10);
        $across = [0.6 * Formula::number_of($size) * mb_strlen($words[1]), Formula::number_of($size), Formula::number_of($height)];

        return $this->part($place, $line, 'text', [], [Formula::number(0), Formula::number(0), $z], ['size' => Formula::text($size), 'depth' => Formula::text($height)], [], $words[1], $across);
    }

    /**
     * The sides a round part is drawn with, when $fn asks for few: a hexagon, a square.
     *
     * @param  array<int|string, Val>  $args
     */
    private function sides(array $args, Scope $scope): ?string
    {
        $fn = $args['$fn'] ?? $scope->get('$fn');

        if ($fn === null) {
            return null;
        }

        $n = (int) round((float) Formula::number_of($fn));

        return $n >= 3 && $n <= 24 ? (string) $n : null;
    }

    /**
     * A part, from its shape's own sizes and where OpenSCAD's shape has its
     * origin against a design's (the middle of its base), as it is placed.
     *
     * @param  list<Val>  $sizes
     * @param  array{0: Val, 1: Val, 2: Val}  $offset
     * @param  array<string, string>  $options
     * @param  list<array{0: Val, 1: Val}>  $corners
     * @param  ?list<float>  $wordsExtent  how far words reach across, up and deep
     * @return Part
     */
    private function part(Place $place, int $line, string $shape, array $sizes, array $offset, array $options, array $corners = [], ?string $text = null, ?array $wordsExtent = null): array
    {
        if (++$this->parts > self::MOST_PARTS) {
            throw new Failed('more than '.self::MOST_PARTS.' parts in all, too many for a design', $line);
        }

        $k = $place->scale;
        $scaled = fn (array $v) => $k == 1.0 ? $v : Formula::times($k, $v);
        $at = $place->at(array_map($scaled, $offset));
        [$turn, $flip] = $place->turnOf(in_array($shape, ['box', 'cylinder', 'cone', 'sphere', 'prism'], true));

        if ($flip) {
            $corners = array_map(fn (array $p) => [Formula::neg($p[0]), $p[1]], $corners);
        }

        $n = fn (array $v) => (float) $v[2];
        $values = array_map(fn (array $v) => $n($scaled($v)), $sizes);
        $extent = match ($shape) {
            'box' => [$values[0], $values[1], $values[2]],
            'cylinder' => [$values[0], $values[0], $values[1]],
            'cone' => [max($values[0], $values[1]), max($values[0], $values[1]), $values[2]],
            'sphere' => [$values[0], $values[0], $values[0]],
            'prism' => [
                2 * max(array_map(fn (array $p) => abs($n($scaled($p[0]))), $corners) ?: [0]),
                2 * max(array_map(fn (array $p) => abs($n($scaled($p[1]))), $corners) ?: [0]),
                $values[0],
            ],
            // Words: about 0.6 of their size a letter, by their size, as deep as they are
            default => array_map(fn (float $v) => $v * $place->scale, $wordsExtent ?? [0, 0, 0]),
        };

        return [
            'line' => $line,
            'reach' => self::reach(array_map(fn ($v) => (float) $v, $extent), array_map($n, $at), $turn !== [0.0, 0.0, 0.0]),
            'base' => $place->name ?? self::NAMES[$shape],
            'hole' => false,
            'shape' => $shape,
            'args' => array_map(fn (array $v) => Formula::text($scaled($v)), $sizes),
            'options' => $options,
            'points' => array_map(fn (array $p) => [Formula::text($scaled($p[0])), Formula::text($scaled($p[1]))], $corners),
            'text' => $text,
            'at' => [Formula::text($at[0]), Formula::text($at[1]), Formula::text($at[2])],
            'turn' => $turn,
            'color' => $place->color,
        ];
    }
}
