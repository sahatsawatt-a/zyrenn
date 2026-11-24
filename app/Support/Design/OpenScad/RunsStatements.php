<?php

namespace App\Support\Design\OpenScad;

use App\Support\Design\OpenScad;

/**
 * OpenScad: the statements run -- assignments, modules and functions kept,
 * loops written out, if, let and module calls -- into parts, each group's
 * cuts kept to it.
 *
 * @phpstan-import-type Val from Formula
 * @phpstan-import-type Part from OpenScad
 */
trait RunsStatements
{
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
}
