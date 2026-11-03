<?php

namespace App\Support\Exercise;

use App\Support\Formula\Callables;
use App\Support\Formula\Evaluator;
use App\Support\Formula\FormulaError;
use App\Support\Formula\Scope;
use Closure;

/**
 * What a question's formulas may use besides the formula engine's own
 * functions: pi and e, roots, logarithms and trigonometry, in radians (sin) or
 * degrees (sind). Kept here rather than in Formula\Functions, which tables and
 * notes share.
 */
final class Maths implements Callables, Scope
{
    /** What each takes, for a message and for the help an editor shows. */
    public const SIGNATURES = [
        'sqrt' => 'sqrt(number)',
        'exp' => 'exp(number)',
        'ln' => 'ln(number)',
        'log' => 'log(number, base), base 10 unless given',
        'sin' => 'sin(radians)',
        'cos' => 'cos(radians)',
        'tan' => 'tan(radians)',
        'asin' => 'asin(number), in radians',
        'acos' => 'acos(number), in radians',
        'atan' => 'atan(number), in radians',
        'sind' => 'sind(degrees)',
        'cosd' => 'cosd(degrees)',
        'tand' => 'tand(degrees)',
        'asind' => 'asind(number), in degrees',
        'acosd' => 'acosd(number), in degrees',
        'atand' => 'atand(number), in degrees',
        'radians' => 'radians(degrees)',
        'degrees' => 'degrees(radians)',
        'gcd' => 'gcd(a, b)',
        'lcm' => 'lcm(a, b)',
        'fact' => 'fact(n)',
        'comb' => 'comb(n, k)',
        'perm' => 'perm(n, k)',
    ];

    public function lookup(string $name): mixed
    {
        return match (mb_strtolower($name)) {
            'pi' => M_PI,
            'e' => M_E,
            default => throw new FormulaError("Nothing is called \"{$name}\"."),
        };
    }

    public function callable(string $name): ?Closure
    {
        if (! isset(self::SIGNATURES[$name])) {
            return null;
        }

        return function (array $args) use ($name): float {
            $numbers = array_values(array_map(Evaluator::number(...), $args));
            $wanted = in_array($name, ['gcd', 'lcm', 'comb', 'perm'], true) ? [2] : ($name === 'log' ? [1, 2] : [1]);

            if (! in_array(count($numbers), $wanted, true)) {
                throw new FormulaError('It is '.self::SIGNATURES[$name].'.');
            }

            $answer = self::work($name, $numbers);

            if (is_nan($answer) || is_infinite($answer)) {
                throw new FormulaError(self::SIGNATURES[$name].' has no answer for '.implode(', ', array_map(Evaluator::numberText(...), $numbers)).'.');
            }

            return $answer;
        };
    }

    /**
     * @param  list<float>  $n
     */
    private static function work(string $name, array $n): float
    {
        return match ($name) {
            'sqrt' => sqrt($n[0]),
            'exp' => exp($n[0]),
            'ln' => self::logarithm($n[0], M_E),
            'log' => self::logarithm($n[0], $n[1] ?? 10.0),
            'sin' => sin($n[0]),
            'cos' => cos($n[0]),
            'tan' => tan($n[0]),
            'asin' => asin($n[0]),
            'acos' => acos($n[0]),
            'atan' => atan($n[0]),
            'sind' => self::exactly(sin(deg2rad($n[0]))),
            'cosd' => self::exactly(cos(deg2rad($n[0]))),
            'tand' => self::tangent($n[0]),
            'asind' => rad2deg(asin($n[0])),
            'acosd' => rad2deg(acos($n[0])),
            'atand' => rad2deg(atan($n[0])),
            'radians' => deg2rad($n[0]),
            'degrees' => rad2deg($n[0]),
            'gcd' => (float) self::greatest(self::whole($n[0]), self::whole($n[1])),
            'lcm' => self::leastMultiple(self::whole($n[0]), self::whole($n[1])),
            'fact' => self::factorial(self::whole($n[0])),
            'comb' => self::arrangements(self::whole($n[0]), self::whole($n[1])) / self::factorial(self::whole($n[1])),
            'perm' => self::arrangements(self::whole($n[0]), self::whole($n[1])),
            default => throw new FormulaError("There is no function called \"{$name}\"."),
        };
    }

    /** sind(90) is 1 and cosd(90) is 0, not 6.1e-17. */
    private static function exactly(float $number): float
    {
        return round($number, 14);
    }

    private static function tangent(float $degrees): float
    {
        if (fmod(abs($degrees), 180.0) === 90.0) {
            throw new FormulaError("tand({$degrees}) has no answer.");
        }

        return self::exactly(tan(deg2rad($degrees)));
    }

    private static function logarithm(float $number, float $base): float
    {
        if ($number <= 0 || $base <= 0 || $base == 1.0) {
            throw new FormulaError('A logarithm takes a number above 0, and a base above 0 other than 1.');
        }

        return log($number, $base);
    }

    private static function whole(float $number): int
    {
        if ($number < 0 || $number > 1_000_000_000 || $number !== floor($number)) {
            throw new FormulaError('gcd, lcm, fact, comb and perm take whole numbers, 0 or more.');
        }

        return (int) $number;
    }

    private static function greatest(int $a, int $b): int
    {
        return $b === 0 ? $a : self::greatest($b, $a % $b);
    }

    private static function leastMultiple(int $a, int $b): float
    {
        return $a === 0 || $b === 0 ? 0.0 : $a / self::greatest($a, $b) * $b;
    }

    private static function factorial(int $n): float
    {
        if ($n > 170) {
            throw new FormulaError('fact goes up to 170.');
        }

        $answer = 1.0;

        for ($i = 2; $i <= $n; $i++) {
            $answer *= $i;
        }

        return $answer;
    }

    /** n × (n − 1) × … for k of them. */
    private static function arrangements(int $n, int $k): float
    {
        if ($k > $n) {
            return 0.0;
        }

        if ($k > 170) {
            throw new FormulaError('comb and perm take k up to 170.');
        }

        $answer = 1.0;

        for ($i = 0; $i < $k; $i++) {
            $answer *= $n - $i;
        }

        return $answer;
    }
}
