<?php

namespace App\Support\Design;

use App\Support\Design\OpenScad\Failed;
use App\Support\Design\OpenScad\Formula;
use App\Support\Design\OpenScad\MakesShapes;
use App\Support\Design\OpenScad\Parser;
use App\Support\Design\OpenScad\Place;
use App\Support\Design\OpenScad\ReadsValues;
use App\Support\Design\OpenScad\ReadsWords;
use App\Support\Design\OpenScad\RunsStatements;
use App\Support\Design\OpenScad\Scope;
use App\Support\Design\OpenScad\WritesDesign;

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
 * Here is the whole of it, start to end; each step is in OpenScad/: the
 * file cut into words (ReadsWords) for the Parser, its statements run
 * (RunsStatements) into shapes (MakesShapes) with their values (ReadsValues),
 * and the parts written as a design (WritesDesign).
 *
 * @phpstan-import-type Val from Formula
 *
 * @phpstan-type Problem array{line: int, message: string}
 * @phpstan-type Reach array{0: list<float>, 1: list<float>}
 * @phpstan-type Part array{line: int, reach: Reach, base: string, hole: bool, shape: string, args: list<string>, options: array<string, string>, points: list<array{0: string, 1: string}>, text: ?string, at: array{0: string, 1: string, 2: string}, turn: array{0: float, 1: float, 2: float}, color: ?string}
 */
final class OpenScad
{
    use MakesShapes;
    use ReadsValues;
    use ReadsWords;
    use RunsStatements;
    use WritesDesign;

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
}
