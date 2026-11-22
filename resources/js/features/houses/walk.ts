// Walking through a house (#140), as plain arithmetic the view's loop calls
// each frame: a walker is a circle on the plan (plan metres) that slides
// along the walls it meets rather than stopping dead, stands on its storey's
// floor -- or on a stair, its height following the steps, crossing to the
// storey above halfway up -- and on the lawn outside.
import { inside } from '@/features/floorplans/geometry';
import type { Point } from '@/features/floorplans/model';
import type { HouseModel, Segment } from './build';

/** How wide a walker is: its radius, metres. */
export const WALKER = 0.25;

/** The point of a segment nearest `p`. */
export function nearestOn([a, b]: Segment, p: Point): Point {
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const long = dx * dx + dy * dy;
    const t = long
        ? Math.min(1, Math.max(0, ((p.x - a.x) * dx + (p.y - a.y) * dy) / long))
        : 0;

    return { x: a.x + dx * t, y: a.y + dy * t };
}

/** Whether two segments cross. */
export function crosses([a, b]: Segment, [c, d]: Segment): boolean {
    const side = (p: Point, q: Point, r: Point) =>
        (q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x);
    const d1 = side(c, d, a);
    const d2 = side(c, d, b);
    const d3 = side(a, b, c);
    const d4 = side(a, b, d);

    return d1 * d2 < 0 && d3 * d4 < 0;
}

/**
 * Where a walker at `from` heading for `to` ends up: as far as it gets,
 * sliding along whatever it touches, never nearer a wall than its radius.
 * Taken in short steps, so a quick one doesn't pass through a thin wall.
 */
export function slide(
    from: Point,
    to: Point,
    segments: Segment[],
    radius = WALKER,
): Point {
    const dx = to.x - from.x;
    const dy = to.y - from.y;
    const distance = Math.hypot(dx, dy);
    const steps = Math.max(1, Math.ceil(distance / (radius * 0.4)));
    const reach = distance + radius * 2;
    // Only walls near the way
    const near = segments.filter(([a, b]) => {
        const p = nearestOn([a, b], from);

        return Math.hypot(p.x - from.x, p.y - from.y) < reach;
    });
    let x = from.x;
    let y = from.y;

    for (let step = 0; step < steps; step++) {
        x += dx / steps;
        y += dy / steps;

        for (let pass = 0; pass < 3; pass++) {
            let pushed = false;

            for (const segment of near) {
                const q = nearestOn(segment, { x, y });
                let ex = x - q.x;
                let ey = y - q.y;
                const d = Math.hypot(ex, ey);

                if (d >= radius) {
                    continue;
                }

                if (d < 1e-9) {
                    // On the line itself: back out the way it came
                    const [a, b] = segment;
                    ex = -(b.y - a.y);
                    ey = b.x - a.x;
                    const back =
                        (from.x - x) * ex + (from.y - y) * ey < 0 ? -1 : 1;
                    const l = Math.hypot(ex, ey) || 1;
                    x += (ex / l) * back * radius;
                    y += (ey / l) * back * radius;
                } else {
                    x += (ex / d) * (radius - d);
                    y += (ey / d) * (radius - d);
                }

                pushed = true;
            }

            if (!pushed) {
                break;
            }
        }
    }

    return { x, y };
}

/**
 * What a walker on `storey` at `p` stands on: its height, metres, and the
 * storey it is on now -- a stair takes it up (or down) to the next one when
 * it is past halfway.
 */
export function floorAt(
    model: Pick<HouseModel, 'stairs' | 'storeys' | 'groundY'>,
    storey: string,
    p: Point,
): { y: number; storey: string; stair: boolean } {
    for (const stair of model.stairs) {
        if (
            (stair.storey !== storey && stair.to !== storey) ||
            !inside(p, stair.polygon)
        ) {
            continue;
        }

        const t = Math.min(
            1,
            Math.max(
                0,
                ((p.x - stair.start.x) * stair.axis.x +
                    (p.y - stair.start.y) * stair.axis.y) /
                    stair.length,
            ),
        );

        return {
            y: stair.fromY + (stair.toY - stair.fromY) * t,
            storey: stair.to && t > 0.5 ? stair.to : stair.storey,
            stair: true,
        };
    }

    const level =
        model.storeys.find((s) => s.id === storey) ?? model.storeys[0];

    if (!level) {
        return { y: model.groundY, storey, stair: false };
    }

    // Outside the ground floor's walls is the lawn
    if (
        level === model.storeys[0] &&
        !level.footprint.some((polygon) => inside(p, polygon))
    ) {
        return { y: model.groundY, storey: level.id, stair: false };
    }

    return { y: level.floorY, storey: level.id, stair: false };
}

/** How far a walker can see from `p` along `angle` (radians, 0 up the plan, clockwise) before a wall. */
export function clearAhead(
    p: Point,
    angle: number,
    segments: Segment[],
    most = 20,
): number {
    const to = {
        x: p.x + Math.sin(angle) * most,
        y: p.y - Math.cos(angle) * most,
    };
    let nearest = most;

    for (const [a, b] of segments) {
        const rx = to.x - p.x;
        const ry = to.y - p.y;
        const sx = b.x - a.x;
        const sy = b.y - a.y;
        const det = rx * sy - ry * sx;

        if (Math.abs(det) < 1e-12) {
            continue;
        }

        const t = ((a.x - p.x) * sy - (a.y - p.y) * sx) / det;
        const u = ((a.x - p.x) * ry - (a.y - p.y) * rx) / det;

        if (t >= 0 && t <= 1 && u >= 0 && u <= 1) {
            nearest = Math.min(nearest, t * most);
        }
    }

    return nearest;
}

/** The way from `p` with the most room ahead inside the house, radians clockwise from up the plan; up when all are alike. */
export function openWay(p: Point, segments: Segment[]): number {
    let best = 0;
    let longest = -1;

    for (let k = 0; k < 16; k++) {
        const angle = (k * Math.PI) / 8;
        const ahead = clearAhead(p, angle, segments);
        // A way that runs on out of the house -- through an open door -- is
        // not room to look into: you'd start the walk facing the garden
        const room = ahead >= 20 ? 0 : ahead;

        if (room > longest + 0.05) {
            longest = room;
            best = angle;
        }
    }

    return best;
}
