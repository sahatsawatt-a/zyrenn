<?php

namespace App\Support\Design\OpenScad;

/**
 * Values as an OpenSCAD file is read: a number carries the formula it is in
 * the design's own words ("w - 2 * wall") as well as what it comes to, so a
 * size stays a slider wherever it goes; whether it depends on a size at all
 * ("live"); and how tightly its formula holds together, for brackets.
 *
 * A value is one of: ['f', formula, number, live, binding], ['vec', items],
 * ['range', [from, step, to]], ['str', words], ['bool', yes], ['undef', null].
 * Binding: 1 + and -, 2 * and /, 3 a sign in front, 4 ^, 5 a name, a number
 * or a call.
 *
 * @phpstan-type Val array<int, mixed>
 */
final class Formula
{
    /** @return Val */
    public static function number(float|int $n): array
    {
        $n = (float) $n;

        return ['f', self::format($n), $n, false, $n < 0 ? 3 : 5];
    }

    /**
     * A size of the design, by its name.
     *
     * @return Val
     */
    public static function size(string $name, float $value): array
    {
        return ['f', $name, $value, true, 5, null, null, [['f', $name, $value, true, 5], 1.0]];
    }

    /**
     * A constant the design's formulas know, as pi.
     *
     * @return Val
     */
    public static function constant(string $name, float $value): array
    {
        return ['f', $name, $value, false, 5];
    }

    /** A number as a formula writes it: no more figures than it needs. */
    public static function format(float $n): string
    {
        if (abs($n - round($n)) < 1e-9) {
            $n = round($n);

            return $n == 0 ? '0' : (string) (int) $n;
        }

        $text = rtrim(rtrim(number_format($n, 6, '.', ''), '0'), '.');

        return $text === '-0' ? '0' : $text;
    }

    /**
     * The formula a value is written as.
     *
     * @param  Val  $v
     */
    public static function text(array $v): string
    {
        if ($v[0] !== 'f') {
            throw new Failed('it needs a number here, and has '.self::kind($v), 1);
        }

        return $v[1];
    }

    /**
     * What a value comes to as a number: true is 1.
     *
     * @param  Val  $v
     */
    public static function number_of(array $v): float
    {
        return match ($v[0]) {
            'f' => (float) $v[2],
            'bool' => $v[1] ? 1.0 : 0.0,
            default => throw new Failed('it needs a number here, and has '.self::kind($v), 1),
        };
    }

    /**
     * @param  Val  $v
     */
    public static function live(array $v): bool
    {
        return match ($v[0]) {
            'f' => $v[3],
            'vec' => array_reduce($v[1], fn (bool $any, array $item) => $any || self::live($item), false),
            default => false,
        };
    }

    /**
     * @param  Val  $v
     */
    public static function truthy(array $v): bool
    {
        return match ($v[0]) {
            'bool' => (bool) $v[1],
            'f' => abs((float) $v[2]) > 0,
            'str' => $v[1] !== '',
            'vec' => $v[1] !== [],
            'range' => true,
            default => false,
        };
    }

    /** @param  Val  $v */
    public static function kind(array $v): string
    {
        return match ($v[0]) {
            'f' => 'a number',
            'vec' => 'a list',
            'range' => 'a range',
            'str' => 'words',
            'bool' => 'true or false',
            default => 'nothing (undef)',
        };
    }

    /**
     * @param  Val  $a
     * @return Val
     */
    public static function neg(array $a): array
    {
        if ($a[0] === 'vec') {
            return ['vec', array_map(self::neg(...), $a[1])];
        }

        if (! $a[3]) {
            return self::number(-$a[2]);
        }

        // -(-a) is a
        if (isset($a[6])) {
            return $a[6];
        }

        if (isset($a[7])) {
            return self::scaled($a[7][0], -$a[7][1]);
        }

        return ['f', '-'.self::wrap($a, 4), -$a[2], true, 3, null, $a];
    }

    /**
     * @param  Val  $a
     * @return Val
     */
    public static function half(array $a): array
    {
        return self::bin('/', $a, self::number(2));
    }

    /**
     * @param  Val  $a
     * @return Val
     */
    public static function twice(array $a): array
    {
        return self::bin('*', self::number(2), $a);
    }

    /**
     * @param  Val  $a
     * @return Val
     */
    public static function times(float $k, array $a): array
    {
        return self::bin('*', self::number($k), $a);
    }

    /**
     * Two values joined by + - * / or ^, a list item by item; worked out to
     * a number when neither depends on a size.
     *
     * @param  Val  $a
     * @param  Val  $b
     * @return Val
     */
    public static function bin(string $op, array $a, array $b): array
    {
        if ($a[0] === 'vec' || $b[0] === 'vec') {
            return self::listed($op, $a, $b);
        }

        if ($a[0] !== 'f' || $b[0] !== 'f') {
            throw new Failed('it can\'t '.self::verb($op).' '.self::kind($a).' and '.self::kind($b), 1);
        }

        $x = (float) $a[2];
        $y = (float) $b[2];
        $value = match ($op) {
            '+' => $x + $y,
            '-' => $x - $y,
            '*' => $x * $y,
            '/' => $y == 0 ? throw new Failed('it divides by nothing', 1) : $x / $y,
            '^' => $x ** $y,
            default => throw new Failed("there is no {$op} in a design's formulas", 1),
        };

        if (! $a[3] && ! $b[3]) {
            return self::number($value);
        }

        // 0 + b is b, 0 - b is -b
        if ($op === '+' && ! $a[3] && $x == 0) {
            return $b;
        }

        if ($op === '-' && ! $a[3] && $x == 0) {
            return self::neg($b);
        }

        // a + -b is a - b, a - -b a + b, and a - a nothing
        if (($op === '+' || $op === '-') && isset($b[6])) {
            return self::bin($op === '+' ? '-' : '+', $a, $b[6]);
        }

        if ($op === '-' && $a[1] === $b[1]) {
            return self::number(0);
        }

        // Multiples of one name: -s / 2 + s / 2 is nothing, w / 2 - w / 4 is w / 4
        if (($op === '+' || $op === '-') && isset($a[7], $b[7]) && $a[7][0][1] === $b[7][0][1]) {
            return self::scaled($a[7][0], $a[7][1] + ($op === '+' ? 1 : -1) * $b[7][1]);
        }

        if ($op === '*' && ! $a[3] && isset($b[7])) {
            return self::scaled($b[7][0], $x * $b[7][1]);
        }

        if ($op === '*' && ! $b[3] && isset($a[7])) {
            return self::scaled($a[7][0], $y * $a[7][1]);
        }

        if ($op === '/' && ! $b[3] && isset($a[7])) {
            return self::scaled($a[7][0], $a[7][1] / $y);
        }

        // -a + a is nothing too
        if ($op === '+' && isset($a[6]) && $a[6][1] === $b[1]) {
            return self::number(0);
        }

        // -1 * a is -a
        if ($op === '*' && (! $a[3] && $x == -1 || ! $b[3] && $y == -1)) {
            return self::neg(! $a[3] && $x == -1 ? $b : $a);
        }

        // What needs no writing: a + 0, a * 1, a / 1, 0 * a
        if (($op === '+' || $op === '-') && ! $b[3] && $y == 0) {
            return $a;
        }

        if ($op === '+' && ! $a[3] && $x == 0) {
            return $b;
        }

        if (($op === '*' || $op === '/') && ! $b[3] && $y == 1) {
            return $a;
        }

        if ($op === '*' && ! $a[3] && $x == 1) {
            return $b;
        }

        if ($op === '*' && ((! $a[3] && $x == 0) || (! $b[3] && $y == 0))) {
            return self::number(0);
        }

        // A number added to a formula joins the number on its end: d / 2 - 4 + 4 is d / 2
        if (($op === '+' || $op === '-') && ! $b[3]) {
            return self::ended($a, $op === '+' ? $y : -$y);
        }

        if ($op === '+' && ! $a[3]) {
            return self::ended($b, $x);
        }

        $binding = match ($op) {
            '+', '-' => 1,
            '*', '/' => 2,
            default => 4,
        };
        $left = $op === '^' ? self::wrap($a, 5) : self::wrap($a, $binding);
        $right = in_array($op, ['-', '/', '^'], true) ? self::wrap($b, $binding + 1) : self::wrap($b, $binding);

        return ['f', "{$left} {$op} {$right}", $value, true, $binding];
    }

    /**
     * A call of one of the design's functions: worked out when nothing in it
     * depends on a size.
     *
     * @param  list<Val>  $args
     * @return Val
     */
    public static function call(string $name, array $args, float $value): array
    {
        $live = array_reduce($args, fn (bool $any, array $a) => $any || self::live($a), false);

        if (! $live) {
            return self::number($value);
        }

        return ['f', $name.'('.implode(', ', array_map(fn (array $a) => self::text($a), $args)).')', $value, true, 5];
    }

    /**
     * A formula with a number on its end, the one it had joined in: a value
     * keeps what it was before its number (its sixth item) to start again from.
     *
     * @param  Val  $a
     * @return Val
     */
    private static function ended(array $a, float $more): array
    {
        [$base, $had] = $a[5] ?? [$a, 0.0];
        $c = $had + $more;

        if (abs($c) < 1e-12) {
            return $base;
        }

        $value = (float) $base[2] + $c;
        $joined = $c > 0 ? self::wrap($base, 1).' + '.self::format($c) : self::wrap($base, 1).' - '.self::format(-$c);

        return ['f', $joined, $value, true, 1, [$base, $c]];
    }

    /**
     * k times a name, written as a person would: w, -w, w / 2, 2 * w.
     *
     * @param  Val  $name
     * @return Val
     */
    private static function scaled(array $name, float $k): array
    {
        if (abs($k) < 1e-12) {
            return self::number(0);
        }

        $value = (float) $name[2] * $k;
        $atom = self::wrap($name, 2);
        $over = 1 / abs($k);
        $text = match (true) {
            abs($k - 1) < 1e-12 => $name[1],
            abs($k + 1) < 1e-12 => '-'.self::wrap($name, 4),
            abs($over - round($over)) < 1e-9 => ($k < 0 ? '-' : '').$atom.' / '.self::format(round($over)),
            default => self::format($k).' * '.$atom,
        };
        $binding = abs($k - 1) < 1e-12 ? $name[4] : (abs($k + 1) < 1e-12 ? 3 : 2);
        $made = ['f', $text, $value, true, $binding, null, null, [$name, $k]];

        // A negative multiple is the negative of its positive one, for a - b
        if ($k < 0) {
            $made[6] = self::scaled($name, -$k);
        }

        return $made;
    }

    /**
     * A formula of its own making, already written.
     *
     * @return Val
     */
    public static function written(string $formula, float $value, bool $live, int $binding): array
    {
        return $live ? ['f', $formula, $value, true, $binding] : self::number($value);
    }

    /**
     * A formula as part of another binding this tightly: in brackets when it holds looser.
     *
     * @param  Val  $a
     */
    public static function wrap(array $a, int $binding): string
    {
        $text = self::text($a);

        return $a[4] < $binding ? "({$text})" : $text;
    }

    /**
     * @param  Val  $a
     * @param  Val  $b
     * @return Val
     */
    private static function listed(string $op, array $a, array $b): array
    {
        if ($a[0] === 'vec' && $b[0] === 'vec') {
            if (! in_array($op, ['+', '-'], true)) {
                throw new Failed('it can\'t '.self::verb($op).' two lists', 1);
            }

            $items = [];

            foreach ($a[1] as $i => $item) {
                $items[] = self::bin($op, $item, $b[1][$i] ?? self::number(0));
            }

            return ['vec', $items];
        }

        if ($a[0] === 'vec' && in_array($op, ['*', '/'], true)) {
            return ['vec', array_map(fn (array $item) => self::bin($op, $item, $b), $a[1])];
        }

        if ($b[0] === 'vec' && $op === '*') {
            return ['vec', array_map(fn (array $item) => self::bin($op, $a, $item), $b[1])];
        }

        throw new Failed('it can\'t '.self::verb($op).' '.self::kind($a).' and '.self::kind($b), 1);
    }

    private static function verb(string $op): string
    {
        return match ($op) {
            '+' => 'add',
            '-' => 'take away',
            '*' => 'multiply',
            '/' => 'divide',
            default => 'raise to a power',
        };
    }
}
