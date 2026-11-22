// A storey's walls made into the shapes the plan is drawn with and the 3D is
// raised from: each wall's outline, mitred where walls meet at their ends and
// carried into a wall an end stops on; all of them joined into one outline
// (Manifold's CrossSection, on Clipper2, as Laser CAD joins shapes); and the
// spaces that outline closes off, each a room, with its area.
import type { ManifoldToplevel } from 'manifold-3d/manifold';
import type {
    Opening,
    Point,
    Room,
    StoreyPieces,
    Wall,
    WallPart,
} from './model';
import {
    along,
    clampAt,
    leftOf,
    length,
    pointAlong,
    project,
    wallLength,
} from './model';

/** How near two ends are, in board units (a centimetre), to be one corner. */
export const JOIN = 1;

/** A mitre that would reach further than this many thicknesses is cut off square. */
const MITRE_LIMIT = 3;

export type Polygon = Point[];

const add = (p: Point, q: Point, k = 1): Point => ({
    x: p.x + q.x * k,
    y: p.y + q.y * k,
});

/** Where two lines cross, each through a point and along a direction; null if they don't. */
export function crossing(p: Point, d: Point, q: Point, e: Point): Point | null {
    const det = d.x * e.y - d.y * e.x;

    if (Math.abs(det) < 1e-9) {
        return null;
    }

    const t = ((q.x - p.x) * e.y - (q.y - p.y) * e.x) / det;

    return { x: p.x + d.x * t, y: p.y + d.y * t };
}

/** A polygon's area, signed: positive when it runs one way round, negative the other. */
export function signedArea(polygon: Polygon): number {
    let sum = 0;

    for (let i = 0; i < polygon.length; i++) {
        const p = polygon[i];
        const q = polygon[(i + 1) % polygon.length];
        sum += p.x * q.y - q.x * p.y;
    }

    return sum / 2;
}

export const area = (polygon: Polygon): number => Math.abs(signedArea(polygon));

/** Whether a point is inside a polygon (even-odd). */
export function inside(point: Point, polygon: Polygon): boolean {
    let within = false;

    for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
        const p = polygon[i];
        const q = polygon[j];

        if (
            p.y > point.y !== q.y > point.y &&
            point.x < ((q.x - p.x) * (point.y - p.y)) / (q.y - p.y) + p.x
        ) {
            within = !within;
        }
    }

    return within;
}

/** A polygon's centre of area. */
export function centroid(polygon: Polygon): Point {
    let cx = 0;
    let cy = 0;
    let a = 0;

    for (let i = 0; i < polygon.length; i++) {
        const p = polygon[i];
        const q = polygon[(i + 1) % polygon.length];
        const f = p.x * q.y - q.x * p.y;
        cx += (p.x + q.x) * f;
        cy += (p.y + q.y) * f;
        a += f;
    }

    if (Math.abs(a) < 1e-9) {
        return polygon[0] ?? { x: 0, y: 0 };
    }

    return { x: cx / (3 * a), y: cy / (3 * a) };
}

/**
 * Where a room's name is written: its centre of area when that is inside it
 * (most rooms), otherwise the middle of the widest run across it at the
 * height of its centre -- an L-shaped room's name stays in the room.
 */
export function labelPoint(polygon: Polygon): Point {
    const middle = centroid(polygon);

    if (inside(middle, polygon)) {
        return middle;
    }

    const ys = polygon.map((p) => p.y);
    const top = Math.min(...ys);
    const bottom = Math.max(...ys);
    let best: Point = middle;
    let widest = -1;

    for (let step = 1; step < 10; step++) {
        const y = top + ((bottom - top) * step) / 10;
        const xs: number[] = [];

        for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
            const p = polygon[i];
            const q = polygon[j];

            if (p.y > y !== q.y > y) {
                xs.push(((q.x - p.x) * (y - p.y)) / (q.y - p.y) + p.x);
            }
        }

        xs.sort((m, n) => m - n);

        for (let k = 0; k + 1 < xs.length; k += 2) {
            if (xs[k + 1] - xs[k] > widest) {
                widest = xs[k + 1] - xs[k];
                best = { x: (xs[k] + xs[k + 1]) / 2, y };
            }
        }
    }

    return best;
}

// ------------------------------------------------------------- Wall outlines

type End = { wall: Wall; end: 'a' | 'b' };

/** A wall's direction leaving the given end, into the wall. */
const leaving = (wall: WallPart, end: 'a' | 'b'): Point => {
    const d = along(wall);

    return end === 'a' ? d : { x: -d.x, y: -d.y };
};

/** The corners where walls meet at their ends, grouped by the point they share. */
export function cornersOf(walls: Wall[]): { at: Point; ends: End[] }[] {
    const corners: { at: Point; ends: End[] }[] = [];

    for (const wall of walls) {
        for (const end of ['a', 'b'] as const) {
            const at = wall.plan[end];
            const corner = corners.find((c) => length(c.at, at) <= JOIN);

            if (corner) {
                corner.ends.push({ wall, end });
            } else {
                corners.push({ at: { ...at }, ends: [{ wall, end }] });
            }
        }
    }

    return corners;
}

/**
 * The wall an end stops on partway along, making a T, when it isn't at a
 * corner with another wall's end.
 */
export function hostOf(walls: Wall[], wall: Wall, end: 'a' | 'b'): Wall | null {
    const at = wall.plan[end];

    for (const other of walls) {
        if (other.id === wall.id) {
            continue;
        }

        const { at: distance, off } = project(other.plan, at);
        const reach = wallLength(other.plan);

        if (
            Math.abs(off) <= other.plan.thickness / 2 + JOIN &&
            distance > JOIN &&
            distance < reach - JOIN
        ) {
            return other;
        }
    }

    return null;
}

/**
 * Each wall's outline: its two sides between its ends, each end mitred
 * against the walls it meets there, carried to the middle of a wall it
 * stops on, or square when it stands free.
 */
export function wallOutlines(walls: Wall[]): Map<string, Polygon> {
    // For each wall end, the points its outline turns through there: from
    // its right side round to its left (looking into the wall from that end)
    const endPoints = new Map<string, Point[]>();
    const key = (id: string, end: 'a' | 'b') => `${id}:${end}`;

    for (const wall of walls) {
        for (const end of ['a', 'b'] as const) {
            const d = leaving(wall.plan, end);
            const n = { x: -d.y, y: d.x };
            const half = wall.plan.thickness / 2;
            const at = wall.plan[end];
            // Right and left as one looks into the wall from this end, on a
            // screen whose y grows downward: n turned the other way is right
            endPoints.set(key(wall.id, end), [
                add(at, n, -half),
                add(at, n, half),
            ]);
        }
    }

    for (const corner of cornersOf(walls)) {
        if (corner.ends.length < 2) {
            const [{ wall, end }] = corner.ends;
            const host = hostOf(walls, wall, end);

            if (host) {
                // A T: both sides carried on to the middle of the wall it
                // stops on, which the joining then closes up
                const d = leaving(wall.plan, end);
                const n = { x: -d.y, y: d.x };
                const half = wall.plan.thickness / 2;
                const at = wall.plan[end];
                const hostDirection = along(host.plan);
                const reach = (side: number) => {
                    const from = add(at, n, side * half);
                    const met = crossing(from, d, host.plan.a, hostDirection);

                    return met &&
                        length(met, from) < host.plan.thickness + half * 4
                        ? met
                        : from;
                };
                endPoints.set(key(wall.id, end), [reach(-1), reach(1)]);
            }

            continue;
        }

        // Round the corner by the way each wall leaves it
        const ends = corner.ends
            .map((e) => ({ ...e, d: leaving(e.wall.plan, e.end) }))
            .map((e) => ({ ...e, angle: Math.atan2(e.d.y, e.d.x) }))
            .sort((m, n) => m.angle - n.angle);

        for (let i = 0; i < ends.length; i++) {
            const one = ends[i];
            const next = ends[(i + 1) % ends.length];
            // The side of `one` towards `next` (angles grow towards it), and
            // the side of `next` back towards `one`
            const n1 = { x: -one.d.y, y: one.d.x };
            const n2 = { x: next.d.y, y: -next.d.x };
            const p1 = add(corner.at, n1, one.wall.plan.thickness / 2);
            const p2 = add(corner.at, n2, next.wall.plan.thickness / 2);
            const met = crossing(p1, one.d, p2, next.d);
            const limit =
                MITRE_LIMIT *
                Math.max(one.wall.plan.thickness, next.wall.plan.thickness);
            const usable = met && length(met, corner.at) <= limit;
            const oneKey = key(one.wall.id, one.end);
            const nextKey = key(next.wall.id, next.end);
            const onePoints = endPoints.get(oneKey)!;
            const nextPoints = endPoints.get(nextKey)!;

            // n1 is the left of `one` looking into it; n2 the right of `next`
            if (usable) {
                onePoints[1] = met;
                nextPoints[0] = met;
            }
        }

        // Every wall here also reaches the corner's own point, so three or
        // more meeting leave no gap between them
        for (const e of ends) {
            const points = endPoints.get(key(e.wall.id, e.end))!;
            endPoints.set(key(e.wall.id, e.end), [
                points[0],
                { ...corner.at },
                points[1],
            ]);
        }
    }

    const outlines = new Map<string, Polygon>();

    for (const wall of walls) {
        if (wallLength(wall.plan) < JOIN) {
            continue;
        }

        // Round the wall: a's points from its right to its left, then b's
        const atA = endPoints.get(key(wall.id, 'a'))!;
        const atB = endPoints.get(key(wall.id, 'b'))!;
        outlines.set(wall.id, [...atA, ...atB]);
    }

    return outlines;
}

// --------------------------------------------------------------- Openings

/**
 * An opening's box in its wall: across the wall's whole thickness and a
 * little either side, so a cut through it leaves nothing.
 */
export function openingBox(
    wall: WallPart,
    opening: Opening['plan'],
    grow = 1,
): Polygon {
    const at = clampAt(wall, opening.width, opening.at);
    const d = along(wall);
    const n = leftOf(wall);
    const half = opening.width / 2;
    const deep = wall.thickness / 2 + grow;
    const middle = pointAlong(wall, at);

    return [
        add(add(middle, d, -half), n, -deep),
        add(add(middle, d, half), n, -deep),
        add(add(middle, d, half), n, deep),
        add(add(middle, d, -half), n, deep),
    ];
}

// ------------------------------------------------------------- The storey

export type RoomShape = {
    /** The room's item naming it, if one does. */
    room: Room | null;
    /** Every room item inside it: more than one where rooms are open to each other. */
    labels: Room[];
    /** The floor it has, between the faces of its walls. */
    outline: Polygon;
    /**
     * Walls standing free inside it -- a block of units with aisles all
     * round -- whose footprints are not its floor.
     */
    islands: Polygon[];
    /** Square board units: its net floor area. */
    area: number;
    /** Where its name goes. */
    label: Point;
};

export type StoreyShape = {
    outlines: Map<string, Polygon>;
    /** All the walls joined: their outer edges, and the holes they close off. */
    solid: Polygon[];
    /** The house's footprint on this storey: the walls' outer edges, filled. */
    footprint: Polygon[];
    rooms: RoomShape[];
    /** Square board units inside the outside walls' outer faces (gross). */
    gross: number;
};

type CrossSection = InstanceType<ManifoldToplevel['CrossSection']>;

/**
 * A storey made into shapes: each wall's outline, them all joined, and the
 * spaces they close off -- each named by the room item inside it, if any.
 */
export function storeyShape(
    wasm: ManifoldToplevel,
    pieces: StoreyPieces,
): StoreyShape {
    const outlines = wallOutlines(pieces.walls);
    const made: CrossSection[] = [];
    const keep = (section: CrossSection) => (made.push(section), section);
    const toPolygon = (points: [number, number][]): Polygon =>
        points.map(([x, y]) => ({ x, y }));

    try {
        const pieces2d = [...outlines.values()]
            .filter((polygon) => area(polygon) > 0.5)
            .map((polygon) =>
                keep(
                    wasm.CrossSection.ofPolygons(
                        [polygon.map((p) => [p.x, p.y] as [number, number])],
                        'NonZero',
                    ),
                ),
            );

        if (!pieces2d.length) {
            return { outlines, solid: [], footprint: [], rooms: [], gross: 0 };
        }

        const joined = keep(wasm.CrossSection.union(pieces2d));
        const contours = joined
            .toPolygons()
            .map((points) => toPolygon(points as [number, number][]))
            .filter((polygon) => polygon.length >= 3);
        // Outer edges run one way round, holes the other: the largest is outer
        const largest = contours.reduce(
            (big, polygon) => (area(polygon) > area(big) ? polygon : big),
            contours[0],
        );
        const outerSign = Math.sign(signedArea(largest));
        const edges = contours.filter(
            (c) => Math.sign(signedArea(c)) === outerSign,
        );
        const holes = contours.filter(
            (c) => Math.sign(signedArea(c)) !== outerSign,
        );
        // An outer edge inside a hole is a block of walls standing free in
        // that room (an island), not the house's outside: it belongs to the
        // smallest hole round it
        const holeRound = (polygon: Polygon) =>
            holes
                .filter(
                    (hole) =>
                        area(hole) > area(polygon) && inside(polygon[0], hole),
                )
                .reduce<Polygon | null>(
                    (best, hole) =>
                        !best || area(hole) < area(best) ? hole : best,
                    null,
                );
        const islandsOf = new Map<Polygon, Polygon[]>();
        const outers: Polygon[] = [];

        for (const edge of edges) {
            const round = holeRound(edge);

            if (round) {
                islandsOf.set(round, [...(islandsOf.get(round) ?? []), edge]);
            } else {
                outers.push(edge);
            }
        }

        const used = new Set<string>();
        const rooms: RoomShape[] = holes
            // Slivers a wall's ends leave aren't rooms
            .filter((hole) => area(hole) > 0.25 * 100 * 100)
            .map((hole) => {
                const islands = islandsOf.get(hole) ?? [];
                // Rooms open to each other (a living room and its kitchen)
                // share one floor: the first named is the one it is called by
                const labels = pieces.rooms.filter((r) => {
                    const at = { x: r.x + r.width / 2, y: r.y + r.height / 2 };

                    return (
                        !used.has(r.id) &&
                        inside(at, hole) &&
                        !islands.some((island) => inside(at, island))
                    );
                });
                labels.forEach((r) => used.add(r.id));

                return {
                    room: labels[0] ?? null,
                    labels,
                    outline: hole,
                    islands,
                    area:
                        area(hole) -
                        islands.reduce((sum, island) => sum + area(island), 0),
                    label: labelPoint(hole),
                };
            })
            .sort((m, n) => n.area - m.area);

        return {
            outlines,
            solid: contours,
            footprint: outers,
            rooms,
            gross: outers.reduce((sum, polygon) => sum + area(polygon), 0),
        };
    } finally {
        made.forEach((section) => section.delete());
    }
}

/**
 * How high a room's walls stand, where they are lower than its storey: the
 * lowest of the walls round it (a 3 m unit in an 8 m hall), a railing under
 * 2 m not counted. Its ceiling sits on them unless it says otherwise; null
 * where its walls go up as the storey does.
 */
export function wallsTop(
    outline: Polygon,
    walls: Wall[],
    storeyHeight: number,
): number | null {
    let lowest = storeyHeight;

    for (let i = 0; i < outline.length; i++) {
        const a = outline[i];
        const b = outline[(i + 1) % outline.length];
        const length = Math.hypot(b.x - a.x, b.y - a.y);

        if (length < 1) {
            continue;
        }

        // Just past the edge's middle, on the side away from the room: in its wall
        const middle = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
        const n = { x: (b.y - a.y) / length, y: -(b.x - a.x) / length };
        const out = [3, -3]
            .map((k) => ({ x: middle.x + n.x * k, y: middle.y + n.y * k }))
            .find((p) => !inside(p, outline));

        if (!out) {
            continue;
        }

        for (const wall of walls) {
            const tall = wall.plan.height ?? storeyHeight;

            if (tall >= 200 && tall < lowest && withinWall(out, wall.plan)) {
                lowest = tall;
            }
        }
    }

    return lowest < storeyHeight ? lowest : null;
}

/**
 * The inside walls round a room: those along its edges with another room on
 * their far side -- a partition, which a room's height takes up or down with
 * its ceiling. Walls with only the outdoors past them (the building's shell)
 * are left out. Each with the rooms past it.
 */
export function wallsRound(
    room: RoomShape,
    walls: Wall[],
    rooms: RoomShape[],
): { wall: Wall; past: RoomShape[] }[] {
    const outline = room.outline;
    const found = new Map<string, { wall: Wall; past: RoomShape[] }>();

    for (let i = 0; i < outline.length; i++) {
        const a = outline[i];
        const b = outline[(i + 1) % outline.length];
        const length = Math.hypot(b.x - a.x, b.y - a.y);

        if (length < 1) {
            continue;
        }

        const n = { x: (b.y - a.y) / length, y: -(b.x - a.x) / length };

        // Along the edge, a little in from each end and at its middle: a
        // long edge may run past more than one wall
        for (const t of [0.15, 0.5, 0.85]) {
            const on = { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
            const side = [1, -1].find(
                (k) =>
                    !inside(
                        { x: on.x + n.x * k * 3, y: on.y + n.y * k * 3 },
                        outline,
                    ),
            );

            if (side === undefined) {
                continue;
            }

            const near = { x: on.x + n.x * side * 3, y: on.y + n.y * side * 3 };
            const wall = walls.find((one) => withinWall(near, one.plan));

            if (!wall || found.has(wall.id)) {
                continue;
            }

            // Past its far face: another room's floor, or the outdoors
            const reach = wall.plan.thickness + 6;
            const far = {
                x: on.x + n.x * side * reach,
                y: on.y + n.y * side * reach,
            };
            const past = rooms.filter(
                (other) => other !== room && inside(far, other.outline),
            );

            if (past.length) {
                found.set(wall.id, { wall, past });
            }
        }
    }

    return [...found.values()];
}

/** Whether a point is inside a wall's body. */
function withinWall(p: Point, wall: WallPart): boolean {
    const l = wallLength(wall);
    const d = along(wall);
    const n = leftOf(wall);
    const v = { x: p.x - wall.a.x, y: p.y - wall.a.y };
    const t = v.x * d.x + v.y * d.y;

    return (
        t > -wall.thickness / 2 &&
        t < l + wall.thickness / 2 &&
        Math.abs(v.x * n.x + v.y * n.y) <= wall.thickness / 2 + 0.5
    );
}

/** Whether a point is on a room's floor: inside its walls, not on a block standing in it. */
export const inRoom = (
    p: Point,
    room: Pick<RoomShape, 'outline' | 'islands'>,
): boolean =>
    inside(p, room.outline) &&
    !room.islands.some((island) => inside(p, island));

// ---------------------------------------------------------------- Piers

/** A pier's size: 30 cm along its wall, standing 10 cm proud of its inside face. */
export const PIER = { width: 30, proud: 10, hidden: 5 };

/**
 * Which side of a wall is its inside: the side a room is on, or, with rooms
 * on neither or both, the left (as model's leftOf has it).
 */
export function insideOf(wall: WallPart, rooms: Polygon[]): 'left' | 'right' {
    const middle = pointAlong(wall, wallLength(wall) / 2);
    const n = leftOf(wall);
    const reach = wall.thickness / 2 + 5;
    const left = rooms.some((room) => inside(add(middle, n, reach), room));
    const right = rooms.some((room) => inside(add(middle, n, -reach), room));

    return right && !left ? 'right' : 'left';
}

/**
 * The columns cast in a wall, spaced evenly from one end to the other: each
 * hidden 5 cm in from its outside face and standing 10 cm proud inside, the
 * end ones kept inside the walls they meet. Polygons on the board.
 */
export function piersOf(wall: WallPart, side: 'left' | 'right'): Polygon[] {
    const count = Math.round(wall.piers ?? 0);
    const l = wallLength(wall);

    if (count < 1 || l < PIER.width) {
        return [];
    }

    const d = along(wall);
    const n = leftOf(wall);
    const inward = side === 'left' ? 1 : -1;
    const half = wall.thickness / 2;
    // From just inside the outside face to proud of the inside one
    const from = -half + PIER.hidden;
    const to = half + PIER.proud;
    // The end ones' outer edge kept 5 cm inside the outside face of the wall
    // meeting it there
    const inset = Math.max(0, PIER.width / 2 - half + PIER.hidden);
    const spots =
        count === 1
            ? [l / 2]
            : Array.from(
                  { length: count },
                  (_, i) => inset + ((l - 2 * inset) * i) / (count - 1),
              );

    return spots.map((at) => {
        const middle = pointAlong(wall, at);
        const corner = (u: number, v: number) =>
            add(add(middle, d, u), n, v * inward);

        return [
            corner(-PIER.width / 2, from),
            corner(PIER.width / 2, from),
            corner(PIER.width / 2, to),
            corner(-PIER.width / 2, to),
        ];
    });
}
