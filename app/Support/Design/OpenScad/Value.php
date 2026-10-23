<?php

namespace App\Support\Design\OpenScad;

use App\Support\Design\OpenScad;

/**
 * An OpenSCAD expression's value (see Formula): a formula of the design's
 * sizes where it can be one, worked out where it can't -- a test, a % or an
 * atan2 has no formula in a design, so one that depends on a size is taken
 * as it is now, and said so.
 *
 * OpenSCAD's sin and cos take degrees, a design's radians: sin(a) is written
 * sin(a * pi / 180), and asin(x) asin(x) * 180 / pi.
 *
 * @phpstan-import-type Val from Formula
 */
final class Value
{
    private const SAME = ['sqrt', 'abs', 'floor', 'ceil', 'round', 'sign', 'exp', 'ln'];

    public function __construct(private OpenScad $reader, private Scope $scope, private int $line) {}

    /**
     * @param  array<string, mixed>  $e
     * @return Val
     */
    public function of(array $e): array
    {
        return match ($e['e']) {
            'num' => Formula::number($e['v']),
            'str' => ['str', $e['v']],
            'bool' => ['bool', $e['v']],
            'undef' => ['undef', null],
            'id' => $this->named($e['name']),
            'vec' => ['vec', array_map(fn (array $item) => $this->of($item), $e['items'])],
            'range' => ['range', [
                (float) Formula::number_of($this->of($e['from'])),
                $e['step'] === null ? 1.0 : (float) Formula::number_of($this->of($e['step'])),
                (float) Formula::number_of($this->of($e['to'])),
            ]],
            'un' => $this->unary($e['op'], $this->of($e['a'])),
            'bin' => $this->binary($e['op'], $e['a'], $e['b']),
            'tern' => $this->fixed($this->of($e['c']), 'the ?: here was decided') ? $this->of($e['a']) : $this->of($e['b']),
            'index' => $this->item($this->of($e['a']), $this->of($e['i'])),
            'member' => $this->item($this->of($e['a']), Formula::number(match ($e['m']) {
                'x' => 0, 'y' => 1, 'z' => 2,
                default => throw new Failed("a list has no .{$e['m']}", $this->line),
            })),
            'let' => (new self($this->reader, $this->bound($e['assigns']), $this->line))->of($e['body']),
            'call' => $this->called($e['name'], $e['args']),
            default => throw new Failed('a value of a kind a design can\'t read', $this->line),
        };
    }

    /**
     * @return Val
     */
    private function named(string $name): array
    {
        $value = $this->scope->get($name);

        if ($value !== null) {
            return $value;
        }

        return match ($name) {
            '$fn', '$fa', '$fs', '$t' => Formula::number(0),
            '$preview' => ['bool', false],
            default => throw new Failed("nothing is called {$name}", $this->line),
        };
    }

    /**
     * @param  Val  $a
     * @return Val
     */
    private function unary(string $op, array $a): array
    {
        return match ($op) {
            '-' => Formula::neg($a),
            '+' => $a,
            default => ['bool', ! $this->fixed($a, 'the ! here was decided')],
        };
    }

    /**
     * @param  array<string, mixed>  $a
     * @param  array<string, mixed>  $b
     * @return Val
     */
    private function binary(string $op, array $a, array $b): array
    {
        // && and || look at the second only when the first leaves it open
        if ($op === '&&' || $op === '||') {
            $left = $this->fixed($this->of($a), "the {$op} here was decided");

            if ($op === '&&' ? ! $left : $left) {
                return ['bool', $left];
            }

            return ['bool', $this->fixed($this->of($b), "the {$op} here was decided")];
        }

        $x = $this->of($a);
        $y = $this->of($b);

        if (in_array($op, ['+', '-', '*', '/', '^'], true)) {
            return Formula::bin($op, $x, $y);
        }

        if ($op === '%') {
            $this->noteIfLive([$x, $y], 'the % here was worked out with the sizes as they are');
            $d = Formula::number_of($y);

            return Formula::number($d == 0 ? NAN : fmod(Formula::number_of($x), $d));
        }

        $this->noteIfLive([$x, $y], 'the test here was decided with the sizes as they are; moving a slider won\'t change it');

        if ($x[0] === 'str' || $y[0] === 'str') {
            return ['bool', match ($op) {
                '==' => $x == $y,
                '!=' => $x != $y,
                default => throw new Failed('words can only be compared with == and !=', $this->line),
            }];
        }

        $p = Formula::number_of($x);
        $q = Formula::number_of($y);

        return ['bool', match ($op) {
            '==' => abs($p - $q) < 1e-9,
            '!=' => abs($p - $q) >= 1e-9,
            '<' => $p < $q,
            '<=' => $p <= $q,
            '>' => $p > $q,
            '>=' => $p >= $q,
            default => throw new Failed("there is no {$op} to compare with", $this->line),
        }];
    }

    /**
     * @param  Val  $list
     * @param  Val  $index
     * @return Val
     */
    private function item(array $list, array $index): array
    {
        $i = (int) round(Formula::number_of($index));

        return match ($list[0]) {
            'vec' => $list[1][$i] ?? ['undef', null],
            'str' => ['str', mb_substr($list[1], $i, 1)],
            'range' => Formula::number($list[1][0] + $i * $list[1][1]),
            default => throw new Failed(Formula::kind($list).' has no items to take', $this->line),
        };
    }

    /**
     * A function: OpenSCAD's own, or one the file makes.
     *
     * @param  list<array{0: ?string, 1: mixed}>  $given
     * @return Val
     */
    private function called(string $name, array $given): array
    {
        $args = [];
        $place = 0;

        foreach ($given as [$key, $expression]) {
            $value = $this->of($expression);

            if ($key === null) {
                $args[$place++] = $value;
            } else {
                $args[$key] = $value;
            }
        }

        $made = $this->reader->functionNamed($name);

        if ($made !== null) {
            $this->reader->deeper($this->line);

            try {
                $scope = $this->reader->bind($made['params'], $args, $made['scope']->inner(), $this->line);

                return (new self($this->reader, $scope, $this->line))->of($made['body']);
            } finally {
                $this->reader->shallower();
            }
        }

        $first = $args[0] ?? throw new Failed("{$name}() needs something to work on", $this->line);

        if (in_array($name, ['sin', 'cos', 'tan'], true)) {
            $radians = (float) Formula::number_of($first) * M_PI / 180;
            $value = match ($name) {
                'sin' => sin($radians),
                'cos' => cos($radians),
                default => tan($radians),
            };

            return Formula::written("{$name}(".Formula::wrap($first, 2).' * pi / 180)', $value, Formula::live($first), 5);
        }

        if (in_array($name, ['asin', 'acos', 'atan'], true)) {
            $x = (float) Formula::number_of($first);
            $value = rad2deg(match ($name) {
                'asin' => asin($x),
                'acos' => acos($x),
                default => atan($x),
            });

            return Formula::written("{$name}(".Formula::text($first).') * 180 / pi', $value, Formula::live($first), 2);
        }

        if (in_array($name, self::SAME, true)) {
            $x = (float) Formula::number_of($first);
            $value = match ($name) {
                'sqrt' => sqrt($x),
                'abs' => abs($x),
                'floor' => floor($x),
                'ceil' => ceil($x),
                'round' => round($x),
                'sign' => $x <=> 0,
                'exp' => exp($x),
                default => log($x),
            };

            return Formula::call($name, [$first], (float) $value);
        }

        return match ($name) {
            'log' => count($args) > 1
                ? $this->worked([$first, $args[1]], log(Formula::number_of($args[1]), Formula::number_of($first)), 'log of a base')
                : Formula::call('log', [$first], log10(Formula::number_of($first))),
            'pow' => Formula::bin('^', $first, $args[1] ?? Formula::number(1)),
            'min', 'max' => $this->most($name, $args),
            'norm' => $this->norm($first),
            'len' => Formula::number(match ($first[0]) {
                'vec' => count($first[1]),
                'str' => mb_strlen($first[1]),
                default => throw new Failed('len() takes a list or words', $this->line),
            }),
            'atan2' => $this->worked([$first, $args[1] ?? Formula::number(1)], rad2deg(atan2(Formula::number_of($first), Formula::number_of($args[1] ?? Formula::number(1)))), 'atan2'),
            'concat' => ['vec', array_merge(...array_map(fn (array $v) => $v[0] === 'vec' ? $v[1] : [$v], array_values($args)))],
            'str' => ['str', implode('', array_map(fn (array $v) => match ($v[0]) {
                'str' => $v[1],
                'f' => Formula::format((float) $v[2]),
                'bool' => $v[1] ? 'true' : 'false',
                default => '',
            }, array_values($args)))],
            default => throw new Failed("{$name}() isn't something a design can work out", $this->line),
        };
    }

    /**
     * min or max of numbers, or of a list of them.
     *
     * @param  array<int|string, Val>  $args
     * @return Val
     */
    private function most(string $name, array $args): array
    {
        $items = count($args) === 1 && $args[0][0] === 'vec' ? $args[0][1] : array_values($args);

        if ($items === [] || count($items) > 8) {
            throw new Failed("{$name}() takes between one and eight numbers in a design", $this->line);
        }

        $values = array_map(fn (array $v) => (float) Formula::number_of($v), $items);
        $most = $name === 'min' ? INF : -INF;

        foreach ($values as $v) {
            $most = $name === 'min' ? min($most, $v) : max($most, $v);
        }

        return Formula::call($name, array_values($items), $most);
    }

    /**
     * @param  Val  $v
     * @return Val
     */
    private function norm(array $v): array
    {
        if ($v[0] !== 'vec') {
            throw new Failed('norm() takes a list', $this->line);
        }

        $sum = Formula::number(0);

        foreach ($v[1] as $item) {
            $sum = Formula::bin('+', $sum, Formula::bin('^', $item, Formula::number(2)));
        }

        return Formula::call('sqrt', [$sum], sqrt((float) Formula::number_of($sum)));
    }

    /**
     * What has no formula in a design, worked out as it is now.
     *
     * @param  list<Val>  $from
     * @return Val
     */
    private function worked(array $from, float $value, string $what): array
    {
        $this->noteIfLive($from, "the {$what} here was worked out with the sizes as they are");

        return Formula::number($value);
    }

    /**
     * @param  Val  $test
     */
    private function fixed(array $test, string $what): bool
    {
        $this->noteIfLive([$test], "{$what} with the sizes as they are; moving a slider won't change it");

        return Formula::truthy($test);
    }

    /** @param  list<Val>   $values */
    private function noteIfLive(array $values, string $what): void
    {
        foreach ($values as $v) {
            if (Formula::live($v)) {
                $this->reader->note("Line {$this->line}: {$what}");

                return;
            }
        }
    }

    /** @param  list<array{0: string, 1: mixed}>  $assigns */
    private function bound(array $assigns): Scope
    {
        $inner = $this->scope->inner();

        foreach ($assigns as [$name, $expression]) {
            $inner->set($name, (new self($this->reader, $inner, $this->line))->of($expression));
        }

        return $inner;
    }
}
