import type { LaserOp } from './context';
import type { Contour, Outlines } from './outline';
import { pathOutlines } from './outline';

// An SVG drawn elsewhere (Inkscape, Illustrator, LightBurn, a maker site),
// read in as outlines in millimetres for the laser: its paths, rectangles,
// circles, ellipses, lines and polylines, wherever groups and shapes move,
// turn or scale them, sized by its width and height against its viewBox.
// What each is for comes from its colour, as Zyrenn's own files say it:
// red is cut, blue is scored, a black fill is engraved; anything else is cut.

type Matrix = [number, number, number, number, number, number];

const IDENTITY: Matrix = [1, 0, 0, 1, 0, 0];

/** Millimetres in one of each unit an SVG may be measured in; px at 96 dpi. */
const UNIT_MM: Record<string, number> = {
    mm: 1,
    cm: 10,
    in: 25.4,
    pt: 25.4 / 72,
    pc: 25.4 / 6,
    px: 25.4 / 96,
    '': 25.4 / 96,
};

export type Brought = { op: LaserOp; outlines: Outlines };

const times = (a: Matrix, b: Matrix): Matrix => [
    a[0] * b[0] + a[2] * b[1],
    a[1] * b[0] + a[3] * b[1],
    a[0] * b[2] + a[2] * b[3],
    a[1] * b[2] + a[3] * b[3],
    a[0] * b[4] + a[2] * b[5] + a[4],
    a[1] * b[4] + a[3] * b[5] + a[5],
];

const numbers = (text: string) =>
    (text.match(/-?\d*\.?\d+(?:e[-+]?\d+)?/gi) ?? []).map(Number);

/** A transform attribute as one matrix. */
export function transformOf(text = ''): Matrix {
    let matrix = IDENTITY;

    for (const [, name, args] of text.matchAll(/(\w+)\s*\(([^)]*)\)/g)) {
        const n = numbers(args);
        const step: Matrix =
            name === 'translate'
                ? [1, 0, 0, 1, n[0] ?? 0, n[1] ?? 0]
                : name === 'scale'
                  ? [n[0] ?? 1, 0, 0, n[1] ?? n[0] ?? 1, 0, 0]
                  : name === 'matrix' && n.length === 6
                    ? (n as Matrix)
                    : name === 'rotate'
                      ? (() => {
                            const a = ((n[0] ?? 0) * Math.PI) / 180;
                            const [cx, cy] = [n[1] ?? 0, n[2] ?? 0];
                            const turn: Matrix = [
                                Math.cos(a),
                                Math.sin(a),
                                -Math.sin(a),
                                Math.cos(a),
                                0,
                                0,
                            ];

                            return times(times([1, 0, 0, 1, cx, cy], turn), [
                                1,
                                0,
                                0,
                                1,
                                -cx,
                                -cy,
                            ]);
                        })()
                      : IDENTITY;
        matrix = times(matrix, step);
    }

    return matrix;
}

const attributes = (text: string): Record<string, string> =>
    Object.fromEntries(
        [...text.matchAll(/([\w:-]+)\s*=\s*("([^"]*)"|'([^']*)')/g)].map(
            (match) => [match[1], match[3] ?? match[4] ?? ''],
        ),
    );

/** A style's own property, or the attribute of that name. */
const styleOf = (attrs: Record<string, string>, name: string) =>
    new RegExp(`(?:^|;)\\s*${name}\\s*:\\s*([^;]+)`)
        .exec(attrs.style ?? '')?.[1]
        ?.trim() ?? attrs[name];

/** A colour as red, green and blue, 0 to 255; null for none. */
function rgbOf(colour?: string): [number, number, number] | null {
    const text = (colour ?? '').trim().toLowerCase();
    const named: Record<string, string> = {
        red: '#ff0000',
        blue: '#0000ff',
        black: '#000000',
    };
    const hex = named[text] ?? text;

    if (/^#[0-9a-f]{3}$/.test(hex)) {
        return [1, 2, 3].map((at) => parseInt(hex[at] + hex[at], 16)) as [
            number,
            number,
            number,
        ];
    }

    if (/^#[0-9a-f]{6}$/.test(hex)) {
        return [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16)) as [
            number,
            number,
            number,
        ];
    }

    const rgb = /^rgb\(([^)]*)\)$/.exec(hex);

    return rgb
        ? (numbers(rgb[1]).slice(0, 3) as [number, number, number])
        : null;
}

/** What a shape is for, by its stroke and fill. */
export function opOf(stroke?: string, fill?: string): LaserOp {
    const line = rgbOf(stroke);

    if (line) {
        const [r, g, b] = line;

        if (b > 160 && r < 100 && g < 100) {
            return 'score';
        }

        if (r > 160 && g < 100 && b < 100) {
            return 'cut';
        }
    }

    const inside = rgbOf(fill);

    // Filled dark and not outlined in a colour of its own: engraved
    return inside && Math.max(...inside) < 60 && !line ? 'engrave' : 'cut';
}

/** Each kind of shape as path data, in its own units. */
function pathOf(kind: string, a: Record<string, string>): string {
    const n = (name: string) => Number(a[name] ?? 0) || 0;

    switch (kind) {
        case 'path':
            return a.d ?? '';
        case 'rect': {
            const [x, y, w, h] = [n('x'), n('y'), n('width'), n('height')];

            return w > 0 && h > 0
                ? `M${x},${y} H${x + w} V${y + h} H${x} Z`
                : '';
        }
        case 'circle':
        case 'ellipse': {
            const rx = kind === 'circle' ? n('r') : n('rx');
            const ry = kind === 'circle' ? n('r') : n('ry');
            const [cx, cy] = [n('cx'), n('cy')];

            return rx > 0 && ry > 0
                ? `M${cx - rx},${cy} A${rx},${ry} 0 0 1 ${cx},${cy - ry} A${rx},${ry} 0 0 1 ${cx + rx},${cy} A${rx},${ry} 0 0 1 ${cx},${cy + ry} A${rx},${ry} 0 0 1 ${cx - rx},${cy} Z`
                : '';
        }
        case 'line':
            return `M${n('x1')},${n('y1')} L${n('x2')},${n('y2')}`;
        default: {
            const points = numbers(a.points ?? '');

            if (points.length < 4) {
                return '';
            }

            const pairs = points.reduce<string[]>(
                (all, value, at) =>
                    at % 2
                        ? [...all.slice(0, -1), `${all.at(-1)},${value}`]
                        : [...all, String(value)],
                [],
            );

            return `M${pairs.join(' L')}${kind === 'polygon' ? ' Z' : ''}`;
        }
    }
}

/** How big one of the drawing's own units is, in millimetres. */
function scaleOf(
    svg: Record<string, string>,
): [number, number, number, number] {
    const measure = (value?: string) => {
        const found = /^\s*([\d.]+)\s*([a-z]*)\s*$/i.exec(value ?? '');

        return found
            ? Number(found[1]) * (UNIT_MM[found[2].toLowerCase()] ?? UNIT_MM.px)
            : null;
    };
    const box = numbers(svg.viewBox ?? '');
    const width = measure(svg.width);
    const height = measure(svg.height);

    if (box.length === 4 && box[2] > 0 && box[3] > 0) {
        return [
            (width ?? box[2] * UNIT_MM.px) / box[2],
            (height ?? box[3] * UNIT_MM.px) / box[3],
            -box[0],
            -box[1],
        ];
    }

    return [UNIT_MM.px, UNIT_MM.px, 0, 0];
}

/**
 * The SVG's shapes as outlines in millimetres, by what each is for. Nothing
 * in <defs>, a clip, a mask or a pattern is drawn, and text isn't read.
 */
export function readSvg(text: string): Brought[] {
    const root = /<svg\b([^>]*)>/i.exec(text);

    if (!root) {
        throw new Error('That isn’t an SVG file.');
    }

    const [sx, sy, dx, dy] = scaleOf(attributes(root[1]));
    const toMm: Matrix = times([sx, 0, 0, sy, 0, 0], [1, 0, 0, 1, dx, dy]);
    const stack: {
        matrix: Matrix;
        stroke?: string;
        fill?: string;
        hidden: boolean;
    }[] = [{ matrix: toMm, hidden: false }];
    const found = new Map<LaserOp, Outlines>();

    for (const match of text.matchAll(/<(\/?)([\w:-]+)\b([^>]*?)(\/?)>/g)) {
        const [, closing, tag, rest, selfClosing] = match;
        const name = tag.toLowerCase().replace(/^svg:/, '');
        const top = stack[stack.length - 1];

        if (
            name === 'g' ||
            name === 'defs' ||
            name === 'clippath' ||
            name === 'mask' ||
            name === 'pattern' ||
            name === 'symbol'
        ) {
            if (closing) {
                if (stack.length > 1) {
                    stack.pop();
                }
            } else if (!selfClosing) {
                const a = attributes(rest);
                stack.push({
                    matrix: times(top.matrix, transformOf(a.transform)),
                    stroke: styleOf(a, 'stroke') ?? top.stroke,
                    fill: styleOf(a, 'fill') ?? top.fill,
                    hidden:
                        top.hidden ||
                        name !== 'g' ||
                        styleOf(a, 'display') === 'none',
                });
            }

            continue;
        }

        if (
            closing ||
            top.hidden ||
            ![
                'path',
                'rect',
                'circle',
                'ellipse',
                'line',
                'polyline',
                'polygon',
            ].includes(name)
        ) {
            continue;
        }

        const a = attributes(rest);
        const d = pathOf(name, a);

        if (!d) {
            continue;
        }

        const m = times(top.matrix, transformOf(a.transform));
        const op = opOf(
            styleOf(a, 'stroke') ?? top.stroke,
            styleOf(a, 'fill') ?? top.fill,
        );
        const place = (contour: Contour): Contour =>
            contour.map(([x, y]) => [
                m[0] * x + m[2] * y + m[4],
                m[1] * x + m[3] * y + m[5],
            ]);
        const runs = pathOutlines(d);
        const kept = found.get(op) ?? { closed: [], open: [] };
        kept.closed.push(...runs.closed.map(place));
        kept.open.push(...runs.open.map(place));
        found.set(op, kept);
    }

    return [...found].map(([op, outlines]) => ({ op, outlines }));
}
