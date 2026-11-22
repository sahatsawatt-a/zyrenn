// What drawing and moving a plan's pieces does to them (#140), apart from any
// pointer or canvas so it can be tested: where a point snaps to (another
// wall's end, along a wall, a square angle, the grid), what follows a wall
// that moves (the walls joined to its ends stretch with it; one standing on
// its side in a T slides with it), and a typed length. Board units are
// centimetres. Nothing here changes an item in place: each answers the new
// `plan` for the items it changes, to be put on them whole.
import { JOIN } from './geometry';
import type { Point, Wall, WallPart } from './model';
import { along, length, project, wallLength } from './model';

export type Snap = 'end' | 'wall' | 'angle' | 'grid' | 'none';

export type Snapped = {
    point: Point;
    snap: Snap;
    /** The wall it landed on, for an end or a T. */
    wall?: string;
};

/** The grid a point keeps to when nothing nearer catches it: 5 cm. */
export const GRID = 5;

/** The angles a wall keeps to, near enough: every 15°. */
export const ANGLE_STEP = 15;

const toGrid = (value: number, step = GRID) => Math.round(value / step) * step;

/**
 * Where a point drawn or dragged goes: onto the end of a wall within reach,
 * else onto a wall's centre line (making a T), else -- drawn on from a last
 * point -- onto the nearest 15° from it, its length to the grid, else onto
 * the grid. `reach` is how near counts, in board units (a few pixels' worth
 * at the zoom it is drawn at); `free` turns angles and grid off.
 */
export function snapPoint(
    point: Point,
    walls: Wall[],
    {
        reach,
        from = null,
        except = new Set<string>(),
        free = false,
    }: {
        reach: number;
        from?: Point | null;
        except?: Set<string>;
        free?: boolean;
    },
): Snapped {
    const others = walls.filter((wall) => !except.has(wall.id));
    let best: Snapped | null = null;
    let nearest = reach;

    for (const wall of others) {
        for (const end of [wall.plan.a, wall.plan.b]) {
            const distance = length(end, point);

            if (distance <= nearest) {
                nearest = distance;
                best = { point: { ...end }, snap: 'end', wall: wall.id };
            }
        }
    }

    if (best) {
        return best;
    }

    for (const wall of others) {
        const { at, off } = project(wall.plan, point);
        const reachHere = wall.plan.thickness / 2 + reach;

        if (
            Math.abs(off) <= reachHere &&
            at > 0 &&
            at < wallLength(wall.plan)
        ) {
            const d = along(wall.plan);
            // Along the wall, kept to the grid from its end
            const kept = free
                ? at
                : Math.min(wallLength(wall.plan), Math.max(0, toGrid(at)));

            return {
                point: {
                    x: wall.plan.a.x + d.x * kept,
                    y: wall.plan.a.y + d.y * kept,
                },
                snap: 'wall',
                wall: wall.id,
            };
        }
    }

    if (free) {
        return { point: { ...point }, snap: 'none' };
    }

    if (from) {
        const dx = point.x - from.x;
        const dy = point.y - from.y;
        const angle = (Math.atan2(dy, dx) * 180) / Math.PI;
        const kept = Math.round(angle / ANGLE_STEP) * ANGLE_STEP;

        if (Math.abs(angle - kept) <= 6) {
            const distance = toGrid(Math.hypot(dx, dy));
            const radians = (kept * Math.PI) / 180;

            return {
                point: {
                    x:
                        Math.round(
                            (from.x + Math.cos(radians) * distance) * 100,
                        ) / 100,
                    y:
                        Math.round(
                            (from.y + Math.sin(radians) * distance) * 100,
                        ) / 100,
                },
                snap: 'angle',
            };
        }
    }

    return { point: { x: toGrid(point.x), y: toGrid(point.y) }, snap: 'grid' };
}

/**
 * A length typed while drawing, as a number of centimetres: "3.2" or "3.2m"
 * is metres, "320cm" or "320" centimetres -- a bare number up to 30 is
 * taken for metres, since no one draws a wall of 30 cm by typing it.
 */
export function typedLength(typed: string): number | null {
    const text = typed.trim().toLowerCase().replace(',', '.');
    const match = text.match(/^(\d+(?:\.\d*)?|\.\d+)\s*(m|cm|mm)?$/);

    if (!match) {
        return null;
    }

    const value = Number(match[1]);

    if (!Number.isFinite(value) || value <= 0) {
        return null;
    }

    const unit = match[2] ?? (value <= 30 ? 'm' : 'cm');

    return unit === 'm' ? value * 100 : unit === 'mm' ? value / 10 : value;
}

/** The point so far from `from`, towards `toward`. */
export function pointToward(
    from: Point,
    toward: Point,
    distance: number,
): Point {
    const l = length(from, toward) || 1;

    return {
        x:
            Math.round((from.x + ((toward.x - from.x) / l) * distance) * 100) /
            100,
        y:
            Math.round((from.y + ((toward.y - from.y) / l) * distance) * 100) /
            100,
    };
}

/** What follows a wall's end that moves: another wall's end, or a T's foot. */
export type Follower = {
    wall: string;
    end: 'a' | 'b';
    how: 'with' | 'across';
    host: string;
};

/**
 * The ends that move with the given walls' ends: every other wall's end at
 * the same point (they stretch to stay joined), and every end standing on
 * one of them in a T (it slides across with it, staying on its side).
 */
export function followersOf(walls: Wall[], moving: Set<string>): Follower[] {
    const followers: Follower[] = [];

    for (const other of walls) {
        if (moving.has(other.id)) {
            continue;
        }

        for (const end of ['a', 'b'] as const) {
            const at = other.plan[end];

            for (const host of walls) {
                if (!moving.has(host.id)) {
                    continue;
                }

                if (
                    length(host.plan.a, at) <= JOIN ||
                    length(host.plan.b, at) <= JOIN
                ) {
                    followers.push({
                        wall: other.id,
                        end,
                        how: 'with',
                        host: host.id,
                    });
                    break;
                }

                const { at: distance, off } = project(host.plan, at);

                if (
                    Math.abs(off) <= host.plan.thickness / 2 + JOIN &&
                    distance > JOIN &&
                    distance < wallLength(host.plan) - JOIN
                ) {
                    followers.push({
                        wall: other.id,
                        end,
                        how: 'across',
                        host: host.id,
                    });
                    break;
                }
            }
        }
    }

    return followers;
}

/**
 * The walls given moved by (dx, dy), from where they started: each moved
 * whole, the ends joined to them stretched to keep up, and a T's foot moved
 * only across the wall it stands on. Answers each changed wall's new part.
 */
export function moveWalls(
    start: Map<string, WallPart>,
    moving: Set<string>,
    followers: Follower[],
    dx: number,
    dy: number,
): Map<string, WallPart> {
    const changed = new Map<string, WallPart>();
    const shift = (p: Point, x = dx, y = dy): Point => ({
        x: Math.round((p.x + x) * 100) / 100,
        y: Math.round((p.y + y) * 100) / 100,
    });

    for (const id of moving) {
        const wall = start.get(id);

        if (wall) {
            changed.set(id, { ...wall, a: shift(wall.a), b: shift(wall.b) });
        }
    }

    for (const follower of followers) {
        const wall = changed.get(follower.wall) ?? start.get(follower.wall);
        const host = start.get(follower.host);

        if (!wall || !host) {
            continue;
        }

        let x = dx;
        let y = dy;

        if (follower.how === 'across') {
            // Only the part of the move square to the wall it stands on
            const d = along(host);
            const lengthwise = dx * d.x + dy * d.y;
            x = dx - d.x * lengthwise;
            y = dy - d.y * lengthwise;
        }

        changed.set(follower.wall, {
            ...wall,
            [follower.end]: shift(
                start.get(follower.wall)![follower.end],
                x,
                y,
            ),
        });
    }

    return changed;
}

/**
 * One end of a wall moved to a point, and every end joined to it there with
 * it. Answers each changed wall's new part.
 */
export function moveEnd(
    walls: Wall[],
    id: string,
    end: 'a' | 'b',
    to: Point,
): Map<string, WallPart> {
    const wall = walls.find((one) => one.id === id);
    const changed = new Map<string, WallPart>();

    if (!wall) {
        return changed;
    }

    const from = wall.plan[end];

    for (const other of walls) {
        for (const otherEnd of ['a', 'b'] as const) {
            if (
                other.id === id
                    ? otherEnd === end
                    : length(other.plan[otherEnd], from) <= JOIN
            ) {
                changed.set(other.id, {
                    ...(changed.get(other.id) ?? other.plan),
                    [otherEnd]: { ...to },
                });
            }
        }
    }

    return changed;
}

/**
 * The four walls round a box from one corner to the other, less any side a
 * wall already runs the whole length of -- a room drawn against another
 * shares its wall rather than doubling it.
 */
export function boxWalls(a: Point, b: Point, walls: Wall[]): [Point, Point][] {
    const left = Math.min(a.x, b.x);
    const right = Math.max(a.x, b.x);
    const top = Math.min(a.y, b.y);
    const bottom = Math.max(a.y, b.y);
    const sides: [Point, Point][] = [
        [
            { x: left, y: top },
            { x: right, y: top },
        ],
        [
            { x: right, y: top },
            { x: right, y: bottom },
        ],
        [
            { x: right, y: bottom },
            { x: left, y: bottom },
        ],
        [
            { x: left, y: bottom },
            { x: left, y: top },
        ],
    ];

    const covered = ([p, q]: [Point, Point]) =>
        walls.some((wall) => {
            const one = project(wall.plan, p);
            const two = project(wall.plan, q);
            const l = wallLength(wall.plan);

            return (
                Math.abs(one.off) <= JOIN &&
                Math.abs(two.off) <= JOIN &&
                Math.min(one.at, two.at) >= -JOIN &&
                Math.max(one.at, two.at) <= l + JOIN
            );
        });

    return sides.filter((side) => !covered(side));
}

/**
 * Where a door or a window goes on a wall near a point: how far along it,
 * and which side it opens to -- the side the point is on -- with its hinge
 * at the end nearer the point. Null when no wall is within reach.
 */
export function openingAt(
    point: Point,
    walls: Wall[],
    reach: number,
): { wall: Wall; at: number; side: 'left' | 'right'; hinge: 'a' | 'b' } | null {
    let best: {
        wall: Wall;
        at: number;
        side: 'left' | 'right';
        hinge: 'a' | 'b';
    } | null = null;
    let nearest = Infinity;

    for (const wall of walls) {
        const { at, off } = project(wall.plan, point);
        const l = wallLength(wall.plan);

        if (
            at < 0 ||
            at > l ||
            Math.abs(off) > wall.plan.thickness / 2 + reach
        ) {
            continue;
        }

        if (Math.abs(off) < nearest) {
            nearest = Math.abs(off);
            // project's `off` is positive on the wall's left (model's leftOf)
            best = {
                wall,
                at,
                side: off > 0 ? 'left' : 'right',
                hinge: at < l / 2 ? 'a' : 'b',
            };
        }
    }

    return best;
}
