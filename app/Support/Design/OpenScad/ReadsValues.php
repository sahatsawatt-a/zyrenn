<?php

namespace App\Support\Design\OpenScad;

use App\Support\Design\DesignText;

/**
 * OpenScad: values -- the design's sizes from top-level variables, a call's
 * arguments, vectors, turns, scales, matrices and colours -- and what
 * Value and Formula ask of the run (notes, functions, how deep it is).
 *
 * @phpstan-import-type Val from Formula
 */
trait ReadsValues
{
    /**
     * A top-level variable: a size of the design when it is a number, its
     * slider from the "// [from:to]" after it; three numbers make three.
     *
     * @param  Val  $value
     * @return Val
     */
    private function sized(string $name, array $value, int $line): array
    {
        if ($value[0] === 'f') {
            $size = $this->sizeName($name);
            $this->sizes[$size] = ['name' => $size, 'formula' => Formula::text($value), 'value' => (float) $value[1], 'range' => $this->ranges[$line] ?? null];

            return Formula::size($size, (float) $value[1]);
        }

        if ($value[0] === 'vec' && count($value[1]) >= 2 && count($value[1]) <= 3 && self::all($value[1], fn ($v) => $v[0] === 'f')) {
            $named = [];

            foreach ($value[1] as $i => $item) {
                $named[] = $this->sized($name.'_'.'xyz'[$i], $item, $line);
            }

            return ['vec', $named];
        }

        return $value;
    }

    /** A size's name as a design can have it: not one of its words. */
    private function sizeName(string $name): string
    {
        return in_array($name, [...DesignText::KEYWORDS, 'round', 'sides', 'size', 'depth', 'height', 'pi', 'e'], true) ? $name.'_' : $name;
    }

    /**
     * Arguments, by place and by name.
     *
     * @param  list<array{0: ?string, 1: mixed}>  $given
     * @return array<int|string, Val>
     */
    private function args(array $given, Scope $scope, int $line): array
    {
        $args = [];
        $place = 0;

        foreach ($given as [$name, $expression]) {
            $value = $this->value($expression, $scope, $line);

            if ($name === null) {
                $args[$place++] = $value;
            } else {
                $args[$name] = $value;
            }
        }

        return $args;
    }

    /**
     * @param  array<int|string, Val>  $args
     * @return ?Val
     */
    private static function arg(array $args, int $place, string $name): ?array
    {
        return $args[$name] ?? $args[$place] ?? null;
    }

    /**
     * A module's or function's parameters given their values: by name, by
     * place, or their defaults.
     *
     * @param  list<array{0: string, 1: mixed}>  $params
     * @param  array<int|string, Val>  $args
     */
    private function parameters(array $params, array $args, Scope $scope, int $line): Scope
    {
        foreach ($params as $i => [$name, $default]) {
            $value = $args[$name] ?? $args[$i] ?? ($default === null ? ['undef', null] : $this->value($default, $scope, $line));
            $scope->set($name, $value);
        }

        foreach ($args as $key => $value) {
            if (is_string($key) && str_starts_with($key, '$')) {
                $scope->set($key, $value);
            }
        }

        return $scope;
    }

    /** @param  list<array{0: string, 1: mixed}>  $assigns */
    private function bound(array $assigns, Scope $scope, int $line): Scope
    {
        $inner = $scope->inner();

        foreach ($assigns as [$name, $expression]) {
            $inner->set($name, $this->value($expression, $inner, $line));
        }

        return $inner;
    }

    /**
     * Three formulas, from a list of two or three (the third 0) or a number.
     *
     * @param  ?Val  $v
     * @return array{0: Val, 1: Val, 2: Val}
     */
    private function vector(?array $v, int $line, int $least = 2): array
    {
        if ($v === null) {
            return [Formula::number(0), Formula::number(0), Formula::number(0)];
        }

        if ($v[0] !== 'vec' || count($v[1]) < $least || ! self::all($v[1], fn ($item) => $item[0] === 'f')) {
            throw new Failed('it needs a list of numbers here, like [10, 20, 0]', $line);
        }

        $items = $v[1];

        return [$items[0], $items[1], $items[2] ?? Formula::number(0)];
    }

    /**
     * rotate's turn as a matrix: [x, y, z] in degrees, one number about z,
     * or a number about a given axis.
     *
     * @param  array<int|string, Val>  $args
     * @return list<list<float>>
     */
    private function turn(array $args, int $line): array
    {
        $a = self::arg($args, 0, 'a') ?? Formula::number(0);
        $v = self::arg($args, 1, 'v');

        if (Formula::live($a)) {
            $this->notes[] = "Line {$line}: the turn here was taken at its size as it is; moving a slider won't turn it";
        }

        if ($a[0] === 'vec') {
            [$x, $y, $z] = array_map(fn (array $item) => (float) Formula::number_of($item), $this->vector($a, $line));

            return Place::rotation($x, $y, $z);
        }

        $angle = (float) Formula::number_of($a);

        if ($v === null) {
            return Place::rotation(0, 0, $angle);
        }

        return Place::about(array_map(fn (array $item) => (float) Formula::number_of($item), $this->vector($v, $line)), $angle);
    }

    /** @param  ?Val  $v */
    private function scale(?array $v, int $line): float
    {
        if ($v === null) {
            return 1.0;
        }

        $by = $v[0] === 'vec' ? array_map(fn (array $item) => (float) Formula::number_of($item), $this->vector($v, $line)) : [(float) Formula::number_of($v)];

        if (count(array_unique(array_map(fn ($n) => round($n, 9), $by))) > 1) {
            throw new Failed('a scale different along each side is not something a design can make yet; give the shape its own sizes', $line);
        }

        if (Formula::live($v)) {
            $this->notes[] = "Line {$line}: the scale here was taken at its size as it is";
        }

        return $by[0];
    }

    /** @param  ?Val  $m */
    private function matrix(?array $m, Place $place, int $line): Place
    {
        if ($m === null || $m[0] !== 'vec' || count($m[1]) < 3) {
            throw new Failed('multmatrix takes a 4 x 4 (or 3 x 4) list of numbers', $line);
        }

        $rows = array_map(fn (array $row) => $row[0] === 'vec' ? array_values(array_map(fn (array $item) => (float) Formula::number_of($item), $row[1])) : [], array_slice($m[1], 0, 3));
        $cell = fn (int $i, int $j) => (float) ($rows[$i][$j] ?? 0);
        $turn = [[$cell(0, 0), $cell(0, 1), $cell(0, 2)], [$cell(1, 0), $cell(1, 1), $cell(1, 2)], [$cell(2, 0), $cell(2, 1), $cell(2, 2)]];

        if (! Place::isTurn($turn)) {
            throw new Failed('a multmatrix that stretches or slants is not something a design can make yet', $line);
        }

        return $place->moved([Formula::number($rows[0][3] ?? 0), Formula::number($rows[1][3] ?? 0), Formula::number($rows[2][3] ?? 0)])->turned($turn);
    }

    /**
     * A colour as #rrggbb: a name, "#rgb" or "#rrggbb", or [r, g, b] from 0 to 1.
     *
     * @param  ?Val  $c
     */
    private static function colour(?array $c, int $line, self $me): ?string
    {
        if ($c === null) {
            return null;
        }

        if ($c[0] === 'vec') {
            $rgb = array_map(fn (array $v) => max(0, min(255, (int) round((float) Formula::number_of($v) * 255))), array_slice($c[1], 0, 3));

            return count($rgb) === 3 ? sprintf('#%02x%02x%02x', ...$rgb) : null;
        }

        if ($c[0] === 'str') {
            $name = strtolower(trim($c[1]));

            if (preg_match('/^#([0-9a-f])([0-9a-f])([0-9a-f])$/', $name, $m)) {
                return "#{$m[1]}{$m[1]}{$m[2]}{$m[2]}{$m[3]}{$m[3]}";
            }

            if (preg_match('/^#[0-9a-f]{6}$/', $name)) {
                return $name;
            }

            if (isset(Colours::NAMES[$name])) {
                return Colours::NAMES[$name];
            }

            $me->notes[] = "Line {$line}: the colour \"{$c[1]}\" isn't one a design knows, so it is left out";
        }

        return null;
    }

    /**
     * An expression's value, as a formula of the design's sizes where it
     * can be one, worked out where it can't.
     *
     * @return Val
     */
    private function value(mixed $e, Scope $scope, int $line): array
    {
        return (new Value($this, $scope, $line))->of($e);
    }

    /** @internal for Value */
    public function note(string $note): void
    {
        $this->notes[] = $note;
    }

    /**
     * @internal for Value
     *
     * @return ?array{params: list<array{0: string, 1: mixed}>, body: mixed, scope: Scope}
     */
    public function functionNamed(string $name): ?array
    {
        return $this->functions[$name] ?? null;
    }

    /** @internal for Value */
    public function deeper(int $line): void
    {
        if (++$this->depth > self::DEEPEST) {
            throw new Failed('a function calls itself too deep to follow', $line);
        }
    }

    /** @internal for Value */
    public function shallower(): void
    {
        $this->depth--;
    }

    /**
     * @internal for Value
     *
     * @param  list<array{0: string, 1: mixed}>  $params
     * @param  array<int|string, Val>  $args
     */
    public function bind(array $params, array $args, Scope $scope, int $line): Scope
    {
        return $this->parameters($params, $args, $scope, $line);
    }
}
