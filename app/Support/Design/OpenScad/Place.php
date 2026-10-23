<?php

namespace App\Support\Design\OpenScad;

/**
 * Where OpenSCAD's shapes stand as its translate, rotate, mirror and scale
 * wrap round them: a turn (a matrix of numbers, a mirror in it when its
 * determinant is below 0), a move (formulas, so sizes stay sliders), a
 * scale the same every way, and what else is inherited -- a colour, the
 * module the parts are made in, the linear_extrude they are inside.
 *
 * A point p of a shape ends at move + scale * turn * p. A design's part is
 * placed by "at" and "turn" alone (Manifold's rotate, in OpenSCAD's own
 * order: about x, then y, then z), so a part's "at" is where its own origin
 * comes to, and its turn the matrix's angles.
 *
 * @phpstan-import-type Val from Formula
 *
 * @phpstan-type Three array{0: Val, 1: Val, 2: Val}
 */
final class Place
{
    /**
     * @param  list<list<float>>  $turn
     * @param  Three  $move
     * @param  ?array{0: Val, 1: bool}  $extrude  its height, and whether it is centred
     */
    private function __construct(
        public readonly array $turn,
        public readonly array $move,
        public readonly float $scale,
        public readonly ?string $color,
        public readonly ?string $name,
        public readonly ?array $extrude,
    ) {}

    public static function start(): self
    {
        return new self([[1.0, 0.0, 0.0], [0.0, 1.0, 0.0], [0.0, 0.0, 1.0]], [Formula::number(0), Formula::number(0), Formula::number(0)], 1.0, null, null, null);
    }

    /** @param  Three  $by */
    public function moved(array $by): self
    {
        return new self($this->turn, self::added($this->move, $this->turn, $this->scale, $by), $this->scale, $this->color, $this->name, $this->extrude);
    }

    /** @param  list<list<float>>  $by */
    public function turned(array $by): self
    {
        return new self(self::product($this->turn, $by), $this->move, $this->scale, $this->color, $this->name, $this->extrude);
    }

    public function scaled(float $by): self
    {
        return new self($this->turn, $this->move, $this->scale * $by, $this->color, $this->name, $this->extrude);
    }

    public function coloured(?string $color): self
    {
        return $color === null ? $this : new self($this->turn, $this->move, $this->scale, $color, $this->name, $this->extrude);
    }

    public function named(?string $name): self
    {
        return new self($this->turn, $this->move, $this->scale, $this->color, $name, $this->extrude);
    }

    /** @param  Val  $height */
    public function extruded(array $height, bool $centre): self
    {
        return new self($this->turn, $this->move, $this->scale, $this->color, $this->name, [$height, $centre]);
    }

    /**
     * Where a point of the shape's own (already scaled) lands.
     *
     * @param  Three  $offset
     * @return Three
     */
    public function at(array $offset): array
    {
        return self::added($this->move, $this->turn, 1.0, $offset);
    }

    /**
     * from + k * turn * by: a matrix of numbers times formulas, as formulas.
     *
     * @param  Three  $from
     * @param  list<list<float>>  $turn
     * @param  Three  $by
     * @return Three
     */
    private static function added(array $from, array $turn, float $k, array $by): array
    {
        $row = function (int $i) use ($from, $turn, $k, $by): array {
            $sum = $from[$i];

            for ($j = 0; $j < 3; $j++) {
                $c = $k * $turn[$i][$j];

                if (abs($c) > 1e-12) {
                    $sum = Formula::bin('+', $sum, abs($c - 1) < 1e-12 ? $by[$j] : (abs($c + 1) < 1e-12 ? Formula::neg($by[$j]) : Formula::times(self::tidy($c), $by[$j])));
                }
            }

            return $sum;
        };

        return [$row(0), $row(1), $row(2)];
    }

    public function reflected(): bool
    {
        return self::determinant($this->turn) < 0;
    }

    /**
     * The turn a part is given, in degrees about x, y and z, and whether its
     * shape is to be mirrored across its own x first -- when the matrix
     * mirrors, which a box, a cylinder, a cone or a sphere never shows.
     *
     * @return array{0: array{0: float, 1: float, 2: float}, 1: bool}
     */
    public function turnOf(bool $mayFlip): array
    {
        $m = $this->turn;
        $flip = false;

        if ($this->reflected()) {
            if (! $mayFlip) {
                throw new Failed('a mirrored part of this kind is not something a design can make', 1);
            }

            $m = self::product($m, [[-1, 0, 0], [0, 1, 0], [0, 0, 1]]);
            $flip = true;
        }

        // m = Rz(z) Ry(y) Rx(x)
        $sy = max(-1.0, min(1.0, -$m[2][0]));
        $y = asin($sy);

        if (abs(cos($y)) > 1e-9) {
            $x = atan2($m[2][1], $m[2][2]);
            $z = atan2($m[1][0], $m[0][0]);
        } else {
            $x = atan2(-$m[1][2], $m[1][1]);
            $z = 0.0;
        }

        $degrees = fn (float $r) => self::tidy(rad2deg($r));

        return [[$degrees($x), $degrees($y), $degrees($z)], $flip];
    }

    /** @return list<list<float>> OpenSCAD's rotate([x, y, z]): about x, then y, then z */
    public static function rotation(float $x, float $y, float $z): array
    {
        [$x, $y, $z] = [deg2rad($x), deg2rad($y), deg2rad($z)];
        $rx = [[1, 0, 0], [0, cos($x), -sin($x)], [0, sin($x), cos($x)]];
        $ry = [[cos($y), 0, sin($y)], [0, 1, 0], [-sin($y), 0, cos($y)]];
        $rz = [[cos($z), -sin($z), 0], [sin($z), cos($z), 0], [0, 0, 1]];

        return self::clean(self::product(self::product($rz, $ry), $rx));
    }

    /**
     * rotate(a, v): a degrees about the line v.
     *
     * @param  list<float>  $axis
     * @return list<list<float>>
     */
    public static function about(array $axis, float $angle): array
    {
        $length = sqrt($axis[0] ** 2 + $axis[1] ** 2 + $axis[2] ** 2);

        if ($length == 0) {
            return [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
        }

        [$x, $y, $z] = [$axis[0] / $length, $axis[1] / $length, $axis[2] / $length];
        $c = cos(deg2rad($angle));
        $s = sin(deg2rad($angle));
        $t = 1 - $c;

        return self::clean([
            [$t * $x * $x + $c, $t * $x * $y - $s * $z, $t * $x * $z + $s * $y],
            [$t * $x * $y + $s * $z, $t * $y * $y + $c, $t * $y * $z - $s * $x],
            [$t * $x * $z - $s * $y, $t * $y * $z + $s * $x, $t * $z * $z + $c],
        ]);
    }

    /**
     * mirror(v): across the plane through 0 square to v.
     *
     * @param  list<float>  $normal
     * @return list<list<float>>
     */
    public static function mirror(array $normal): array
    {
        $length = $normal[0] ** 2 + $normal[1] ** 2 + $normal[2] ** 2;

        if ($length == 0) {
            return [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
        }

        $cell = fn (int $i, int $j) => (float) (($i === $j ? 1 : 0) - 2 * $normal[$i] * $normal[$j] / $length);
        $row = fn (int $i) => [$cell($i, 0), $cell($i, 1), $cell($i, 2)];
        $m = [$row(0), $row(1), $row(2)];

        return self::clean($m);
    }

    /**
     * Whether a matrix only turns (or mirrors): it keeps lengths and angles.
     *
     * @param  list<list<float>>  $m
     */
    public static function isTurn(array $m): bool
    {
        for ($i = 0; $i < 3; $i++) {
            for ($j = 0; $j < 3; $j++) {
                $dot = $m[0][$i] * $m[0][$j] + $m[1][$i] * $m[1][$j] + $m[2][$i] * $m[2][$j];

                if (abs($dot - ($i === $j ? 1 : 0)) > 1e-6) {
                    return false;
                }
            }
        }

        return true;
    }

    /**
     * @param  list<list<float>>  $a
     * @param  list<list<float>>  $b
     * @return list<list<float>>
     */
    private static function product(array $a, array $b): array
    {
        $cell = fn (int $i, int $j) => (float) ($a[$i][0] * $b[0][$j] + $a[$i][1] * $b[1][$j] + $a[$i][2] * $b[2][$j]);
        $row = fn (int $i) => [$cell($i, 0), $cell($i, 1), $cell($i, 2)];

        return [$row(0), $row(1), $row(2)];
    }

    /** @param  list<list<float>>  $m */
    private static function determinant(array $m): float
    {
        return $m[0][0] * ($m[1][1] * $m[2][2] - $m[1][2] * $m[2][1])
            - $m[0][1] * ($m[1][0] * $m[2][2] - $m[1][2] * $m[2][0])
            + $m[0][2] * ($m[1][0] * $m[2][1] - $m[1][1] * $m[2][0]);
    }

    /**
     * Sines and cosines of right angles as the 0 and 1 they are.
     *
     * @param  list<list<float>>  $m
     * @return list<list<float>>
     */
    private static function clean(array $m): array
    {
        return array_map(fn (array $row) => array_map(self::tidy(...), $row), $m);
    }

    private static function tidy(float $n): float
    {
        $r = round($n, 9);

        return $r == 0 ? 0.0 : $r;
    }
}
