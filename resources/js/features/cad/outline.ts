// What a board item is to a laser: closed outlines (a plate, a hole) and open
// lines (a pen stroke), as points in board units, turned as the item is.
// Curves are cut into short straight runs. Items with nothing to cut -- a
// picture, a connector, words (engraved through textOutlines instead), the
// sheet itself -- have none.
import { polygonPoints } from '@/features/boards/model/geometry';
import type { Item } from '@/features/boards/model/items';
import { shapeOf } from '@/features/boards/model/shapes';
import { parsePath } from '@/features/boards/pen/pathData';

export type Point = [number, number];
export type Contour = Point[];
export type Outlines = { closed: Contour[]; open: Contour[] };

const CURVE_STEPS = 12;
const ROUND_SIDES = 72;
const CORNER_STEPS = 8;

/** A path's segments as runs of points, split where it moves; closed or not. */
function runsOf(d: string, sx = 1, sy = 1): Outlines {
    const outlines: Outlines = { closed: [], open: [] };
    let run: Contour = [];
    let at: Point = [0, 0];
    const end = (closed: boolean) => {
        if (run.length > 1) {
            (closed ? outlines.closed : outlines.open).push(run);
        }
        run = [];
    };
    const to = (x: number, y: number) => {
        at = [x, y];
        run.push([x * sx, y * sy]);
    };

    for (const segment of parsePath(d)) {
        if (segment.type === 'M') {
            end(false);
            to(segment.x, segment.y);
        } else if (segment.type === 'L') {
            to(segment.x, segment.y);
        } else if (segment.type === 'Q') {
            const [x0, y0] = at;

            for (let i = 1; i <= CURVE_STEPS; i++) {
                const t = i / CURVE_STEPS;
                const u = 1 - t;
                to(
                    u * u * x0 + 2 * u * t * segment.x1 + t * t * segment.x,
                    u * u * y0 + 2 * u * t * segment.y1 + t * t * segment.y,
                );
            }
        } else if (segment.type === 'C') {
            const [x0, y0] = at;

            for (let i = 1; i <= CURVE_STEPS; i++) {
                const t = i / CURVE_STEPS;
                const u = 1 - t;
                to(
                    u ** 3 * x0 +
                        3 * u * u * t * segment.x1 +
                        3 * u * t * t * segment.x2 +
                        t ** 3 * segment.x,
                    u ** 3 * y0 +
                        3 * u * u * t * segment.y1 +
                        3 * u * t * t * segment.y2 +
                        t ** 3 * segment.y,
                );
            }
        } else {
            // Z: back to where the run began, closed
            const first = run[0];
            end(true);
            if (first) {
                at = [first[0] / sx, first[1] / sy];
                run = [];
            }
        }
    }

    end(false);

    return outlines;
}

/** Path data as outlines: its curves as points, closed or not. */
export const pathOutlines = (d: string) => runsOf(d);

/** A box with its corners rounded by `radius`. */
function roundedBox(width: number, height: number, radius: number): Contour {
    const r = Math.max(0, Math.min(radius, width / 2, height / 2));

    if (r === 0) {
        return [
            [0, 0],
            [width, 0],
            [width, height],
            [0, height],
        ];
    }

    const corners: [number, number, number][] = [
        [width - r, r, -90],
        [width - r, height - r, 0],
        [r, height - r, 90],
        [r, r, 180],
    ];

    return corners.flatMap(([cx, cy, from]) =>
        Array.from({ length: CORNER_STEPS + 1 }, (_, i) => {
            const angle = ((from + (90 * i) / CORNER_STEPS) * Math.PI) / 180;

            return [
                cx + r * Math.cos(angle),
                cy + r * Math.sin(angle),
            ] as Point;
        }),
    );
}

/** An item's outlines in its own box, before it is turned and placed. */
export function ownOutlines(item: Item): Outlines {
    const { width: w, height: h } = item;
    const none: Outlines = { closed: [], open: [] };

    if (item.hidden) {
        return none;
    }

    switch (item.kind) {
        case 'rect':
            // A CAD drawing's boxes are square-cornered unless given a radius
            return { closed: [roundedBox(w, h, item.radius ?? 0)], open: [] };
        case 'pill':
            return { closed: [roundedBox(w, h, Math.min(w, h) / 2)], open: [] };
        case 'ellipse':
            return {
                closed: [
                    Array.from({ length: ROUND_SIDES }, (_, i) => {
                        const angle = (2 * Math.PI * i) / ROUND_SIDES;

                        return [
                            w / 2 + (w / 2) * Math.cos(angle),
                            h / 2 + (h / 2) * Math.sin(angle),
                        ] as Point;
                    }),
                ],
                open: [],
            };
        case 'star': {
            // As the board draws it: five points round the middle, the inner
            // ones half as far out
            const outer = Math.min(w, h) / 2;

            return {
                closed: [
                    Array.from({ length: 10 }, (_, i) => {
                        const radius = i % 2 ? outer / 2 : outer;
                        const angle = -Math.PI / 2 + (Math.PI * i) / 5;

                        return [
                            w / 2 + radius * Math.cos(angle),
                            h / 2 + radius * Math.sin(angle),
                        ] as Point;
                    }),
                ],
                open: [],
            };
        }
        case 'triangle':
        case 'diamond':
        case 'hexagon': {
            const flat = polygonPoints(item);
            const contour: Contour = [];

            for (let i = 0; i < flat.length; i += 2) {
                contour.push([flat[i], flat[i + 1]]);
            }

            return { closed: [contour], open: [] };
        }
        case 'path':
            return runsOf(
                item.d ?? '',
                w / Math.max(1, item.viewWidth ?? w),
                h / Math.max(1, item.viewHeight ?? h),
            );
        case 'draw': {
            const line: Contour = [];

            for (let i = 0; i + 1 < item.points.length; i += 2) {
                line.push([item.points[i], item.points[i + 1]]);
            }

            return { closed: [], open: line.length > 1 ? [line] : [] };
        }
        default: {
            // A library shape: its outline is drawn in a 100 by 100 box
            const shape = shapeOf(item.kind);

            return shape && !shape.noFill
                ? runsOf(shape.path, w / 100, h / 100)
                : none;
        }
    }
}

/** A point of an item's own box, where it is on the board. */
export const placer = (item: Item) => {
    const angle = ((item.rotation ?? 0) * Math.PI) / 180;
    const [cos, sin] = [Math.cos(angle), Math.sin(angle)];

    return ([x, y]: Point): Point => [
        item.x + x * cos - y * sin,
        item.y + x * sin + y * cos,
    ];
};

/** An item's outlines where it is on the board, turned as it is. */
export function outlinesOf(item: Item): Outlines {
    const own = ownOutlines(item);
    const place = placer(item);

    return {
        closed: own.closed.map((contour) => contour.map(place)),
        open: own.open.map((contour) => contour.map(place)),
    };
}

/** Twice the area a contour encloses: above 0 one way round, below the other. */
export const signedArea = (contour: Contour) =>
    contour.reduce((sum, [x, y], i) => {
        const [nx, ny] = contour[(i + 1) % contour.length];

        return sum + x * ny - nx * y;
    }, 0);

/** The box round some contours. */
export function boundsOfContours(contours: Contour[]) {
    const points = contours.flat();
    const xs = points.map((p) => p[0]);
    const ys = points.map((p) => p[1]);

    return points.length
        ? {
              x: Math.min(...xs),
              y: Math.min(...ys),
              width: Math.max(...xs) - Math.min(...xs),
              height: Math.max(...ys) - Math.min(...ys),
          }
        : { x: 0, y: 0, width: 0, height: 0 };
}

/** Contours as path data, each closed: "M x y L … Z". */
export const pathOf = (contours: Contour[], digits = 2) =>
    contours
        .map(
            (contour) =>
                `M${contour
                    .map(
                        ([x, y]) => `${x.toFixed(digits)} ${y.toFixed(digits)}`,
                    )
                    .join(' L')} Z`,
        )
        .join(' ');
