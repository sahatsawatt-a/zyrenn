// An SVG read as board shapes (#209): each path, rectangle, circle, ellipse,
// line, polyline and polygon a path item -- placed and scaled where it was
// drawn, through every group's transform and the drawing's viewBox -- with
// its fill, line, see-through and fade; and each piece of text a text item.
// Styles come from attributes, inline style="" and simple .class rules in a
// <style>, as Illustrator, Inkscape and Figma write them. What a board can't
// show as a shape (masks, filters, patterns, pictures inside) is left out;
// `skipped` counts it, so the caller can offer the SVG as one picture.
import type { GradientStop, Item } from '../model/items';
import type { Matrix, Segment } from './pathData';
import { normalisePath, parsePath, transformPath } from './pathData';

export type SvgShape = Partial<Item> & { kind: 'path' | 'text' };

export type SvgShapes = {
    shapes: SvgShape[];
    /** The drawing's own size, in its units once the viewBox is applied. */
    width: number;
    height: number;
    /** Parts left out: pictures, masks, patterns, filters. */
    skipped: number;
};

const IDENTITY: Matrix = [1, 0, 0, 1, 0, 0];

/** One transform after another: `outer` applied after `inner`. */
const times = (outer: Matrix, inner: Matrix): Matrix => {
    const [a, b, c, d, e, f] = outer;
    const [A, B, C, D, E, F] = inner;

    return [
        a * A + c * B,
        b * A + d * B,
        a * C + c * D,
        b * C + d * D,
        a * E + c * F + e,
        b * E + d * F + f,
    ];
};

/** A transform="..." list read into one matrix. */
export function parseTransform(text: string | null): Matrix {
    let matrix = IDENTITY;

    for (const [, name, args] of (text ?? '').matchAll(
        /(matrix|translate|scale|rotate|skewX|skewY)\s*\(([^)]*)\)/g,
    )) {
        const n = (args.match(/-?[\d.]+(?:e-?\d+)?/gi) ?? []).map(Number);
        const radians = (degrees: number) => (degrees * Math.PI) / 180;
        let step: Matrix = IDENTITY;

        if (name === 'matrix' && n.length === 6) {
            step = n as Matrix;
        } else if (name === 'translate') {
            step = [1, 0, 0, 1, n[0] ?? 0, n[1] ?? 0];
        } else if (name === 'scale') {
            step = [n[0] ?? 1, 0, 0, n[1] ?? n[0] ?? 1, 0, 0];
        } else if (name === 'rotate') {
            const t = radians(n[0] ?? 0);
            const [cx, cy] = [n[1] ?? 0, n[2] ?? 0];
            const turn: Matrix = [
                Math.cos(t),
                Math.sin(t),
                -Math.sin(t),
                Math.cos(t),
                0,
                0,
            ];

            step = times(times([1, 0, 0, 1, cx, cy], turn), [
                1,
                0,
                0,
                1,
                -cx,
                -cy,
            ]);
        } else if (name === 'skewX') {
            step = [1, 0, Math.tan(radians(n[0] ?? 0)), 1, 0, 0];
        } else if (name === 'skewY') {
            step = [1, Math.tan(radians(n[0] ?? 0)), 0, 1, 0, 0];
        }

        matrix = times(matrix, step);
    }

    return matrix;
}

type Style = Record<string, string>;

/** What a style="a: b; c: d" says. */
const styleOf = (text: string | null): Style =>
    Object.fromEntries(
        (text ?? '')
            .split(';')
            .map((part) => part.split(':').map((side) => side.trim()))
            .filter(([name, value]) => name && value)
            .map(([name, value]) => [name.toLowerCase(), value]),
    );

/** The `.class { ... }` rules of the drawing's <style> elements. */
const classRules = (root: Element): Map<string, Style> => {
    const rules = new Map<string, Style>();

    for (const sheet of root.getElementsByTagName('style')) {
        for (const [, selectors, body] of (sheet.textContent ?? '').matchAll(
            /([^{}]+)\{([^}]*)\}/g,
        )) {
            for (const selector of selectors.split(',')) {
                const name = /^\s*\.([\w-]+)\s*$/.exec(selector)?.[1];

                if (name) {
                    rules.set(name, { ...rules.get(name), ...styleOf(body) });
                }
            }
        }
    }

    return rules;
};

/** The look properties a shape is drawn with, as they pass to its children. */
const PAINTED = [
    'fill',
    'stroke',
    'stroke-width',
    'opacity',
    'fill-opacity',
    'stroke-opacity',
    'font-size',
    'font-weight',
    'font-style',
    'text-anchor',
    'display',
    'visibility',
];

const number = (value: string | null | undefined, fallback = 0) => {
    const read = parseFloat(value ?? '');

    return Number.isFinite(read) ? read : fallback;
};

/** A colour as the board keeps one: "none" is see-through. */
const colourOf = (value: string | undefined): string | null => {
    if (!value || value === 'none' || value === 'transparent') {
        return 'transparent';
    }

    return value.startsWith('url(') ? null : value;
};

/** A shape's outline, in its own units, before any transform. */
const outlineOf = (element: Element): Segment[] | null => {
    const get = (name: string) => number(element.getAttribute(name));

    switch (element.localName) {
        case 'path':
            return parsePath(element.getAttribute('d') ?? '');
        case 'rect': {
            const [x, y, w, h] = [
                get('x'),
                get('y'),
                get('width'),
                get('height'),
            ];
            const rx = Math.min(w / 2, get('rx') || get('ry'));
            const ry = Math.min(h / 2, get('ry') || get('rx'));

            if (w <= 0 || h <= 0) {
                return null;
            }

            return parsePath(
                rx > 0
                    ? `M${x + rx} ${y} H${x + w - rx} A${rx} ${ry} 0 0 1 ${x + w} ${y + ry} V${y + h - ry} ` +
                          `A${rx} ${ry} 0 0 1 ${x + w - rx} ${y + h} H${x + rx} A${rx} ${ry} 0 0 1 ${x} ${y + h - ry} ` +
                          `V${y + ry} A${rx} ${ry} 0 0 1 ${x + rx} ${y} Z`
                    : `M${x} ${y} H${x + w} V${y + h} H${x} Z`,
            );
        }
        case 'circle':
        case 'ellipse': {
            const [cx, cy] = [get('cx'), get('cy')];
            const rx = element.localName === 'circle' ? get('r') : get('rx');
            const ry = element.localName === 'circle' ? get('r') : get('ry');

            return rx > 0 && ry > 0
                ? parsePath(
                      `M${cx - rx} ${cy} A${rx} ${ry} 0 1 0 ${cx + rx} ${cy} A${rx} ${ry} 0 1 0 ${cx - rx} ${cy} Z`,
                  )
                : null;
        }
        case 'line':
            return parsePath(
                `M${get('x1')} ${get('y1')} L${get('x2')} ${get('y2')}`,
            );
        case 'polyline':
        case 'polygon': {
            const n = (element.getAttribute('points') ?? '')
                .split(/[\s,]+/)
                .filter(Boolean)
                .map(Number);

            if (n.length < 4) {
                return null;
            }

            const points = [];

            for (let at = 0; at + 1 < n.length; at += 2) {
                points.push(`${n[at]} ${n[at + 1]}`);
            }

            return parsePath(
                `M${points.join(' L')}${element.localName === 'polygon' ? ' Z' : ''}`,
            );
        }
        default:
            return null;
    }
};

/** How much a transform makes things bigger, on average: for line widths. */
const scaleOf = ([a, b, c, d]: Matrix) => Math.sqrt(Math.abs(a * d - b * c));

/**
 * A fade the shape is filled with, as the board keeps one: its stops, the
 * angle a straight one runs at (as CSS writes it), or radial.
 */
const fadeOf = (
    root: Element,
    id: string,
): Pick<Item, 'gradientStops' | 'gradientAngle' | 'gradientType'> | null => {
    const found = root.querySelector(`[id="${CSS.escape(id)}"]`);

    if (!found || !found.localName.endsWith('Gradient')) {
        return null;
    }

    // Stops may be borrowed from another fade, by href
    let holder: Element | null = found;

    for (let hops = 0; holder && hops < 5; hops++) {
        if (holder.getElementsByTagName('stop').length) {
            break;
        }

        const href: string = (
            holder.getAttribute('href') ??
            holder.getAttribute('xlink:href') ??
            ''
        ).replace(/^#/, '');

        holder = href ? root.querySelector(`[id="${CSS.escape(href)}"]`) : null;
    }

    const stops: GradientStop[] = [
        ...(holder?.getElementsByTagName('stop') ?? []),
    ].map((stop) => {
        const style = styleOf(stop.getAttribute('style'));
        const offset = stop.getAttribute('offset') ?? '0';
        const at = offset.endsWith('%') ? number(offset) / 100 : number(offset);
        const color =
            style['stop-color'] ?? stop.getAttribute('stop-color') ?? '#000000';
        const alpha = number(
            style['stop-opacity'] ?? stop.getAttribute('stop-opacity'),
            1,
        );

        return {
            at: Math.min(1, Math.max(0, at)),
            color: alpha < 1 ? withAlpha(color, alpha) : color,
        };
    });

    if (stops.length < 2) {
        return stops.length === 1
            ? { gradientStops: [stops[0], { ...stops[0], at: 1 }] }
            : null;
    }

    if (found.localName === 'radialGradient') {
        return { gradientStops: stops, gradientType: 'radial' };
    }

    // Which way it runs, from its ends (a fraction of the box by default)
    const end = (name: string, fallback: string) =>
        number(found.getAttribute(name) ?? fallback);
    const across = end('x2', '1') - end('x1', '0');
    const down = end('y2', '0') - end('y1', '0');
    const angle = (Math.atan2(across, -down) * 180) / Math.PI;

    return {
        gradientStops: stops,
        gradientAngle: Math.round((angle + 360) % 360),
    };
};

/** A #rrggbb colour made see-through to `alpha`, as #rrggbbaa. */
const withAlpha = (color: string, alpha: number) =>
    /^#[0-9a-f]{6}$/i.test(color)
        ? `${color}${Math.round(alpha * 255)
              .toString(16)
              .padStart(2, '0')}`
        : color;

/** The drawing's size and the transform from its viewBox to that size. */
const frameOf = (root: Element) => {
    const box = (root.getAttribute('viewBox') ?? '')
        .split(/[\s,]+/)
        .map(Number);
    const hasBox =
        box.length === 4 &&
        box.every(Number.isFinite) &&
        box[2] > 0 &&
        box[3] > 0;
    const width = number(root.getAttribute('width'), hasBox ? box[2] : 300);
    const height = number(root.getAttribute('height'), hasBox ? box[3] : 150);

    if (!hasBox) {
        return { width, height, matrix: IDENTITY };
    }

    const sx = width / box[2];
    const sy = height / box[3];

    return {
        width,
        height,
        matrix: [sx, 0, 0, sy, -box[0] * sx, -box[1] * sy] as Matrix,
    };
};

let ruler: CanvasRenderingContext2D | null | undefined;

/** How wide words are written, as a board's text item writes them; null without a canvas. */
const measure = (words: string, size: number): number | null => {
    if (ruler === undefined) {
        try {
            ruler = document.createElement('canvas').getContext('2d');
        } catch {
            ruler = null;
        }
    }

    if (!ruler) {
        return null;
    }

    ruler.font = `600 ${size}px Arial`;

    return ruler.measureText(words).width;
};

/** Read an SVG's shapes, or null when it isn't an SVG that can be read. */
export function svgShapes(markup: string): SvgShapes | null {
    const doc = new DOMParser().parseFromString(markup, 'image/svg+xml');
    const root = doc.documentElement;

    if (
        root.localName !== 'svg' ||
        doc.getElementsByTagName('parsererror').length
    ) {
        return null;
    }

    const rules = classRules(root);
    const { width, height, matrix } = frameOf(root);
    const shapes: SvgShape[] = [];
    let skipped = 0;

    /** Its own look: attributes, then classes, then style="" (which wins). */
    const ownStyle = (element: Element): Style => {
        const style: Style = {};

        for (const name of PAINTED) {
            const value = element.getAttribute(name);

            if (value !== null) {
                style[name] = value;
            }
        }

        for (const name of (element.getAttribute('class') ?? '').split(/\s+/)) {
            Object.assign(style, rules.get(name));
        }

        return { ...style, ...styleOf(element.getAttribute('style')) };
    };

    const shapeOf = (element: Element, style: Style, place: Matrix) => {
        const outline = outlineOf(element);

        if (!outline?.length) {
            return;
        }

        const { d, box } = normalisePath(transformPath(outline, place));
        const closed =
            element.localName !== 'line' && element.localName !== 'polyline';
        const fillValue = closed ? (style.fill ?? '#000000') : 'none';
        const fadeId = /^url\(\s*['"]?#([^'")]+)/.exec(fillValue)?.[1];
        const fade = fadeId ? fadeOf(root, fadeId) : null;
        const fill =
            colourOf(fillValue) ?? fade?.gradientStops?.[0]?.color ?? '#000000';
        const stroke = colourOf(style.stroke) ?? '#000000';
        const lineWidth =
            stroke === 'transparent'
                ? 0
                : number(style['stroke-width'], 1) * scaleOf(place);
        const opacity = number(style.opacity, 1);
        const fillOpacity = number(style['fill-opacity'], 1);
        const strokeOpacity = number(style['stroke-opacity'], 1);

        shapes.push({
            kind: 'path',
            x: box.x,
            y: box.y,
            width: Math.max(1, box.width),
            height: Math.max(1, box.height),
            viewWidth: Math.max(1, box.width),
            viewHeight: Math.max(1, box.height),
            d,
            fill,
            stroke,
            lineWidth,
            ...fade,
            ...(opacity < 1 ? { opacity } : {}),
            ...(fillOpacity < 1 ? { fillOpacity } : {}),
            ...(strokeOpacity < 1 ? { strokeOpacity } : {}),
        });
    };

    const textOf = (element: Element, style: Style, place: Matrix) => {
        const words = (element.textContent ?? '').replace(/\s+/g, ' ').trim();

        if (!words) {
            return;
        }

        const x = number(element.getAttribute('x'));
        const y = number(element.getAttribute('y'));
        const size = number(style['font-size'], 16) * scaleOf(place);
        const [a, b, c, d, e, f] = place;
        const at = { x: a * x + c * y + e, y: b * x + d * y + f };
        // Measured as a text item draws (600 weight), with room to spare so
        // it doesn't wrap; guessed where there is no canvas to measure with
        const measured = measure(words, size);
        const wide = (measured ?? words.length * size * 0.7) * 1.1 + 4;
        const anchor = style['text-anchor'];
        const left =
            anchor === 'middle'
                ? at.x - wide / 2
                : anchor === 'end'
                  ? at.x - wide
                  : at.x;

        shapes.push({
            kind: 'text',
            // The baseline was given; a text item's box starts above it
            x: left,
            y: at.y - size * 0.85,
            width: wide,
            height: size * 1.3,
            text: words,
            fontSize: Math.round(size * 10) / 10,
            color: colourOf(style.fill) ?? '#000000',
            align:
                anchor === 'middle'
                    ? 'center'
                    : anchor === 'end'
                      ? 'right'
                      : 'left',
        });
    };

    const walk = (element: Element, inherited: Style, outer: Matrix) => {
        const style = { ...inherited, ...ownStyle(element) };

        if (style.display === 'none' || style.visibility === 'hidden') {
            return;
        }

        const place = times(
            outer,
            parseTransform(element.getAttribute('transform')),
        );

        switch (element.localName) {
            case 'svg':
            case 'g':
            case 'a':
                for (const child of element.children) {
                    walk(child, style, place);
                }

                return;
            case 'use': {
                const href = (
                    element.getAttribute('href') ??
                    element.getAttribute('xlink:href') ??
                    ''
                ).replace(/^#/, '');
                const used = href
                    ? root.querySelector(`[id="${CSS.escape(href)}"]`)
                    : null;
                const moved = times(place, [
                    1,
                    0,
                    0,
                    1,
                    number(element.getAttribute('x')),
                    number(element.getAttribute('y')),
                ]);

                if (used && used.localName === 'symbol') {
                    for (const child of used.children) {
                        walk(child, style, moved);
                    }
                } else if (used) {
                    walk(used, style, moved);
                }

                return;
            }
            case 'text':
                textOf(element, style, place);

                return;
            case 'path':
            case 'rect':
            case 'circle':
            case 'ellipse':
            case 'line':
            case 'polyline':
            case 'polygon':
                shapeOf(element, style, place);

                return;
            // Kept for <use> and fills, not drawn where they are
            case 'defs':
            case 'symbol':
            case 'style':
            case 'title':
            case 'desc':
            case 'metadata':
            case 'linearGradient':
            case 'radialGradient':
            case 'clipPath':
                return;
            default:
                skipped++;
        }
    };

    for (const child of root.children) {
        walk(child, {}, matrix);
    }

    return { shapes, width, height, skipped };
}
