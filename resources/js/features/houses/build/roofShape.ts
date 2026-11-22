// A roof's shape worked out on the plan: the way a footprint runs, the
// rectangles that cover it, the points a pitched roof over each is the hull
// of, and a curved roof's texture laid along its curve.
import { BufferAttribute } from 'three';
import type { BufferGeometry } from 'three';
import { inside } from '@/features/floorplans/geometry';
import type { Polygon } from '@/features/floorplans/geometry';
import type {
    PlanSettings,
    Point,
    RoofKind,
} from '@/features/floorplans/model';
import { RAD } from './solids';

export type Rect = { x0: number; x1: number; y0: number; y1: number };

/**
 * The way most of a footprint's edges run, degrees within a right angle:
 * edges at right angles count as the same way.
 */
export function mainAngle(polygons: Polygon[]): number {
    let sx = 0;
    let sy = 0;

    for (const polygon of polygons) {
        for (let i = 0; i < polygon.length; i++) {
            const p = polygon[i];
            const q = polygon[(i + 1) % polygon.length];
            const long = Math.hypot(q.x - p.x, q.y - p.y);
            const a = Math.atan2(q.y - p.y, q.x - p.x) * 4;
            sx += long * Math.cos(a);
            sy += long * Math.sin(a);
        }
    }

    const angle = Math.atan2(sy, sx) / 4 / RAD;

    return Math.abs(angle) < 0.01 ? 0 : angle;
}

export const turn = (p: Point, degrees: number): Point => {
    const c = Math.cos(degrees * RAD);
    const s = Math.sin(degrees * RAD);

    return { x: p.x * c - p.y * s, y: p.x * s + p.y * c };
};

/** Whether every edge runs along x or along y (to within a centimetre). */
export const squareCornered = (polygons: Polygon[]) =>
    polygons.every((polygon) =>
        polygon.every((p, i) => {
            const q = polygon[(i + 1) % polygon.length];

            return Math.abs(q.x - p.x) < 1 || Math.abs(q.y - p.y) < 1;
        }),
    );

/** Values within `near` of each other made one. */
const levels = (values: number[], near = 1): number[] =>
    [...values]
        .sort((a, b) => a - b)
        .filter((v, i, all) => i === 0 || v - all[i - 1] > near);

/**
 * A square-cornered footprint covered with rectangles, each as large as it
 * can be: an L takes two that overlap at its corner, a T two, a U three. A
 * roof over each, all of the same pitch, joined, has its valleys where they
 * meet.
 */
export function coverWithRectangles(polygons: Polygon[]): Rect[] {
    const xs = levels(polygons.flatMap((polygon) => polygon.map((p) => p.x)));
    const ys = levels(polygons.flatMap((polygon) => polygon.map((p) => p.y)));
    const columns = xs.length - 1;
    const rows = ys.length - 1;

    if (columns < 1 || rows < 1) {
        return [];
    }

    const filled = (c: number, r: number) =>
        polygons.some((polygon) =>
            inside(
                { x: (xs[c] + xs[c + 1]) / 2, y: (ys[r] + ys[r + 1]) / 2 },
                polygon,
            ),
        );
    const cells = Array.from({ length: rows }, (_, r) =>
        Array.from({ length: columns }, (__, c) => filled(c, r)),
    );
    const rowFull = (r: number, c0: number, c1: number) => {
        for (let c = c0; c <= c1; c++) {
            if (!cells[r][c]) {
                return false;
            }
        }

        return true;
    };
    // Every rectangle of filled cells that can't grow any way
    const candidates: { r0: number; r1: number; c0: number; c1: number }[] = [];

    for (let r0 = 0; r0 < rows; r0++) {
        const all = Array.from({ length: columns }, () => true);

        for (let r1 = r0; r1 < rows; r1++) {
            for (let c = 0; c < columns; c++) {
                all[c] = all[c] && cells[r1][c];
            }

            for (let c = 0; c < columns; c++) {
                if (!all[c] || (c > 0 && all[c - 1])) {
                    continue;
                }

                let c1 = c;

                while (c1 + 1 < columns && all[c1 + 1]) {
                    c1++;
                }

                const up = r0 > 0 && rowFull(r0 - 1, c, c1);
                const down = r1 + 1 < rows && rowFull(r1 + 1, c, c1);

                if (!up && !down) {
                    candidates.push({ r0, r1, c0: c, c1 });
                }
            }
        }
    }

    // As few as cover every cell: the one covering most still uncovered first
    const covered = cells.map((row) => row.map((cell) => !cell));
    const chosen: Rect[] = [];
    const size = (k: (typeof candidates)[number]) =>
        (xs[k.c1 + 1] - xs[k.c0]) * (ys[k.r1 + 1] - ys[k.r0]);
    const gain = (k: (typeof candidates)[number]) => {
        let sum = 0;

        for (let r = k.r0; r <= k.r1; r++) {
            for (let c = k.c0; c <= k.c1; c++) {
                if (!covered[r][c]) {
                    sum += (xs[c + 1] - xs[c]) * (ys[r + 1] - ys[r]);
                }
            }
        }

        return sum;
    };

    while (covered.some((row) => row.some((cell) => !cell))) {
        let best = candidates[0];
        let most = -1;

        for (const k of candidates) {
            const g = gain(k);

            if (g > most || (g === most && size(k) > size(best))) {
                best = k;
                most = g;
            }
        }

        if (!best || most <= 0) {
            break;
        }

        for (let r = best.r0; r <= best.r1; r++) {
            for (let c = best.c0; c <= best.c1; c++) {
                covered[r][c] = true;
            }
        }

        chosen.push({
            x0: xs[best.c0],
            x1: xs[best.c1 + 1],
            y0: ys[best.r0],
            y1: ys[best.r1 + 1],
        });
    }

    return chosen;
}

/**
 * The points a pitched roof over one rectangle is the hull of: its eaves at
 * `base` (and again `lift` higher, for its covering's thickness) and its
 * ridge, or a lean-to's high edge.
 */
export function roofPoints(
    rect: Rect,
    base: number,
    lift: number,
    slope: number,
    kind: Exclude<RoofKind, 'flat' | 'none'>,
    alongWay: PlanSettings['roof']['along'],
): [number, number, number][] {
    const { x0, x1, y0, y1 } = rect;
    const w = x1 - x0;
    const d = y1 - y0;
    // The ridge runs along x when the slopes fall along y
    const ridgeAlongX =
        kind === 'hip' || alongWay === 'auto' ? w >= d : alongWay === 'y';
    const points: [number, number, number][] = [];

    for (const z of lift > 0 ? [base, base + lift] : [base]) {
        points.push([x0, y0, z], [x1, y0, z], [x1, y1, z], [x0, y1, z]);
    }

    if (kind === 'shed') {
        // High along its top edge on the plan (or its left), falling across
        if (ridgeAlongX) {
            const high = base + d * slope + lift;
            points.push([x0, y0, high], [x1, y0, high]);
        } else {
            const high = base + w * slope + lift;
            points.push([x0, y0, high], [x0, y1, high]);
        }

        return points;
    }

    const hip = kind === 'hip';

    if (ridgeAlongX) {
        const high = base + (d / 2) * slope + lift;
        const inset = hip ? Math.min(d / 2, w / 2) : 0;
        const y = (y0 + y1) / 2;
        points.push([x0 + inset, y, high], [x1 - inset, y, high]);
    } else {
        const high = base + (w / 2) * slope + lift;
        const inset = hip ? Math.min(w / 2, d / 2) : 0;
        const x = (x0 + x1) / 2;
        points.push([x, y0 + inset, high], [x, y1 - inset, high]);
    }

    return points;
}

/**
 * Texture coordinates for a curved roof, in metres from above: along its
 * ridge (the longer way, unless said) and across it, so a sheet's ribs run
 * down the curve on every part of it.
 */
export function curvedUv(
    geometry: BufferGeometry,
    along: PlanSettings['roof']['along'],
): void {
    geometry.computeBoundingBox();
    const box = geometry.boundingBox;
    const position = geometry.getAttribute('position');

    if (!box || !position) {
        return;
    }

    const ridgeAlongX =
        along === 'auto'
            ? box.max.x - box.min.x >= box.max.z - box.min.z
            : along === 'y';
    const uv = new Float32Array(position.count * 2);

    for (let k = 0; k < position.count; k++) {
        const x = position.getX(k);
        const z = position.getZ(k);
        uv[k * 2] = ridgeAlongX ? x : z;
        uv[k * 2 + 1] = ridgeAlongX ? z : x;
    }

    geometry.setAttribute('uv', new BufferAttribute(uv, 2));
}

export const boundsOf = (polygons: Polygon[]): Rect => {
    const xs = polygons.flatMap((polygon) => polygon.map((p) => p.x));
    const ys = polygons.flatMap((polygon) => polygon.map((p) => p.y));

    return {
        x0: Math.min(...xs),
        x1: Math.max(...xs),
        y0: Math.min(...ys),
        y1: Math.max(...ys),
    };
};
