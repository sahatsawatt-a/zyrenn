// What an item's shape is, as path segments on the board (#210): the
// outline its kind draws -- a rectangle with its corners, a pill, an
// ellipse, a polygon, the star, a library shape, a path -- leaning by its
// slant and turned by its rotation as the canvas draws it, so shapes can be
// merged, cut and turned into paths where they are.
import type { Box, Matrix, Segment } from '../pen/pathData';
import { parsePath, transformPath } from '../pen/pathData';
import { polygonPoints } from './geometry';
import type { GradientStop, Item, ItemKind } from './items';
import { PATHS, POLYGONS, hasText, isPath } from './items';

/** What a drawing tool does to chosen shapes (canvas/useShapeOps). */
export type ShapeOp =
    | 'outline'
    | 'unite'
    | 'subtract'
    | 'intersect'
    | 'exclude'
    | 'split';

/** Kinds whose own shape can be made a path: not pictures, slides or lines. */
export const OUTLINED: ItemKind[] = [
    'rect',
    'sticky',
    'pill',
    'ellipse',
    'star',
    'path',
    ...POLYGONS,
];

export const outlinable = (item: Item) =>
    OUTLINED.includes(item.kind) || (isPath(item.kind) && item.kind !== 'path');

/** How round a rectangle's corners are, as it is drawn. */
const cornerOf = (item: Item) =>
    item.radius ??
    ({ rect: 8, sticky: 4 } as Partial<Record<ItemKind, number>>)[item.kind] ??
    0;

const roundedBox = (w: number, h: number, corner: number): Segment[] => {
    const r = Math.max(0, Math.min(corner, w / 2, h / 2));

    return parsePath(
        r > 0
            ? `M${r} 0 H${w - r} A${r} ${r} 0 0 1 ${w} ${r} V${h - r} A${r} ${r} 0 0 1 ${w - r} ${h} ` +
                  `H${r} A${r} ${r} 0 0 1 0 ${h - r} V${r} A${r} ${r} 0 0 1 ${r} 0 Z`
            : `M0 0 H${w} V${h} H0 Z`,
    );
};

const polygon = (points: number[]): Segment[] => {
    const pairs: string[] = [];

    for (let at = 0; at + 1 < points.length; at += 2) {
        pairs.push(`${points[at]} ${points[at + 1]}`);
    }

    return parsePath(`M${pairs.join(' L')} Z`);
};

/** Five points round the middle, from the top, as Konva's Star draws them. */
const starOf = (w: number, h: number): Segment[] => {
    const outer = Math.min(w, h) / 2;
    const inner = Math.min(w, h) / 4;
    const points: number[] = [];

    for (let n = 0; n < 10; n++) {
        const radius = n % 2 ? inner : outer;
        const angle = (n * Math.PI) / 5 - Math.PI / 2;

        points.push(
            w / 2 + radius * Math.cos(angle),
            h / 2 + radius * Math.sin(angle),
        );
    }

    return polygon(points);
};

/** The outline in the item's own box, before it leans or turns. */
const ownOutline = (item: Item): Segment[] | null => {
    const { width: w, height: h } = item;

    if (item.kind === 'path') {
        const view = {
            x: Math.max(1, item.viewWidth ?? w),
            y: Math.max(1, item.viewHeight ?? h),
        };

        return transformPath(parsePath(item.d ?? ''), [
            w / view.x,
            0,
            0,
            h / view.y,
            0,
            0,
        ]);
    }

    if (item.kind === 'rect' || item.kind === 'sticky') {
        return roundedBox(w, h, cornerOf(item));
    }

    if (item.kind === 'pill') {
        return roundedBox(w, h, Math.min(w, h) / 2);
    }

    if (item.kind === 'ellipse') {
        return parsePath(
            `M0 ${h / 2} A${w / 2} ${h / 2} 0 1 0 ${w} ${h / 2} A${w / 2} ${h / 2} 0 1 0 0 ${h / 2} Z`,
        );
    }

    if (item.kind === 'star') {
        return starOf(w, h);
    }

    if (POLYGONS.includes(item.kind)) {
        return polygon(polygonPoints(item));
    }

    const library = PATHS[item.kind];

    return library
        ? transformPath(parsePath(library), [w / 100, 0, 0, h / 100, 0, 0])
        : null;
};

/**
 * Where the item's own box lands on the board: leaning about its middle by
 * its slant (drawing/BoardItem's `lean`), then turned about its corner by
 * its rotation, as Konva places it.
 */
export const placementOf = (item: Item): Matrix => {
    const slant = Math.max(-60, Math.min(60, item.slant ?? 0));
    const shear = Math.tan((slant * Math.PI) / 180);
    const turn = ((item.rotation ?? 0) * Math.PI) / 180;
    const [cos, sin] = [Math.cos(turn), Math.sin(turn)];

    // Turned and moved, after leaning: x' = x - shear * y + shear * h / 2
    return [
        cos,
        sin,
        -sin - cos * shear,
        cos - sin * shear,
        item.x + cos * ((shear * item.height) / 2),
        item.y + sin * ((shear * item.height) / 2),
    ];
};

/** The item's shape on the board, or null for a kind that has none to give. */
export function itemOutline(item: Item): Segment[] | null {
    if (!outlinable(item)) {
        return null;
    }

    const own = ownOutline(item);

    return own?.length ? transformPath(own, placementOf(item)) : null;
}

/** Whether an item has words to turn into shapes. */
export const worded = (item: Item) => hasText(item) && !!item.text.trim();

/** A path's line followed in small steps: the outline it draws, as points. */
const traced = (segments: Segment[]): { x: number; y: number }[] => {
    const points: { x: number; y: number }[] = [];
    let at = { x: 0, y: 0 };

    for (const s of segments) {
        if (s.type === 'Z') {
            continue;
        }

        if (s.type === 'C' || s.type === 'Q') {
            for (let i = 1; i < 12; i++) {
                const t = i / 12;
                const u = 1 - t;

                points.push(
                    s.type === 'C'
                        ? {
                              x:
                                  u ** 3 * at.x +
                                  3 * u * u * t * s.x1 +
                                  3 * u * t * t * s.x2 +
                                  t ** 3 * s.x,
                              y:
                                  u ** 3 * at.y +
                                  3 * u * u * t * s.y1 +
                                  3 * u * t * t * s.y2 +
                                  t ** 3 * s.y,
                          }
                        : {
                              x: u * u * at.x + 2 * u * t * s.x1 + t * t * s.x,
                              y: u * u * at.y + 2 * u * t * s.y1 + t * t * s.y,
                          },
                );
            }
        }

        points.push({ x: s.x, y: s.y });
        at = { x: s.x, y: s.y };
    }

    return points;
};

/** Whether a point is inside an outline (a line out from it crosses it oddly often). */
const inside = (
    point: { x: number; y: number },
    outline: { x: number; y: number }[],
) => {
    let odd = false;

    for (let i = 0, j = outline.length - 1; i < outline.length; j = i++) {
        const [a, b] = [outline[i], outline[j]];

        if (
            a.y > point.y !== b.y > point.y &&
            point.x < ((b.x - a.x) * (point.y - a.y)) / (b.y - a.y) + a.x
        ) {
            odd = !odd;
        }
    }

    return odd;
};

/** How much ground an outline covers. */
const areaOf = (outline: { x: number; y: number }[]) =>
    Math.abs(
        outline.reduce((sum, a, i) => {
            const b = outline[(i + 1) % outline.length];

            return sum + a.x * b.y - b.x * a.y;
        }, 0) / 2,
    );

/**
 * A path's separate pieces (a traced mark's boxes, the letters of a word):
 * each outline that stands on its own, with the holes cut in it -- the
 * middle of an O stays with its O, and an island in a hole is a piece of
 * its own again.
 */
export function piecesOf(segments: Segment[]): Segment[][] {
    const runs: Segment[][] = [];

    for (const s of segments) {
        if (s.type === 'M' || !runs.length) {
            runs.push([]);
        }

        runs[runs.length - 1].push(s);
    }

    const shapes = runs
        .map((run) => ({ run, outline: traced(run) }))
        .filter(({ outline }) => outline.length >= 3);

    if (shapes.length < 2) {
        return shapes.length ? [segments] : [];
    }

    const areas = shapes.map(({ outline }) => areaOf(outline));
    // The outlines each lies in: how deep it is, and so whether it is a hole
    const within = shapes.map(({ outline }, i) =>
        shapes
            .map((_, j) => j)
            .filter(
                (j) =>
                    j !== i &&
                    areas[j] > areas[i] &&
                    inside(outline[0], shapes[j].outline),
            ),
    );
    const pieces = new Map<number, Segment[]>();

    shapes.forEach(({ run }, i) => {
        if (within[i].length % 2 === 0) {
            pieces.set(i, [...run]);
        }
    });
    shapes.forEach(({ run }, i) => {
        if (within[i].length % 2 === 1) {
            // A hole is in the smallest piece round it
            const owner = within[i]
                .filter((j) => within[j].length === within[i].length - 1)
                .sort((a, b) => areas[a] - areas[b])[0];

            pieces.get(owner)?.push(...run);
        }
    });

    return [...pieces.values()];
}

/** A colour written as hex, as red, green, blue and how solid. */
const channels = (colour: string): number[] | null => {
    const hex = colour.startsWith('#') ? colour.slice(1) : '';
    const full =
        hex.length === 3 || hex.length === 4
            ? hex
                  .split('')
                  .map((digit) => digit + digit)
                  .join('')
            : hex;

    if (full.length !== 6 && full.length !== 8) {
        return null;
    }

    const values = [0, 2, 4, 6].map((at) =>
        at < full.length ? parseInt(full.slice(at, at + 2), 16) : 255,
    );

    return values.some(Number.isNaN) ? null : values;
};

/** The colour a fade has at `at`, between its stops. */
const colourAt = (stops: GradientStop[], at: number): string => {
    const after = stops.findIndex((stop) => stop.at >= at);

    if (after <= 0) {
        return stops[after === 0 ? 0 : stops.length - 1].color;
    }

    const [a, b] = [stops[after - 1], stops[after]];
    const [from, to] = [channels(a.color), channels(b.color)];

    if (!from || !to) {
        return at - a.at < b.at - at ? a.color : b.color;
    }

    const t = b.at === a.at ? 0 : (at - a.at) / (b.at - a.at);
    const mixed = from.map((value, i) =>
        Math.round(value + (to[i] - value) * t),
    );
    const hex = (mixed[3] === 255 ? mixed.slice(0, 3) : mixed)
        .map((value) => value.toString(16).padStart(2, '0'))
        .join('');

    return `#${hex}`;
};

/**
 * The part of a straight fade across `whole` that falls on `part`, as a fade
 * of its own across `part` at the same angle (drawing/paint lays one from
 * edge to edge of the box it is given): a piece taken out of a shape keeps
 * the colours it had.
 */
export function fadeSlice(
    stops: GradientStop[],
    angle: number,
    whole: Box,
    part: Box,
): GradientStop[] {
    const sorted = [...stops].sort((a, b) => a.at - b.at);
    const turn = ((angle % 360) * Math.PI) / 180;
    const [across, down] = [Math.sin(turn), -Math.cos(turn)];
    const reach = (box: Box) =>
        Math.abs(across) * box.width + Math.abs(down) * box.height;
    const long = Math.max(1e-6, reach(whole));
    // How far along the whole fade the part's own starts, and ends
    const along =
        ((part.x + part.width / 2 - (whole.x + whole.width / 2)) * across +
            (part.y + part.height / 2 - (whole.y + whole.height / 2)) * down) /
        long;
    const from = 0.5 + along - reach(part) / long / 2;
    const to = from + reach(part) / long;
    const span = Math.max(1e-6, to - from);

    return [
        { at: 0, color: colourAt(sorted, from) },
        ...sorted
            .filter((stop) => stop.at > from && stop.at < to)
            .map((stop) => ({
                at: Math.round(((stop.at - from) / span) * 1000) / 1000,
                color: stop.color,
            })),
        { at: 1, color: colourAt(sorted, to) },
    ];
}

/** A path item made of more than one piece, which can be broken apart. */
export const splittable = (item: Item) =>
    item.kind === 'path' && !!item.d && piecesOf(parsePath(item.d)).length > 1;

/** Whether what is chosen can become paths, be put together, or come apart. */
export const shapeOpsFor = (chosen: Item[]) => ({
    splittable: chosen.some(splittable),
    outlinable: chosen.some((item) => outlinable(item) || worded(item)),
    combinable:
        chosen.filter(
            (item) =>
                outlinable(item) || (item.kind === 'text' && worded(item)),
        ).length >= 2,
});
