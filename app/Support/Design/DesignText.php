<?php

namespace App\Support\Design;

use App\Support\Formula\Formula;
use App\Support\Formula\FormulaError;

/**
 * A design's text read as resources/js/features/designs/lang/parse.ts reads
 * it -- sizes, then one named part to a line -- so what an agent writes over
 * MCP is checked before it is kept, and its parts can be changed one line at
 * a time. Both are tested on tests/fixtures/designs.json. The numbers
 * themselves are worked out only in the page, which builds the shapes.
 *
 * @phpstan-type Size array{line: int, name: string, value: string, from: string|null, to: string|null, step: string|null}
 * @phpstan-type Part array{line: int, name: string, hole: bool, shape: string, args: list<string>, options: array<string, string>, text: string|null, points: list<list<string>>, at: list<string>|null, turn: list<string>|null, repeat: list<array{count: string, every: string, along: string}>, mirror: list<string>, color: string|null, ref: string|null, ghost: bool, wrap: bool}
 * @phpstan-type Problem array{line: int, message: string}
 *
 * @phpstan-import-type Robot from RobotText
 *
 * @phpstan-type Read array{sizes: list<Size>, parts: list<Part>, settings: array{units: string, color: string|null}, problems: list<Problem>, robot: Robot}
 */
final class DesignText
{
    public const SHAPES = ['box', 'cylinder', 'cone', 'sphere', 'prism', 'revolve', 'tube', 'coil', 'text', 'component'];

    /** How a design is named in another, used whole: its ref_id. */
    // A colour, #rrggbb -- and two more digits, #rrggbbaa, for how solid it is
    public const COLOUR = '/^#[0-9a-f]{6}([0-9a-f]{2})?$/i';

    public const COLOUR_IS = 'a colour is written as #rrggbb, or #rrggbbaa to see through it';

    // Another design by its ref_id, or one of the system's by its name
    public const DESIGN_REF = '/^([a-z0-9]{10}|system:[a-z0-9_]+)$/';

    public const SHAPE_ARGS = [
        'box' => ['width', 'depth', 'height'],
        'cylinder' => ['diameter', 'height'],
        'cone' => ['bottom diameter', 'top diameter', 'height'],
        'sphere' => ['diameter'],
        'prism' => [],
        'revolve' => [],
        'tube' => [],
        'coil' => ['diameter', 'height', 'turns'],
        'text' => [],
        'component' => [],
    ];

    public const SHAPE_OPTIONS = [
        'box' => ['round'],
        'cylinder' => ['hole', 'sides'],
        'cone' => ['sides'],
        'sphere' => [],
        'prism' => ['height'],
        'revolve' => ['sides'],
        'tube' => ['thick', 'sides'],
        'coil' => ['thick', 'top', 'sides'],
        'text' => ['size', 'depth'],
        // A design used whole, sized: "with d = 4, length = 20"
        'component' => ['with'],
    ];

    /**
     * Words a size can't be called. A shape's options (round, sides, size,
     * depth, height, thick, top) can: right after the option's own word, one is its value.
     */
    public const KEYWORDS = ['let', 'from', 'to', 'step', 'hole', 'at', 'turn', 'repeat', 'every', 'along', 'mirror', 'ghost', 'wrap', ...self::SHAPES];

    public const SETTINGS = ['units', 'color'];

    /** What a part may be called, and a joint, a sensor or a move. */
    public const NAME = '/^[A-Za-z_][A-Za-z0-9_-]*$/';

    /** What a design may be measured in, each as millimetres. */
    public const UNITS = ['mm' => 1, 'cm' => 10, 'm' => 1000];

    private const AXES = ['x', 'y', 'z'];

    /** Names every formula knows without being told: the page's constants. */
    private const CONSTANTS = ['pi', 'e'];

    /**
     * @return Read
     */
    public static function read(string $source): array
    {
        $design = ['sizes' => [], 'parts' => [], 'settings' => ['units' => 'mm', 'color' => null], 'problems' => [], 'robot' => RobotText::empty()];
        $known = [];
        $names = [];

        foreach (explode("\n", str_replace("\r\n", "\n", $source)) as $index => $raw) {
            $line = $index + 1;
            $text = trim(self::uncommented($raw));
            $problem = function (string $message) use (&$design, $line) {
                $design['problems'][] = ['line' => $line, 'message' => $message];
            };
            $check = function (string $formula, string $what) use (&$known, $problem) {
                $wrong = self::formulaProblem($formula, $known);

                if ($wrong !== null) {
                    $problem("{$what}: {$wrong}");
                }
            };

            if ($text === '') {
                continue;
            }

            // let NAME = VALUE [from A to B] [step S]
            if (preg_match('/^let\s/', $text)) {
                if (! preg_match('/^let\s+([^=\s]+)\s*=\s*(.*)$/', $text, $m)) {
                    $problem('a size is written "let name = value"');

                    continue;
                }

                [, $name, $rest] = $m;

                if (! preg_match('/^[A-Za-z_][A-Za-z0-9_]*$/', $name) || in_array($name, self::KEYWORDS, true)) {
                    $problem("\"{$name}\" can't name a size");

                    continue;
                }

                $parts = [];

                foreach (self::clauses($rest, ['from', 'to', 'step']) as [$word, $value]) {
                    $parts[$word ?? 'value'] = $value;
                }

                $size = ['line' => $line, 'name' => $name, 'value' => $parts['value'] ?? '', 'from' => $parts['from'] ?? null, 'to' => $parts['to'] ?? null, 'step' => $parts['step'] ?? null];
                $check($size['value'], $name);

                foreach (['from', 'to', 'step'] as $bound) {
                    if ($size[$bound] !== null) {
                        $check($size[$bound], "{$name}'s {$bound}");
                    }
                }

                if (($size['from'] === null) !== ($size['to'] === null)) {
                    $problem("{$name} needs both \"from\" and \"to\" for a slider");
                }

                if (isset($known[$name])) {
                    $problem("{$name} is made twice");
                }

                $known[$name] = true;
                $design['sizes'][] = $size;

                continue;
            }

            if (! preg_match('/^([^:\s]+)\s*:\s*(.*)$/', $text, $m)) {
                $problem('a part is written "name: shape sizes", e.g. "case: box 60, 40, 25"');

                continue;
            }

            [, $name, $body] = $m;

            // base: fixed -- what no joint carries, bolted down or free to
            // roll. Only so when it says which: a part may be called base too.
            if ($name === 'base' && in_array($body, RobotText::BASES, true)) {
                $design['robot']['base'] = $body;

                continue;
            }

            if (in_array($name, self::SETTINGS, true)) {
                if ($name === 'units') {
                    isset(self::UNITS[$body])
                        ? $design['settings']['units'] = $body
                        : $problem('units are mm, cm or m: "units: m"');
                }

                if ($name === 'color') {
                    preg_match(self::COLOUR, $body)
                        ? $design['settings']['color'] = strtolower($body)
                        : $problem(self::COLOUR_IS);
                }

                continue;
            }

            if (! preg_match(self::NAME, $name)) {
                $problem("\"{$name}\" can't name a part: letters, digits, - and _");

                continue;
            }

            if (isset($names[$name])) {
                $problem("there is already a part called {$name}");
            }

            $names[$name] = true;

            // A joint, a sensor or a move (RobotText)
            if (preg_match(RobotText::LINE, $body)) {
                RobotText::read($design['robot'], $line, $name, $body, $known, $problem);

                continue;
            }

            $hole = (bool) preg_match('/^hole\s/', $body);
            $shaped = $hole ? trim(substr($body, 5)) : $body;
            $shape = preg_match('/^[a-z]+/', $shaped, $s) ? $s[0] : '';

            if (! in_array($shape, self::SHAPES, true)) {
                $problem("{$name}: \"".($shape ?: $shaped).'" is not a shape; one of '.implode(', ', self::SHAPES));

                continue;
            }

            $part = ['line' => $line, 'name' => $name, 'hole' => $hole, 'shape' => $shape, 'args' => [], 'options' => [], 'text' => null, 'points' => [], 'at' => null, 'turn' => null, 'repeat' => [], 'mirror' => [], 'color' => null, 'ref' => null, 'ghost' => false, 'wrap' => false];
            $pieces = self::clauses(substr($shaped, strlen($shape)), [...self::SHAPE_OPTIONS[$shape], 'at', 'turn', 'repeat', 'every', 'along', 'mirror', 'color', 'ghost', 'wrap'], ['ghost', 'wrap']);
            $triple = function (string $value, string $what) use ($name, $problem, $check): ?array {
                $three = self::list($value);

                if (count($three) !== 3) {
                    $problem("{$name}: \"{$what}\" takes three numbers, x, y, z");

                    return null;
                }

                foreach ($three as $i => $formula) {
                    $check($formula, "{$name}'s {$what} ".self::AXES[$i]);
                }

                return $three;
            };

            $first = $pieces[0][1];

            if ($shape === 'text') {
                if (! preg_match('/^"([^"]*)"$/', $first, $words) || trim($words[1]) === '') {
                    $problem("{$name}: text takes its words in quotes, text \"LABEL\"");
                } else {
                    $part['text'] = $words[1];
                }
            } elseif ($shape === 'component') {
                preg_match(self::DESIGN_REF, $first)
                    ? $part['ref'] = $first
                    : $problem("{$name}: a component is another design by its ref, \"component 7n08wwyz3o\"");
            } elseif ($shape === 'prism' || $shape === 'revolve') {
                // A prism's corners, x, y; a revolve's outline from the side,
                // each point how far out and how high, spun round its middle
                $point = $shape === 'prism'
                    ? 'each corner of a prism is "x, y"'
                    : 'each point of a revolve is "out, up": how far from its middle, how high';

                foreach (self::list($first, ';') as $at) {
                    $xy = self::list($at);

                    if (count($xy) !== 2) {
                        $problem("{$name}: {$point}, points apart by ;");
                    }

                    foreach ($xy as $formula) {
                        $check($formula, "{$name}'s point");
                    }

                    $part['points'][] = [$xy[0] ?? '', $xy[1] ?? ''];
                }

                if (count($part['points']) < 3) {
                    $problem("{$name}: a {$shape} needs three points at least");
                }
            } elseif ($shape === 'tube') {
                // The points its middle passes through, in order
                foreach (self::list($first, ';') as $at) {
                    $xyz = self::list($at);

                    if (count($xyz) !== 3) {
                        $problem("{$name}: each point of a tube is \"x, y, z\", points apart by ;");
                    }

                    foreach ($xyz as $formula) {
                        $check($formula, "{$name}'s point");
                    }

                    $part['points'][] = [$xyz[0] ?? '', $xyz[1] ?? '', $xyz[2] ?? ''];
                }

                if (count($part['points']) < 2) {
                    $problem("{$name}: a tube needs two points at least");
                }
            } else {
                $part['args'] = self::list($first);
                $wanted = self::SHAPE_ARGS[$shape];

                if (count($part['args']) !== count($wanted)) {
                    $problem("{$name}: {$shape} takes ".implode(', ', $wanted));
                }

                foreach ($part['args'] as $i => $formula) {
                    $check($formula, "{$name}'s ".($wanted[$i] ?? 'size'));
                }
            }

            for ($i = 1; $i < count($pieces); $i++) {
                [$word, $value] = $pieces[$i];

                if ($word === 'with') {
                    $sized = self::withSizes($value);

                    if ($sized === null) {
                        $problem("{$name}: \"with\" sets its sizes by name, \"with d = 4, length = 20\"");
                    } else {
                        foreach ($sized as [$size, $formula]) {
                            $check($formula, "{$name}'s {$size}");
                        }
                    }

                    $part['options']['with'] = $value;
                } elseif (in_array($word, self::SHAPE_OPTIONS[$shape], true)) {
                    $check($value, "{$name}'s {$word}");
                    $part['options'][(string) $word] = $value;
                } elseif ($word === 'at' || $word === 'turn') {
                    $part[$word] = $triple($value, $word);
                } elseif ($word === 'repeat') {
                    $every = $pieces[$i + 1] ?? null;
                    $along = $pieces[$i + 2] ?? null;

                    if (($every[0] ?? null) !== 'every' || ($along[0] ?? null) !== 'along') {
                        $problem("{$name}: repeat is \"repeat 4 every 10 along x\"");

                        continue;
                    }

                    $check($value, "{$name}'s repeat");
                    $check($every[1], "{$name}'s every");

                    if (! in_array($along[1], self::AXES, true)) {
                        $problem("{$name}: along x, y or z");
                    }

                    $part['repeat'][] = ['count' => $value, 'every' => $every[1], 'along' => $along[1]];
                    $i += 2;
                } elseif ($word === 'mirror') {
                    $axes = array_values(array_filter(preg_split('/[\s,]+/', $value) ?: [], fn ($axis) => $axis !== ''));

                    if ($axes === [] || array_diff($axes, self::AXES) !== []) {
                        $problem("{$name}: mirror x, y or z");

                        continue;
                    }

                    array_push($part['mirror'], ...$axes);
                } elseif ($word === 'color') {
                    preg_match(self::COLOUR, $value)
                        ? $part['color'] = strtolower($value)
                        : $problem("{$name}: ".self::COLOUR_IS);
                } elseif ($word === 'ghost') {
                    if ($value !== '') {
                        $problem("{$name}: \"ghost\" takes nothing after it");
                    }

                    $part['ghost'] = true;
                } elseif ($word === 'wrap') {
                    if ($value !== '') {
                        $problem("{$name}: \"wrap\" takes nothing after it");
                    }

                    $part['wrap'] = true;
                } else {
                    $problem("{$name}: \"{$word}\" has nothing to go with");
                }
            }

            if ($shape === 'prism' && ! isset($part['options']['height'])) {
                $problem("{$name}: a prism needs its height, \"height 3\"");
            }

            if (($shape === 'tube' || $shape === 'coil') && ! isset($part['options']['thick'])) {
                $problem("{$name}: a {$shape} needs how thick it is across, \"thick 0.5\"");
            }

            if (count($part['repeat']) > 3) {
                $problem("{$name}: three repeats at most, one along each side");
            }

            $design['parts'][] = $part;
        }

        array_push($design['problems'], ...RobotText::problems($design['robot'], array_column($design['parts'], 'name')));

        return $design;
    }

    /**
     * The text with one part's line put in place of the one of that name, a
     * new part added at the end, or (null) a part taken out; and a size given
     * a new value, its slider kept.
     *
     * @param  array<string, string|null>  $parts  name => what follows "name: "
     * @param  array<string, string|int|float>  $sizes  name => its new value
     * @return array{source: string, missing: list<string>}
     */
    public static function change(string $source, array $parts = [], array $sizes = []): array
    {
        $lines = explode("\n", str_replace("\r\n", "\n", $source));
        $missing = [];

        foreach ($sizes as $name => $value) {
            $found = false;

            foreach ($lines as $at => $line) {
                if (preg_match('/^(\s*let\s+'.preg_quote($name, '/').'\s*=\s*)(.*)$/', $line, $m)) {
                    // What follows the value -- its slider, a comment -- stays
                    $old = self::clauses(self::uncommented($m[2]), ['from', 'to', 'step'])[0][1];
                    $tail = substr($m[2], (int) strpos($m[2], $old) + strlen($old));
                    $lines[$at] = $m[1].trim((string) $value).$tail;
                    $found = true;
                }
            }

            if (! $found) {
                $missing[] = (string) $name;
            }
        }

        foreach ($parts as $name => $body) {
            $found = false;

            foreach ($lines as $at => $line) {
                if (preg_match('/^\s*'.preg_quote($name, '/').'\s*:/', $line)) {
                    $found = true;

                    if ($body === null) {
                        unset($lines[$at]);
                    } else {
                        $lines[$at] = "{$name}: ".trim($body);
                    }
                }
            }

            if (! $found && $body !== null) {
                $lines[] = "{$name}: ".trim($body);
            } elseif (! $found) {
                $missing[] = (string) $name;
            }
        }

        return ['source' => implode("\n", $lines), 'missing' => $missing];
    }

    /**
     * A component's sizes as said after "with": [name, formula] each, or null
     * when they aren't "name = formula" apart by commas.
     *
     * @return list<array{string, string}>|null
     */
    public static function withSizes(string $text): ?array
    {
        $sized = [];

        foreach (self::list($text) as $each) {
            if (! preg_match('/^([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.+)$/', $each, $m)) {
                return null;
            }

            $sized[] = [$m[1], trim($m[2])];
        }

        return $sized === [] ? null : $sized;
    }

    /** The line without its comment: "//" to the end, outside quotes. */
    private static function uncommented(string $line): string
    {
        $quoted = false;

        for ($i = 0; $i < strlen($line); $i++) {
            if ($line[$i] === '"') {
                $quoted = ! $quoted;
            } elseif (! $quoted && substr($line, $i, 2) === '//') {
                return substr($line, 0, $i);
            }
        }

        return $line;
    }

    /**
     * The line cut where one of `$words` stands on its own, outside brackets
     * and quotes.
     *
     * @param  list<string>  $words
     * @param  list<string>  $flags  words that take no value, so the word after them is a word
     * @return list<array{0: string|null, 1: string}>
     */
    public static function clauses(string $text, array $words, array $flags = []): array
    {
        $found = [];
        $depth = 0;
        $quoted = false;
        $word = null;
        $start = 0;

        for ($i = 0; $i < strlen($text); $i++) {
            $c = $text[$i];

            if ($c === '"') {
                $quoted = ! $quoted;
            } elseif (! $quoted && $c === '(') {
                $depth++;
            } elseif (! $quoted && $c === ')') {
                $depth--;
            } elseif (! $quoted && $depth === 0 && ctype_alpha($c) && ($i === 0 || preg_match('/[\s,;]/', $text[$i - 1]))) {
                $next = preg_match('/^[A-Za-z]+/', substr($text, $i), $m) ? $m[0] : '';
                $after = $text[$i + strlen($next)] ?? null;

                // Straight after another word, it is that word's value
                $valued = $word === null || in_array($word, $flags, true) || trim(substr($text, $start, $i - $start)) !== '';

                if ($valued && in_array($next, $words, true) && ($after === null || ctype_space($after))) {
                    $found[] = [$word, trim(substr($text, $start, $i - $start))];
                    $word = $next;
                    $start = $i + strlen($next);
                    $i += strlen($next) - 1;
                }
            }
        }

        $found[] = [$word, trim(substr($text, $start))];

        return $found;
    }

    /**
     * A list split at commas outside brackets.
     *
     * @return list<string>
     */
    public static function list(string $text, string $by = ','): array
    {
        $items = [];
        $depth = 0;
        $start = 0;

        for ($i = 0; $i < strlen($text); $i++) {
            if ($text[$i] === '(') {
                $depth++;
            } elseif ($text[$i] === ')') {
                $depth--;
            } elseif ($text[$i] === $by && $depth === 0) {
                $items[] = trim(substr($text, $start, $i - $start));
                $start = $i + 1;
            }
        }

        $items[] = trim(substr($text, $start));

        return $items === [''] ? [] : $items;
    }

    /**
     * What is wrong with a formula, or null. The page's own reader takes
     * "4.7k" for 4700; here the letter is only passed over.
     *
     * @param  array<string, true>  $known
     */
    public static function formulaProblem(string $formula, array $known): ?string
    {
        if ($formula === '') {
            return 'a number is missing';
        }

        try {
            $names = Formula::names((string) preg_replace('/(\d)[pnuµmkMG](?![A-Za-z0-9_])/u', '$1', $formula));
        } catch (FormulaError $e) {
            return $e->getMessage();
        }

        $lower = array_change_key_case($known);

        foreach ($names as $name) {
            if (! isset($lower[$name]) && ! in_array($name, self::CONSTANTS, true)) {
                return "\"{$name}\" is not a size of this design (sizes are made with let)";
            }
        }

        return null;
    }
}
