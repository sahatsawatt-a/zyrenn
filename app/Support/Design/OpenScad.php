<?php

namespace App\Support\Design;

use App\Support\Design\OpenScad\Colours;
use App\Support\Design\OpenScad\Failed;
use App\Support\Design\OpenScad\Formula;
use App\Support\Design\OpenScad\Parser;
use App\Support\Design\OpenScad\Place;
use App\Support\Design\OpenScad\Scope;
use App\Support\Design\OpenScad\Value;

/**
 * OpenSCAD, read into a design's own text: what people find written for
 * cases and brackets, and what AI models write best, made a Zyrenn design
 * -- its variables sizes with sliders, its shapes parts to move by hand.
 *
 * The OpenSCAD these are written in is read: cube, cylinder, sphere, and
 * linear_extrude of square, circle, polygon and text; translate, rotate,
 * mirror, a scale the same every way, multmatrix of a turn, color; union
 * and difference; variables (a "// [10:100]" after one gives its slider),
 * modules and functions, for, if and let. Anything else is a problem by
 * its line -- never a part quietly left out.
 *
 * Where it lands is worked out exactly: OpenSCAD puts a cube by its corner
 * (or its middle, centred), a design by the middle of its base. A loop is
 * written out a part at a time; a cut keeps to the order a design reads in
 * (each part added to or cut from those above it), cuts first where a
 * group has them, so they don't reach the parts after.
 *
 * @phpstan-import-type Val from Formula
 *
 * @phpstan-type Problem array{line: int, message: string}
 * @phpstan-type Reach array{0: list<float>, 1: list<float>}
 * @phpstan-type Part array{line: int, reach: Reach, base: string, hole: bool, shape: string, args: list<string>, options: array<string, string>, points: list<array{0: string, 1: string}>, text: ?string, at: array{0: string, 1: string, 2: string}, turn: array{0: float, 1: float, 2: float}, color: ?string}
 */
final class OpenScad
{
    /** What a part is called when no module names it; a cut is "cut". */
    private const NAMES = ['box' => 'block', 'cylinder' => 'rod', 'cone' => 'taper', 'sphere' => 'ball', 'prism' => 'shape', 'text' => 'words'];

    /** The most parts a file may come to, its loops written out. */
    private const MOST_PARTS = 400;

    private const DEEPEST = 60;

    /** @var list<Problem> */
    private array $problems = [];

    /** @var list<string> */
    private array $notes = [];

    /** @var array<string, array{name: string, formula: string, value: float, range: ?array{0: float, 1: float, 2: ?float}}> */
    private array $sizes = [];

    /** @var array<int, array{0: float, 1: float, 2: ?float}> the "// [from:to]" after a line, by line */
    private array $ranges = [];

    private int $parts = 0;

    private int $depth = 0;

    /** @var array<string, array{params: list<array{0: string, 1: mixed}>, body: mixed, scope: Scope}> */
    private array $modules = [];

    /** @var array<string, array{params: list<array{0: string, 1: mixed}>, body: mixed, scope: Scope}> */
    private array $functions = [];

    /**
     * The design text an OpenSCAD file comes to, with what could not be read
     * (by its line in the OpenSCAD) and notes on anything read near enough.
     *
     * @return array{source: string, problems: list<Problem>, notes: list<string>}
     */
    public static function translate(string $scad): array
    {
        $me = new self;

        try {
            $tokens = $me->tokens($scad);
            $statements = (new Parser($tokens))->statements();
        } catch (Failed $e) {
            return ['source' => '', 'problems' => [['line' => $e->at, 'message' => $e->getMessage()]], 'notes' => []];
        }

        $parts = [];

        try {
            $parts = $me->run($statements, Scope::top(), Place::start(), top: true);
        } catch (Failed $e) {
            $me->problems[] = ['line' => $e->at, 'message' => $e->getMessage()];
        }

        if ($parts === [] && $me->problems === []) {
            $me->problems[] = ['line' => 1, 'message' => 'there is no shape in it to make'];
        }

        return ['source' => $me->written($parts), 'problems' => $me->problems, 'notes' => array_values(array_unique($me->notes))];
    }

    /**
     * Whether a text reads as OpenSCAD rather than a design's own: shapes
     * called with brackets and lines ended with ";".
     */
    public static function looksLike(string $text): bool
    {
        return preg_match('/\b(cube|cylinder|sphere|translate|difference|union|linear_extrude|module)\s*\(/', $text) === 1
            && str_contains($text, ';');
    }

    // --- Words --------------------------------------------------------------------------------

    /** @return list<array{0: string, 1: string, 2: int}> kind, text, line */
    private function tokens(string $scad): array
    {
        $tokens = [];
        $line = 1;
        $at = 0;
        $length = strlen($scad);

        while ($at < $length) {
            $c = $scad[$at];

            if ($c === "\n") {
                $line++;
                $at++;

                continue;
            }

            if (ctype_space($c)) {
                $at++;

                continue;
            }

            if (substr($scad, $at, 2) === '//') {
                $end = strpos($scad, "\n", $at);
                $comment = substr($scad, $at + 2, ($end === false ? $length : $end) - $at - 2);

                // The customizer's slider: "w = 60; // [30:150]" or "[30:5:150]", from, step, to
                if (preg_match('/^\s*\[\s*(-?[\d.]+)\s*:\s*(-?[\d.]+)\s*(?::\s*(-?[\d.]+)\s*)?\]/', $comment, $m)) {
                    $this->ranges[$line] = isset($m[3])
                        ? [(float) $m[1], (float) $m[3], (float) $m[2]]
                        : [(float) $m[1], (float) $m[2], null];
                }

                $at = $end === false ? $length : $end;

                continue;
            }

            if (substr($scad, $at, 2) === '/*') {
                $end = strpos($scad, '*/', $at + 2);
                $body = substr($scad, $at, ($end === false ? $length : $end + 2) - $at);
                $line += substr_count($body, "\n");
                $at = $end === false ? $length : $end + 2;

                continue;
            }

            if (preg_match('/\G(\d+\.?\d*(?:[eE][+-]?\d+)?|\.\d+(?:[eE][+-]?\d+)?)/', $scad, $m, 0, $at)) {
                $tokens[] = ['num', $m[1], $line];
                $at += strlen($m[1]);

                continue;
            }

            if (preg_match('/\G(\$?[A-Za-z_][A-Za-z0-9_]*)/', $scad, $m, 0, $at)) {
                $tokens[] = ['id', $m[1], $line];
                $at += strlen($m[1]);

                continue;
            }

            if ($c === '"') {
                $end = $at + 1;
                $text = '';

                while ($end < $length && $scad[$end] !== '"') {
                    if ($scad[$end] === '\\' && $end + 1 < $length) {
                        $end++;
                    }

                    $text .= $scad[$end];
                    $end++;
                }

                $tokens[] = ['str', $text, $line];
                $at = $end + 1;

                continue;
            }

            $two = substr($scad, $at, 2);

            if (in_array($two, ['<=', '>=', '==', '!=', '&&', '||'], true)) {
                $tokens[] = ['op', $two, $line];
                $at += 2;

                continue;
            }

            if (str_contains('+-*/%^<>!?:=()[]{},;.#', $c)) {
                $tokens[] = ['op', $c, $line];
                $at++;

                continue;
            }

            if ($c === '<' || $c === '>') {
                $tokens[] = ['op', $c, $line];
                $at++;

                continue;
            }

            throw new Failed("\"{$c}\" means nothing in OpenSCAD", $line);
        }

        $tokens[] = ['eof', '', $line];

        return $tokens;
    }

    // --- Running it ---------------------------------------------------------------------------

    /**
     * A list of statements in a scope: its assignments first, as OpenSCAD
     * takes them, then what it makes, each statement a group of its own.
     *
     * @param  list<array<string, mixed>>  $statements
     * @return list<Part>
     */
    private function run(array $statements, Scope $scope, Place $place, bool $top = false): array
    {
        foreach ($statements as $s) {
            if ($s['kind'] === 'module') {
                $this->modules[$s['name']] = ['params' => $s['params'], 'body' => $s['body'], 'scope' => $scope];
            } elseif ($s['kind'] === 'function') {
                $this->functions[$s['name']] = ['params' => $s['params'], 'body' => $s['body'], 'scope' => $scope];
            }
        }

        foreach ($statements as $s) {
            if ($s['kind'] !== 'assign') {
                continue;
            }

            $value = $this->value($s['value'], $scope, $s['line']);

            if (str_starts_with($s['name'], '$')) {
                $scope->set($s['name'], $value);

                continue;
            }

            $scope->set($s['name'], $top ? $this->sized($s['name'], $value, $s['line']) : $value);
        }

        $groups = [];

        foreach ($statements as $s) {
            if (! in_array($s['kind'], ['assign', 'module', 'function'], true)) {
                $groups[] = $this->make($s, $scope, $place);
            }
        }

        return $this->together($groups, $statements[0]['line'] ?? 1);
    }

    /**
     * Groups made side by side, one after another: a group with cuts in it
     * first, so its cuts don't reach the groups after it.
     *
     * @param  list<list<Part>>  $groups
     * @return list<Part>
     */
    private function together(array $groups, int $line): array
    {
        $cutting = array_values(array_filter($groups, fn (array $g) => self::cuts($g)));
        $plain = array_values(array_filter($groups, fn (array $g) => ! self::cuts($g)));
        $above = [];

        // A later group's cut reaching an earlier group's part, as near as their extents tell
        foreach ($cutting as $g => $group) {
            foreach ($group as $part) {
                if (! $part['hole']) {
                    continue;
                }

                foreach ($above as [$from, $solid]) {
                    if ($from !== $g && self::overlap($part['reach'], $solid['reach'])) {
                        $this->notes[] = "the cut on line {$part['line']} also cuts the part on line {$solid['line']}: in OpenSCAD it cut only its own group, but in a design a cut reaches every part above it";
                    }
                }
            }

            foreach ($group as $part) {
                if (! $part['hole']) {
                    $above[] = [$g, $part];
                }
            }
        }

        return array_merge(...$cutting, ...$plain);
    }

    /**
     * @param  array{0: list<float>, 1: list<float>}  $a
     * @param  array{0: list<float>, 1: list<float>}  $b
     */
    private static function overlap(array $a, array $b): bool
    {
        for ($i = 0; $i < 3; $i++) {
            if ($a[1][$i] <= $b[0][$i] + 1e-6 || $b[1][$i] <= $a[0][$i] + 1e-6) {
                return false;
            }
        }

        return true;
    }

    /**
     * About where a part reaches, from its sizes as they are now: its box
     * when it stands straight, the box round its whole reach when turned.
     *
     * @param  list<float>  $size  across x, y and up
     * @param  list<float>  $at
     * @return array{0: list<float>, 1: list<float>}
     */
    private static function reach(array $size, array $at, bool $turned, float $floor = 0.0): array
    {
        if ($turned) {
            $r = sqrt($size[0] ** 2 + $size[1] ** 2 + $size[2] ** 2) / 2;
            $mid = [$at[0], $at[1], $at[2] + $size[2] / 2];

            return [[$mid[0] - $r, $mid[1] - $r, $mid[2] - $r], [$mid[0] + $r, $mid[1] + $r, $mid[2] + $r]];
        }

        return [
            [$at[0] - $size[0] / 2, $at[1] - $size[1] / 2, $at[2] + $floor],
            [$at[0] + $size[0] / 2, $at[1] + $size[1] / 2, $at[2] + $floor + $size[2]],
        ];
    }

    /** @param  list<Part>  $parts */
    private static function cuts(array $parts): bool
    {
        foreach ($parts as $part) {
            if ($part['hole']) {
                return true;
            }
        }

        return false;
    }

    /**
     * What one statement makes, where it is.
     *
     * @param  array<string, mixed>  $s
     * @return list<Part>
     */
    private function make(array $s, Scope $scope, Place $place): array
    {
        if (++$this->depth > self::DEEPEST) {
            throw new Failed('it calls itself too deep to follow', $s['line']);
        }

        try {
            return match ($s['kind']) {
                'block' => $this->run($s['body'], $scope->inner(), $place),
                'for' => $this->loop($s, $scope, $place),
                'if' => $this->choose($s, $scope, $place),
                'let' => $this->run([$s['child']], $this->bound($s['assigns'], $scope, $s['line']), $place),
                'call' => $this->call($s, $scope, $place),
                default => [],
            };
        } finally {
            $this->depth--;
        }
    }

    /**
     * @param  array<string, mixed>  $s
     * @return list<Part>
     */
    private function loop(array $s, Scope $scope, Place $place): array
    {
        $runs = [$scope->inner()];

        foreach ($s['assigns'] as [$name, $over]) {
            $next = [];

            foreach ($runs as $run) {
                foreach ($this->each($this->value($over, $run, $s['line']), $s['line']) as $item) {
                    $inner = $run->inner();
                    $inner->set($name, $item);
                    $next[] = $inner;
                }
            }

            $runs = $next;
        }

        return $this->together(array_map(fn (Scope $run) => $this->run([$s['child']], $run, $place), $runs), $s['line']);
    }

    /**
     * What a for goes over: a range's numbers or a list's items.
     *
     * @param  Val  $over
     * @return list<Val>
     */
    private function each(array $over, int $line): array
    {
        if ($over[0] === 'range') {
            [$from, $step, $to] = $over[1];

            if ($step == 0 || ($to - $from) / $step > self::MOST_PARTS) {
                throw new Failed('a for loop that goes round too many times', $line);
            }

            $items = [];

            for ($v = $from; $step > 0 ? $v <= $to + 1e-9 : $v >= $to - 1e-9; $v += $step) {
                $items[] = Formula::number($v);
            }

            return $items;
        }

        if ($over[0] === 'vec') {
            return $over[1];
        }

        return [$over];
    }

    /**
     * @param  array<string, mixed>  $s
     * @return list<Part>
     */
    private function choose(array $s, Scope $scope, Place $place): array
    {
        $test = $this->value($s['test'], $scope, $s['line']);

        if (Formula::live($test)) {
            $this->notes[] = "Line {$s['line']}: the if was decided with the sizes as they are; moving a slider won't change it";
        }

        $branch = Formula::truthy($test) ? $s['then'] : $s['else'];

        return $branch === null ? [] : $this->run([$branch], $scope->inner(), $place);
    }

    /**
     * A module called: one of OpenSCAD's, or one the file makes.
     *
     * @param  array<string, mixed>  $s
     * @return list<Part>
     */
    private function call(array $s, Scope $scope, Place $place): array
    {
        $name = $s['name'];
        $line = $s['line'];

        if (in_array($s['modifier'], ['*', '%'], true)) {
            return [];
        }

        $args = $this->args($s['args'], $scope, $line);
        $children = fn (Place $at) => $this->run($s['children'], $scope->inner(), $at);

        if (isset($this->modules[$name])) {
            $module = $this->modules[$name];
            $inner = $this->parameters($module['params'], $args, $module['scope']->inner(), $line);
            $inner->children = ['statements' => $s['children'], 'scope' => $scope, 'name' => $place->name];

            return $this->run($module['body'], $inner, $place->named($name));
        }

        switch ($name) {
            case 'children':
                $from = $scope->childrenOf();

                if ($from === null) {
                    return [];
                }

                $statements = $from['statements'];

                if (($which = self::arg($args, 0, 'index')) !== null) {
                    $picked = $statements[(int) Formula::number_of($which)] ?? null;
                    $statements = $picked === null ? [] : [$picked];
                }

                return $this->run($statements, $from['scope']->inner(), $place->named($from['name']));
            case 'union':
            case 'group':
            case 'render':
                return $children($place);
            case 'difference':
                return $this->difference($s, $scope, $place);
            case 'translate':
                return $children($place->moved($this->vector(self::arg($args, 0, 'v'), $line)));
            case 'rotate':
                return $children($place->turned($this->turn($args, $line)));
            case 'mirror':
                return $children($place->turned(Place::mirror(array_map(Formula::number_of(...), $this->vector(self::arg($args, 0, 'v'), $line)))));
            case 'scale':
                return $children($place->scaled($this->scale(self::arg($args, 0, 'v'), $line)));
            case 'multmatrix':
                return $children($this->matrix(self::arg($args, 0, 'm'), $place, $line));
            case 'color':
                return $children($place->coloured(self::colour(self::arg($args, 0, 'c'), $line, $this)));
            case 'linear_extrude':
                return $this->extrude($args, $s, $scope, $place);
            case 'cube':
            case 'cylinder':
            case 'sphere':
                return [$this->solid($name, $args, $scope, $place, $line)];
            case 'square':
            case 'circle':
            case 'polygon':
            case 'text':
                if ($place->extrude === null) {
                    throw new Failed("{$name} is flat: it needs a linear_extrude round it to become a part", $line);
                }

                return [$this->flat($name, $args, $scope, $place, $line)];
            case 'echo':
            case 'assert':
                return [];
            case 'intersection':
            case 'hull':
            case 'minkowski':
            case 'offset':
            case 'rotate_extrude':
            case 'projection':
            case 'resize':
            case 'polyhedron':
            case 'import':
            case 'surface':
            case 'intersection_for':
                throw new Failed("{$name}() isn't something a Zyrenn design can make yet", $line);
            default:
                throw new Failed("there is no module called {$name}", $line);
        }
    }

    /**
     * difference(): its first part, then the rest cut from it -- each of
     * those whole, since a cut with cuts of its own can't be said in order.
     *
     * @param  array<string, mixed>  $s
     * @return list<Part>
     */
    private function difference(array $s, Scope $scope, Place $place): array
    {
        $kept = $this->childStatements($s['children']);

        if ($kept === []) {
            return [];
        }

        if (count($kept) === 1) {
            $this->notes[] = "Line {$s['line']}: this difference() has only one part in it, so nothing is cut away -- the parts to cut go after the first, each its own";
        }

        $inner = $scope->inner();
        $this->run(array_values(array_filter($s['children'], fn ($c) => $c['kind'] === 'assign')), $inner, $place);
        $first = $this->make($kept[0], $inner, $place);
        $cuts = [];

        foreach (array_slice($kept, 1) as $child) {
            $parts = $this->make($child, $inner, $place);

            if (self::cuts($parts)) {
                throw new Failed('a part cut away with cuts of its own (a difference inside what a difference takes away) is not something a design can say yet', $child['line']);
            }

            foreach ($parts as $part) {
                $part['hole'] = true;
                $part['base'] = $part['base'] === self::NAMES[$part['shape']] ? 'cut' : $part['base'];
                $cuts[] = $part;
            }
        }

        return [...$first, ...$cuts];
    }

    /**
     * @param  list<array<string, mixed>>  $statements
     * @return list<array<string, mixed>>
     */
    private function childStatements(array $statements): array
    {
        return array_values(array_filter($statements, fn ($c) => ! in_array($c['kind'], ['assign', 'module', 'function'], true)));
    }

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

    // --- Values -------------------------------------------------------------------------------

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

    // --- Writing it ---------------------------------------------------------------------------

    /** @param  list<Part>  $parts */
    private function written(array $parts): string
    {
        $lines = ['// Read from OpenSCAD'];

        foreach (array_unique($this->notes) as $note) {
            $lines[] = '// Note: '.$note;
        }

        foreach ($this->sizes as $size) {
            $range = $size['range'];
            $lines[] = "let {$size['name']} = {$size['formula']}".($range === null ? '' : ' from '.Formula::format($range[0]).' to '.Formula::format($range[1]).($range[2] === null ? '' : ' step '.Formula::format($range[2])));
        }

        $lines[] = '';
        $taken = array_fill_keys(array_keys($this->sizes), true);

        foreach ($parts as $part) {
            $base = preg_replace('/[^A-Za-z0-9_]/', '_', $part['base']) ?: 'part';
            $base = in_array($base, DesignText::KEYWORDS, true) ? $base.'_' : $base;
            $name = $base;

            for ($n = 2; isset($taken[$name]); $n++) {
                $name = "{$base}_{$n}";
            }

            $taken[$name] = true;
            $lines[] = $name.': '.self::line($part);
        }

        return implode("\n", $lines)."\n";
    }

    /** @param  Part  $part */
    private static function line(array $part): string
    {
        $words = $part['hole'] ? 'hole ' : '';
        $words .= match ($part['shape']) {
            'prism' => 'prism '.implode('; ', array_map(fn (array $p) => "{$p[0]}, {$p[1]}", $part['points'])).' height '.$part['args'][0],
            'text' => "text \"{$part['text']}\" size {$part['options']['size']} depth {$part['options']['depth']}",
            default => $part['shape'].' '.implode(', ', $part['args']),
        };

        if (isset($part['options']['sides'])) {
            $words .= ' sides '.$part['options']['sides'];
        }

        if ($part['at'] !== ['0', '0', '0']) {
            $words .= ' at '.implode(', ', $part['at']);
        }

        if ($part['turn'] !== [0.0, 0.0, 0.0]) {
            $words .= ' turn '.implode(', ', array_map(Formula::format(...), $part['turn']));
        }

        if ($part['color'] !== null) {
            $words .= ' color '.$part['color'];
        }

        return $words;
    }

    /**
     * @param  list<mixed>  $items
     * @param  callable(mixed): bool  $test
     */
    private static function all(array $items, callable $test): bool
    {
        foreach ($items as $item) {
            if (! $test($item)) {
                return false;
            }
        }

        return true;
    }
}
