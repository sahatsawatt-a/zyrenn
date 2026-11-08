// A design's text worked out into numbers: each size, with whatever a slider
// set it to, then each part's shape, place and copies. What comes to nothing
// usable (a negative height, a thousand copies) is a problem on its line.
import { compile } from '@/features/notes/plot/expression';
import type { Scope } from '@/features/notes/plot/expression';
import { withSizes } from './parse';
import type { Axis, DesignText, Problem, ShapeName } from './parse';

export type Size = {
    name: string;
    line: number;
    value: number;
    /** A slider's ends and step, when it has one. */
    range: { from: number; to: number; step: number } | null;
};

export type Shape =
    | {
          kind: 'box';
          width: number;
          depth: number;
          height: number;
          round: number;
      }
    | {
          kind: 'cylinder';
          diameter: number;
          height: number;
          hole: number;
          sides: number;
      }
    | {
          kind: 'cone';
          bottom: number;
          top: number;
          height: number;
          sides: number;
      }
    | { kind: 'sphere'; diameter: number }
    | { kind: 'prism'; points: [number, number][]; height: number }
    /** An outline seen from the side, [out, up], spun round the z axis. */
    | { kind: 'revolve'; points: [number, number][]; sides: number }
    /** A round wire along a smooth curve through its points, x, y, z. */
    | {
          kind: 'tube';
          points: [number, number, number][];
          thick: number;
          sides: number;
      }
    /**
     * A wire wound round the z axis: across its outside, its height, how
     * many turns; across its outside at the top, where it narrows.
     */
    | {
          kind: 'coil';
          diameter: number;
          height: number;
          turns: number;
          thick: number;
          top: number;
          sides: number;
      }
    | { kind: 'text'; text: string; size: number; depth: number }
    /** Another design, used whole. */
    | {
          kind: 'component';
          ref: string;
          /** Its own sizes, set where it is used ("with d = 4"). */
          sized?: Record<string, number>;
      };

export type Part = {
    name: string;
    line: number;
    hole: boolean;
    shape: Shape;
    /** Where the middle of its base goes. */
    at: [number, number, number];
    /** Degrees about x, then y, then z, about the middle of its base. */
    turn: [number, number, number];
    repeat: { count: number; every: number; along: Axis }[];
    mirror: Axis[];
    /** Its own colour; null for the design's. */
    color: string | null;
    /** Drawn see-through, and left out of the solid. */
    ghost: boolean;
    /** Bent round the design's upright middle line. */
    wrap: boolean;
};

export type Worked = { sizes: Size[]; parts: Part[]; problems: Problem[] };

/** More copies than this, all told, and the design is too big to draw. */
export const MOST_COPIES = 400;

/** Sides a round thing is drawn with, unless it says. */
export const ROUND_SIDES = 0;

const value = (formula: string, scope: Scope): number =>
    compile(formula).value(scope);

/** A slider's step: a round tenth of its length, or what it says. */
const stepFor = (from: number, to: number): number => {
    const tenth = Math.abs(to - from) / 100;
    const power = 10 ** Math.floor(Math.log10(tenth || 1));

    return [1, 2, 5, 10].map((n) => n * power).find((n) => n >= tenth) ?? 1;
};

/**
 * Work out a design's sizes and parts. `set` holds what sliders have moved a
 * size to; a size given a range stays inside it.
 */
export function evaluateDesign(
    text: DesignText,
    set: Record<string, number> = {},
    // More copies than a design typed by hand may make: the app's own
    // models of parts, a breadboard's holes (features/circuits/models.ts)
    most = MOST_COPIES,
): Worked {
    const problems: Problem[] = [...text.problems];
    const broken = new Set(text.problems.map((problem) => problem.line));
    const scope: Scope = {};
    const sizes: Size[] = [];

    for (const size of text.sizes) {
        if (broken.has(size.line)) {
            scope[size.name] = 0;
            continue;
        }

        try {
            let worked = value(size.value, scope);
            let range: Size['range'] = null;

            if (size.from !== null && size.to !== null) {
                const from = value(size.from, scope);
                const to = value(size.to, scope);
                const step =
                    size.step !== null
                        ? value(size.step, scope)
                        : stepFor(from, to);
                range = {
                    from: Math.min(from, to),
                    to: Math.max(from, to),
                    step,
                };
            }

            if (
                set[size.name] !== undefined &&
                Number.isFinite(set[size.name])
            ) {
                worked = set[size.name];
            }

            if (range) {
                worked = Math.min(range.to, Math.max(range.from, worked));
            }

            scope[size.name] = worked;
            sizes.push({
                name: size.name,
                line: size.line,
                value: worked,
                range,
            });
        } catch (error) {
            problems.push({
                line: size.line,
                message: `${size.name}: ${(error as Error).message}`,
            });
            scope[size.name] = 0;
        }
    }

    const parts: Part[] = [];
    let copies = 0;

    for (const line of text.parts) {
        if (broken.has(line.line)) {
            continue;
        }

        const wrong = (message: string) =>
            problems.push({
                line: line.line,
                message: `${line.name}: ${message}`,
            });

        try {
            const n = (formula: string) => {
                const worked = value(formula, scope);

                if (!Number.isFinite(worked)) {
                    throw new Error(`"${formula}" does not come to a number`);
                }

                return worked;
            };
            const option = (word: string, otherwise: number) =>
                line.options[word] !== undefined
                    ? n(line.options[word])
                    : otherwise;
            const shape = shapeOf(line.shape, line, n, option);
            const repeat = line.repeat.map((r) => ({
                count: Math.round(n(r.count)),
                every: n(r.every),
                along: r.along,
            }));
            const at = (line.at?.map(n) ?? [0, 0, 0]) as [
                number,
                number,
                number,
            ];
            const turn = (line.turn?.map(n) ?? [0, 0, 0]) as [
                number,
                number,
                number,
            ];

            const tooSmall = sizesOf(shape).find(([, size]) => !(size > 0));

            if (tooSmall) {
                wrong(
                    `its ${tooSmall[0]} comes to ${tooSmall[1]}, and must be more than 0`,
                );
                continue;
            }

            if (shape.kind === 'cylinder' && shape.hole >= shape.diameter) {
                wrong('its hole is as wide as it is');
                continue;
            }

            const coiled = coilProblem(shape);

            if (coiled) {
                wrong(coiled);
                continue;
            }

            if (repeat.some((r) => r.count < 1)) {
                wrong('it repeats fewer than once');
                continue;
            }

            copies +=
                repeat.reduce((all, r) => all * r.count, 1) *
                2 ** line.mirror.length;

            if (copies > most) {
                wrong(`more than ${most} copies in all, too many to draw`);
                continue;
            }

            parts.push({
                name: line.name,
                line: line.line,
                hole: line.hole,
                shape,
                at,
                turn,
                repeat,
                mirror: line.mirror,
                color: line.color,
                ghost: line.ghost,
                wrap: line.wrap,
            });
        } catch (error) {
            wrong((error as Error).message);
        }
    }

    return { sizes, parts, problems: problems.sort((a, b) => a.line - b.line) };
}

function shapeOf(
    kind: ShapeName,
    line: DesignText['parts'][number],
    n: (formula: string) => number,
    option: (word: string, otherwise: number) => number,
): Shape {
    const [a = '0', b = '0', c = '0'] = line.args;

    switch (kind) {
        case 'box':
            return {
                kind,
                width: n(a),
                depth: n(b),
                height: n(c),
                round: option('round', 0),
            };
        case 'cylinder':
            return {
                kind,
                diameter: n(a),
                height: n(b),
                hole: option('hole', 0),
                sides: Math.round(option('sides', ROUND_SIDES)),
            };
        case 'cone':
            return {
                kind,
                bottom: n(a),
                top: n(b),
                height: n(c),
                sides: Math.round(option('sides', ROUND_SIDES)),
            };
        case 'sphere':
            return { kind, diameter: n(a) };
        case 'prism':
            return {
                kind,
                points: line.points.map(([x, y]) => [n(x), n(y)]),
                height: option('height', 0),
            };
        case 'revolve':
            return {
                kind,
                points: line.points.map(([x, y]) => [n(x), n(y)]),
                sides: Math.round(option('sides', ROUND_SIDES)),
            };
        case 'tube':
            return {
                kind,
                points: line.points.map(([x, y, z]) => [n(x), n(y), n(z)]),
                thick: option('thick', 0),
                sides: Math.round(option('sides', ROUND_SIDES)),
            };
        case 'coil':
            return {
                kind,
                diameter: n(a),
                height: n(b),
                turns: n(c),
                thick: option('thick', 0),
                top: option('top', n(a)),
                sides: Math.round(option('sides', ROUND_SIDES)),
            };
        case 'text':
            return {
                kind,
                text: line.text ?? '',
                size: option('size', 10),
                depth: option('depth', 1),
            };
        case 'component': {
            const sized = withSizes(line.options.with ?? '') ?? [];

            return sized.length
                ? {
                      kind,
                      ref: line.ref ?? '',
                      sized: Object.fromEntries(
                          sized.map(([size, formula]) => [size, n(formula)]),
                      ),
                  }
                : { kind, ref: line.ref ?? '' };
        }
    }
}

/** What keeps a coil's wire from lying clear of itself, or null. */
function coilProblem(shape: Shape): string | null {
    if (shape.kind !== 'coil') {
        return null;
    }

    if (shape.thick * 2 > Math.min(shape.diameter, shape.top)) {
        return 'its wire is too thick to wind that small: wider, or a thinner wire';
    }

    // From one turn to the next: up, and in or out where it narrows
    const apart = Math.hypot(
        (shape.height - shape.thick) / shape.turns,
        Math.abs(shape.diameter - shape.top) / 2 / shape.turns,
    );

    if (apart <= shape.thick) {
        return 'its turns would lie on each other: taller, fewer turns or a thinner wire';
    }

    return null;
}

/** The sizes of a shape that must be more than nothing, by name. */
function sizesOf(shape: Shape): [string, number][] {
    switch (shape.kind) {
        case 'box':
            return [
                ['width', shape.width],
                ['depth', shape.depth],
                ['height', shape.height],
            ];
        case 'cylinder':
            return [
                ['diameter', shape.diameter],
                ['height', shape.height],
            ];
        case 'cone':
            return [
                ['bottom diameter', shape.bottom],
                ['height', shape.height],
            ];
        case 'sphere':
            return [['diameter', shape.diameter]];
        case 'prism':
            return [['height', shape.height]];
        case 'revolve':
            return [];
        case 'tube':
            return [['thickness', shape.thick]];
        case 'coil':
            return [
                ['diameter', shape.diameter],
                ['height', shape.height],
                ['turns', shape.turns],
                ['thickness', shape.thick],
                ['top diameter', shape.top],
            ];
        case 'text':
            return [
                ['size', shape.size],
                ['depth', shape.depth],
            ];
        case 'component':
            return [];
    }
}
