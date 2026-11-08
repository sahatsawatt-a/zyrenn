// A design as it is written: sizes, then one named part to a line, each
// added to what is above it or (hole) cut from it.
//
//     // A case for a sensor board
//     let wall = 2 from 1 to 4
//     let w = 60 from 30 to 150
//     case: box w, 40, 25 round 3
//     inside: hole box w - 2 * wall, 40 - 2 * wall, 25 at 0, 0, wall
//     usb: hole box 12, 10, 6 at 0, -20, 5
//     post: cylinder 5, 6 hole 2.5 at 0, 0, wall repeat 2 every w - 16 along x
//     board: component 7n08wwyz3o at 0, 0, 6 ghost
//
// A component is another design, used whole by its ref_id -- or one of the
// system's own, by its name, "component system:aa_cell": built once as it
// is saved and placed like any part. "ghost" leaves a part out of the solid
// (and the file it is printed from) and draws it see-through, to see that a
// case fits round what goes in it. "wrap" bends a part round the design's
// upright middle line (x 0, y 0), at its own distance from it: a mark made
// flat in front of a cylinder lies on its round side.
//     plus_mark: text "+" size 4 depth 0.1 at 0, -7.2, 40 turn 90, 0, 0 wrap
//
// A tube is a round wire or rod along a smooth curve through its points,
// x, y, z each; a coil one wound round its upright middle line, its
// diameter across the outside, its height, how many turns -- and, for one
// that narrows as it rises, its diameter at the top:
//     lead: tube 0, 0, 0; 0, 0, 4; 3, 0, 6 thick 0.5
//     spring: coil 6, 10, 5 thick 0.6
//     cone_spring: coil 6.6, 2.6, 4 thick 0.5 top 4
//
// Read by hand, like a plot's formulas: nothing written is ever run as code.
// App\Support\Design\DesignText reads the same lines for MCP, and both are
// tested on tests/fixtures/designs.json.
import { compile } from '@/features/notes/plot/expression';
import type { RobotText } from './robot';
import {
    BASES,
    ROBOT_LINE,
    emptyRobot,
    readRobotLine,
    robotProblems,
} from './robot';

export type Axis = 'x' | 'y' | 'z';

export const SHAPES = [
    'box',
    'cylinder',
    'cone',
    'sphere',
    'prism',
    'revolve',
    'tube',
    'coil',
    'text',
    'component',
] as const;
export type ShapeName = (typeof SHAPES)[number];
/** The shapes a part is drawn as, not another design used whole. */
export type BasicShape = Exclude<ShapeName, 'component'>;

// A colour, #rrggbb -- and two more digits, #rrggbbaa, for how solid it is:
// an LED's clear epoxy, with what is inside it seen through
export const COLOUR = /^#[0-9a-f]{6}([0-9a-f]{2})?$/i;
const COLOUR_IS =
    'a colour is written as #rrggbb, or #rrggbbaa to see through it';

/** How a design is named in another: its ref_id, or a system design's name. */
export const DESIGN_REF = /^([a-z0-9]{10}|system:[a-z0-9_]+)$/;

/** What each shape takes, in order, before its options. */
export const SHAPE_ARGS: Record<ShapeName, string[]> = {
    box: ['width', 'depth', 'height'],
    cylinder: ['diameter', 'height'],
    cone: ['bottom diameter', 'top diameter', 'height'],
    sphere: ['diameter'],
    prism: [],
    revolve: [],
    tube: [],
    coil: ['diameter', 'height', 'turns'],
    text: [],
    component: [],
};

/** The options each shape may be given, by word. */
export const SHAPE_OPTIONS: Record<ShapeName, string[]> = {
    box: ['round'],
    cylinder: ['hole', 'sides'],
    cone: ['sides'],
    sphere: [],
    prism: ['height'],
    revolve: ['sides'],
    tube: ['thick', 'sides'],
    coil: ['thick', 'top', 'sides'],
    text: ['size', 'depth'],
    // A design used whole, sized: "with d = 4, length = 20" sets its own
    // lets, each kept inside its slider's range
    component: ['with'],
};

/**
 * Words a size can't be called, since a line reads by them. A shape's
 * options (round, sides, size, depth, height, thick, top) can name sizes: right after
 * the option's own word, one is its value ("size size").
 */
export const KEYWORDS = [
    'let',
    'from',
    'to',
    'step',
    'hole',
    'at',
    'turn',
    'repeat',
    'every',
    'along',
    'mirror',
    'ghost',
    'wrap',
    ...SHAPES,
];

/** Every word a line may be cut at, a shape's options too: for colouring. */
export const WORDS = [
    ...KEYWORDS,
    'round',
    'sides',
    'size',
    'depth',
    'height',
    'thick',
    'top',
];

/** Lines that set something for the whole design rather than add a part. */
export const SETTINGS = ['units', 'color'] as const;

/** What a design may be measured in, each as millimetres: a part, a room, a house. */
export const UNITS = { mm: 1, cm: 10, m: 1000 } as const;
export type Unit = keyof typeof UNITS;

export type SizeLine = {
    line: number;
    name: string;
    value: string;
    from: string | null;
    to: string | null;
    step: string | null;
};

export type PartLine = {
    line: number;
    name: string;
    hole: boolean;
    shape: ShapeName;
    /** Its sizes in order, each a formula as written. */
    args: string[];
    options: Record<string, string>;
    /** A text's words. */
    text: string | null;
    /**
     * A prism's corners, or a revolve's outline, each [x, y] as written; a
     * tube's points, each [x, y, z].
     */
    points: string[][];
    at: [string, string, string] | null;
    turn: [string, string, string] | null;
    repeat: { count: string; every: string; along: Axis }[];
    mirror: Axis[];
    /** Its own colour, "#rrggbb" -- "#rrggbbaa" to see through it; null for the design's. */
    color: string | null;
    /** A component's design, by ref_id. */
    ref: string | null;
    /** Drawn see-through, and left out of the solid. */
    ghost: boolean;
    /** Bent round the design's upright middle line, at its own distance from it. */
    wrap: boolean;
};

export type Problem = { line: number; message: string };

export type DesignText = {
    sizes: SizeLine[];
    parts: PartLine[];
    settings: { units: Unit; color: string | null };
    problems: Problem[];
    /** Its joints, sensors and moves, when it moves as a robot (robot.ts). */
    robot: RobotText;
};

/** What a part may be called, and a size. */
export const NAME = /^[A-Za-z_][A-Za-z0-9_-]*$/;
export const SIZE_NAME = /^[A-Za-z_][A-Za-z0-9_]*$/;
const AXES = ['x', 'y', 'z'];

/** The line without its comment: "//" to the end, outside quotes. */
export const uncommented = (line: string): string => {
    let quoted = false;

    for (let i = 0; i < line.length; i++) {
        if (line[i] === '"') {
            quoted = !quoted;
        } else if (!quoted && line.startsWith('//', i)) {
            return line.slice(0, i);
        }
    }

    return line;
};

/**
 * The line cut where one of `words` stands on its own, outside brackets and
 * quotes: [[null, "before"], ["at", "..."], ...].
 */
export const clauses = (
    text: string,
    words: string[],
    /** Words that take no value, so the word after them is a word. */
    flags: string[] = [],
): [string | null, string][] => {
    const found: [string | null, string][] = [];
    let depth = 0;
    let quoted = false;
    let word: string | null = null;
    let start = 0;

    for (let i = 0; i < text.length; i++) {
        const c = text[i];

        if (c === '"') {
            quoted = !quoted;
        } else if (!quoted && c === '(') {
            depth++;
        } else if (!quoted && c === ')') {
            depth--;
        } else if (
            !quoted &&
            depth === 0 &&
            /[A-Za-z]/.test(c) &&
            (i === 0 || /[\s,;]/.test(text[i - 1]))
        ) {
            const next = /^[A-Za-z]+/.exec(text.slice(i))?.[0] ?? '';
            const after = text[i + next.length];

            // Straight after another word, it is that word's value
            const valued =
                word === null ||
                flags.includes(word) ||
                text.slice(start, i).trim() !== '';

            if (
                valued &&
                words.includes(next) &&
                (after === undefined || /\s/.test(after))
            ) {
                found.push([word, text.slice(start, i).trim()]);
                word = next;
                start = i + next.length;
                i += next.length - 1;
            }
        }
    }

    found.push([word, text.slice(start).trim()]);

    return found;
};

/** A list split at commas outside brackets: "min(a, b), 2" is two. */
export const list = (text: string, by = ','): string[] => {
    const items: string[] = [];
    let depth = 0;
    let start = 0;

    for (let i = 0; i < text.length; i++) {
        if (text[i] === '(') {
            depth++;
        } else if (text[i] === ')') {
            depth--;
        } else if (text[i] === by && depth === 0) {
            items.push(text.slice(start, i).trim());
            start = i + 1;
        }
    }

    items.push(text.slice(start).trim());

    return items.length === 1 && items[0] === '' ? [] : items;
};

/**
 * A component's sizes as said after "with": [name, formula] each, or null
 * when they aren't "name = formula" apart by commas.
 */
export const withSizes = (text: string): [string, string][] | null => {
    const sized = list(text).map((each) =>
        /^([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.+)$/.exec(each),
    );

    return sized.length && sized.every(Boolean)
        ? sized.map((each) => [each![1], each![2].trim()])
        : null;
};

/** What is wrong with a formula as written, or null: for the builder's fields too. */
export const formulaProblem = (
    text: string,
    known: Set<string>,
): string | null => {
    if (text === '') {
        return 'a number is missing';
    }

    try {
        const unknown = compile(text).names.find((name) => !known.has(name));

        return unknown === undefined
            ? null
            : `"${unknown}" is not a size of this design (sizes are made with let)`;
    } catch (error) {
        return (error as Error).message;
    }
};

/** Read a design's text. What can't be read is said, by line, in problems. */
export function parseDesign(source: string): DesignText {
    const design: DesignText = {
        sizes: [],
        parts: [],
        settings: { units: 'mm', color: null },
        problems: [],
        robot: emptyRobot(),
    };
    const known = new Set<string>();
    const names = new Set<string>();

    source.split('\n').forEach((raw, index) => {
        const line = index + 1;
        const text = uncommented(raw).trim();
        const problem = (message: string) =>
            design.problems.push({ line, message });
        const check = (formula: string, what: string) => {
            const wrong = formulaProblem(formula, known);

            if (wrong) {
                problem(`${what}: ${wrong}`);
            }
        };

        if (text === '') {
            return;
        }

        // let NAME = VALUE [from A to B] [step S]
        if (/^let\s/.test(text)) {
            const match = /^let\s+([^=\s]+)\s*=\s*(.*)$/.exec(text);

            if (!match) {
                problem('a size is written "let name = value"');

                return;
            }

            const [, name, rest] = match;

            if (!SIZE_NAME.test(name) || KEYWORDS.includes(name)) {
                problem(`"${name}" can't name a size`);

                return;
            }

            const parts = Object.fromEntries(
                clauses(rest, ['from', 'to', 'step']).map(([word, value]) => [
                    word ?? 'value',
                    value,
                ]),
            );
            const size: SizeLine = {
                line,
                name,
                value: parts.value ?? '',
                from: parts.from ?? null,
                to: parts.to ?? null,
                step: parts.step ?? null,
            };

            check(size.value, name);

            for (const bound of ['from', 'to', 'step'] as const) {
                if (size[bound] !== null) {
                    check(size[bound], `${name}'s ${bound}`);
                }
            }

            if ((size.from === null) !== (size.to === null)) {
                problem(`${name} needs both "from" and "to" for a slider`);
            }

            if (known.has(name)) {
                problem(`${name} is made twice`);
            }

            known.add(name);
            design.sizes.push(size);

            return;
        }

        const named = /^([^:\s]+)\s*:\s*(.*)$/.exec(text);

        if (!named) {
            problem(
                'a part is written "name: shape sizes", e.g. "case: box 60, 40, 25"',
            );

            return;
        }

        const [, name, body] = named;

        // base: fixed -- what no joint carries, bolted down or free to roll.
        // Only so when it says which: a part may be called base too.
        if (name === 'base' && (BASES as readonly string[]).includes(body)) {
            design.robot.base = body as RobotText['base'];

            return;
        }

        // units: mm, color: #2563eb
        if ((SETTINGS as readonly string[]).includes(name)) {
            if (name === 'units') {
                if (Object.hasOwn(UNITS, body)) {
                    design.settings.units = body as Unit;
                } else {
                    problem('units are mm, cm or m: "units: m"');
                }
            }

            if (name === 'color') {
                if (COLOUR.test(body)) {
                    design.settings.color = body.toLowerCase();
                } else {
                    problem(COLOUR_IS);
                }
            }

            return;
        }

        if (!NAME.test(name)) {
            problem(`"${name}" can't name a part: letters, digits, - and _`);

            return;
        }

        if (names.has(name)) {
            problem(`there is already a part called ${name}`);
        }

        names.add(name);

        // A joint, a sensor or a move (robot.ts)
        if (ROBOT_LINE.test(body)) {
            readRobotLine(design.robot, line, name, body, known, problem);

            return;
        }

        const hole = /^hole\s/.test(body);
        const shaped = hole ? body.slice(5).trim() : body;
        const shape = /^[a-z]+/.exec(shaped)?.[0] ?? '';

        if (!(SHAPES as readonly string[]).includes(shape)) {
            problem(
                `${name}: "${shape || shaped}" is not a shape; one of ${SHAPES.join(', ')}`,
            );

            return;
        }

        const part: PartLine = {
            line,
            name,
            hole,
            shape: shape as ShapeName,
            args: [],
            options: {},
            text: null,
            points: [],
            at: null,
            turn: null,
            repeat: [],
            mirror: [],
            color: null,
            ref: null,
            ghost: false,
            wrap: false,
        };
        const kind = part.shape;
        const words = [
            ...SHAPE_OPTIONS[kind],
            'at',
            'turn',
            'repeat',
            'every',
            'along',
            'mirror',
            'color',
            'ghost',
            'wrap',
        ];
        const pieces = clauses(shaped.slice(shape.length), words, [
            'ghost',
            'wrap',
        ]);
        const triple = (value: string, what: string) => {
            const three = list(value);

            if (three.length !== 3) {
                problem(`${name}: "${what}" takes three numbers, x, y, z`);

                return null;
            }

            three.forEach((formula, i) =>
                check(formula, `${name}'s ${what} ${AXES[i]}`),
            );

            return three as [string, string, string];
        };

        // The shape's own sizes come first, before any word
        const [, first] = pieces[0];

        if (kind === 'text') {
            const words = /^"([^"]*)"$/.exec(first);

            if (!words || words[1].trim() === '') {
                problem(
                    `${name}: text takes its words in quotes, text "LABEL"`,
                );
            } else {
                part.text = words[1];
            }
        } else if (kind === 'component') {
            if (DESIGN_REF.test(first)) {
                part.ref = first;
            } else {
                problem(
                    `${name}: a component is another design by its ref, "component 7n08wwyz3o"`,
                );
            }
        } else if (kind === 'prism' || kind === 'revolve') {
            // A prism's corners, x, y; a revolve's outline from the side,
            // each point how far out and how high, spun round its middle
            const point =
                kind === 'prism'
                    ? 'each corner of a prism is "x, y"'
                    : 'each point of a revolve is "out, up": how far from its middle, how high';

            part.points = list(first, ';').map((at) => {
                const xy = list(at);

                if (xy.length !== 2) {
                    problem(`${name}: ${point}, points apart by ;`);
                }

                xy.forEach((formula) => check(formula, `${name}'s point`));

                return [xy[0] ?? '', xy[1] ?? ''];
            });

            if (part.points.length < 3) {
                problem(`${name}: a ${kind} needs three points at least`);
            }
        } else if (kind === 'tube') {
            // The points its middle passes through, in order
            part.points = list(first, ';').map((at) => {
                const xyz = list(at);

                if (xyz.length !== 3) {
                    problem(
                        `${name}: each point of a tube is "x, y, z", points apart by ;`,
                    );
                }

                xyz.forEach((formula) => check(formula, `${name}'s point`));

                return [xyz[0] ?? '', xyz[1] ?? '', xyz[2] ?? ''];
            });

            if (part.points.length < 2) {
                problem(`${name}: a tube needs two points at least`);
            }
        } else {
            part.args = list(first);
            const wanted = SHAPE_ARGS[kind];

            if (part.args.length !== wanted.length) {
                problem(`${name}: ${kind} takes ${wanted.join(', ')}`);
            }

            part.args.forEach((formula, i) =>
                check(formula, `${name}'s ${wanted[i] ?? 'size'}`),
            );
        }

        for (let i = 1; i < pieces.length; i++) {
            const [word, value] = pieces[i] as [string, string];

            if (word === 'with') {
                const sized = withSizes(value);

                if (!sized) {
                    problem(
                        `${name}: "with" sets its sizes by name, "with d = 4, length = 20"`,
                    );
                } else {
                    sized.forEach(([size, formula]) =>
                        check(formula, `${name}'s ${size}`),
                    );
                }

                part.options.with = value;
            } else if (SHAPE_OPTIONS[kind].includes(word)) {
                check(value, `${name}'s ${word}`);
                part.options[word] = value;
            } else if (word === 'at') {
                part.at = triple(value, 'at');
            } else if (word === 'turn') {
                part.turn = triple(value, 'turn');
            } else if (word === 'repeat') {
                const every = pieces[i + 1];
                const along = pieces[i + 2];

                if (every?.[0] !== 'every' || along?.[0] !== 'along') {
                    problem(`${name}: repeat is "repeat 4 every 10 along x"`);
                    continue;
                }

                check(value, `${name}'s repeat`);
                check(every[1], `${name}'s every`);

                if (!AXES.includes(along[1])) {
                    problem(`${name}: along x, y or z`);
                }

                part.repeat.push({
                    count: value,
                    every: every[1],
                    along: along[1] as Axis,
                });
                i += 2;
            } else if (word === 'mirror') {
                const axes = list(value).flatMap((axis) => axis.split(/\s+/));

                if (
                    axes.length === 0 ||
                    axes.some((axis) => !AXES.includes(axis))
                ) {
                    problem(`${name}: mirror x, y or z`);
                    continue;
                }

                part.mirror.push(...(axes as Axis[]));
            } else if (word === 'color') {
                if (COLOUR.test(value)) {
                    part.color = value.toLowerCase();
                } else {
                    problem(`${name}: ${COLOUR_IS}`);
                }
            } else if (word === 'ghost') {
                if (value !== '') {
                    problem(`${name}: "ghost" takes nothing after it`);
                }

                part.ghost = true;
            } else if (word === 'wrap') {
                if (value !== '') {
                    problem(`${name}: "wrap" takes nothing after it`);
                }

                part.wrap = true;
            } else {
                problem(`${name}: "${word}" has nothing to go with`);
            }
        }

        if (kind === 'prism' && part.options.height === undefined) {
            problem(`${name}: a prism needs its height, "height 3"`);
        }

        if (
            (kind === 'tube' || kind === 'coil') &&
            part.options.thick === undefined
        ) {
            problem(
                `${name}: a ${kind} needs how thick it is across, "thick 0.5"`,
            );
        }

        if (part.repeat.length > 3) {
            problem(`${name}: three repeats at most, one along each side`);
        }

        design.parts.push(part);
    });

    design.problems.push(
        ...robotProblems(
            design.robot,
            design.parts.map((part) => part.name),
        ),
    );

    return design;
}
