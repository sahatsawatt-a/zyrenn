// A room on a plan made into a room type (#187): the walls round it cut to
// it, its doors and windows in those parts, what stands in it, set at 0,0.
import type { Polygon, RoomShape } from './geometry';
import { crossing, inside } from './geometry';
import { SLACK } from './merge';
import type { OpeningPart, PlanItem, Point, WallPart } from './model';
import {
    along,
    clampAt,
    pointAlong,
    project,
    storeyOf,
    wallBox,
    wallLength,
} from './model';
import type { TypeItem } from './roomTypeModel';
import {
    CONTENT,
    dot,
    inBody,
    middleOf,
    own,
    round,
    rounded,
} from './roomTypeModel';
import { moved } from './roomTypeTurn';

/** A polygon without points on top of each other or in a straight line. */
function simplified(polygon: Polygon): Polygon {
    let points = polygon.filter(
        (p, i) =>
            Math.hypot(
                p.x - polygon[(i + 1) % polygon.length].x,
                p.y - polygon[(i + 1) % polygon.length].y,
            ) > 0.5,
    );

    for (let changed = true; changed && points.length > 3;) {
        changed = false;

        for (let i = 0; i < points.length; i++) {
            const a = points[(i + points.length - 1) % points.length];
            const b = points[i];
            const c = points[(i + 1) % points.length];
            const u = { x: b.x - a.x, y: b.y - a.y };
            const v = { x: c.x - b.x, y: c.y - b.y };
            const cross = u.x * v.y - u.y * v.x;

            if (
                Math.abs(cross) <=
                0.01 * Math.hypot(u.x, u.y) * Math.hypot(v.x, v.y)
            ) {
                points = points.filter((_, k) => k !== i);
                changed = true;
                break;
            }
        }
    }

    return points;
}

/**
 * A room as a type: the walls round it cut to it -- each side of its floor
 * a wall on the centre line of the wall it stands against, as thick -- the
 * doors and windows in those parts, the walls standing free in it, and the
 * furniture, stairs and names in it; set at 0,0. `hints`, when given, are
 * walls whose thickness and finish a side takes where it runs along one
 * (a room following its type keeps the type's own walls where it shares a
 * thicker one). Null for a room that isn't closed yet.
 */
export function roomTypeOf(
    shape: RoomShape,
    items: PlanItem[],
    storey: string,
    {
        thickness = 10,
        hints = [],
    }: { thickness?: number; hints?: WallPart[] } = {},
): {
    items: TypeItem[];
    width: number;
    height: number;
    /** Where its top left is on the plan. */
    at: Point;
    /** The plan's pieces it was made of besides its walls: doors, blocks, what stands in it. */
    from: string[];
} | null {
    const outline = simplified(shape.outline);

    if (outline.length < 3) {
        return null;
    }

    const on = items.filter((item) => storeyOf(item) === storey);
    const walls = on.filter(
        (item) => item.kind === 'wall' && item.plan,
    ) as (PlanItem & {
        plan: WallPart;
    })[];
    const gaps = on.filter(
        (item) => (item.kind === 'door' || item.kind === 'window') && item.plan,
    ) as (PlanItem & { plan: OpeningPart })[];

    type Side = {
        base: Point;
        d: Point;
        thickness: number;
        exterior: boolean;
        height?: number;
        walls: Set<string>;
    };
    const sides: Side[] = outline.map((p, i) => {
        const q = outline[(i + 1) % outline.length];
        const l = Math.hypot(q.x - p.x, q.y - p.y);
        const d = { x: (q.x - p.x) / l, y: (q.y - p.y) / l };
        const middle = { x: (p.x + q.x) / 2, y: (p.y + q.y) / 2 };
        let n = { x: d.y, y: -d.x };

        if (inside({ x: middle.x + n.x * 3, y: middle.y + n.y * 3 }, outline)) {
            n = { x: -n.x, y: -n.y };
        }

        // The walls it stands against, sampled along it just past its floor
        const found = new Set<string>();
        let first: WallPart | null = null;

        for (const t of [0.5, 0.1, 0.3, 0.7, 0.9]) {
            const at = {
                x: p.x + (q.x - p.x) * t + n.x * 3,
                y: p.y + (q.y - p.y) * t + n.y * 3,
            };

            for (const wall of walls) {
                if (inBody(at, wall.plan)) {
                    found.add(wall.id);
                    first ??= wall.plan;
                }
            }
        }

        const hint = hints.find((wall) =>
            inBody({ x: middle.x + n.x * 3, y: middle.y + n.y * 3 }, wall),
        );
        const like = hint ?? first;
        const thick = like?.thickness ?? thickness;

        return {
            base: { x: p.x + (n.x * thick) / 2, y: p.y + (n.y * thick) / 2 },
            d,
            thickness: thick,
            exterior: !!like?.exterior,
            ...(like?.height !== undefined ? { height: like.height } : {}),
            walls: found,
        };
    });

    // Each side's centre line meets the next's at a corner
    const corners = sides.map((side, i) => {
        const before = sides[(i + sides.length - 1) % sides.length];

        return rounded(
            crossing(before.base, before.d, side.base, side.d) ?? side.base,
        );
    });

    const made: TypeItem[] = [];
    const wallIds = new Map<string, string>();
    let w = 0;
    let o = 0;
    let k = 0;
    const taken = new Set<string>();
    const from: string[] = [];

    sides.forEach((side, i) => {
        const a = corners[i];
        const b = corners[(i + 1) % corners.length];

        if (Math.hypot(b.x - a.x, b.y - a.y) < 1) {
            return;
        }

        const id = `w${++w}`;
        const part: WallPart = {
            storey: '',
            a,
            b,
            thickness: side.thickness,
            ...(side.exterior ? { exterior: true } : {}),
            ...(side.height !== undefined ? { height: side.height } : {}),
        };
        made.push(wallItem(id, part));

        // The doors and windows in the walls it stands against, along this part
        for (const gap of gaps) {
            if (taken.has(gap.id) || !side.walls.has(gap.plan.wall)) {
                continue;
            }

            const host = walls.find((wall) => wall.id === gap.plan.wall)!;
            const middle = pointAlong(host.plan, gap.plan.at);
            const { at, off } = project(part, middle);

            if (
                at < 0 ||
                at > wallLength(part) ||
                Math.abs(off) >
                    (part.thickness + host.plan.thickness) / 2 + SLACK
            ) {
                continue;
            }

            taken.add(gap.id);
            from.push(gap.id);
            made.push(
                gapItem(
                    `o${++o}`,
                    gap,
                    id,
                    part,
                    at,
                    dot(along(host.plan), along(part)) < 0,
                ),
            );
        }
    });

    // Walls standing free in it -- a block of units -- whole, with their doors
    for (const wall of walls) {
        if (!inside(wall.plan.a, outline) || !inside(wall.plan.b, outline)) {
            continue;
        }

        const id = `w${++w}`;
        wallIds.set(wall.id, id);
        from.push(wall.id);
        made.push(
            wallItem(id, {
                ...wall.plan,
                a: { ...wall.plan.a },
                b: { ...wall.plan.b },
            }),
        );

        for (const gap of gaps) {
            if (gap.plan.wall === wall.id && !taken.has(gap.id)) {
                taken.add(gap.id);
                from.push(gap.id);
                made.push(
                    gapItem(`o${++o}`, gap, id, wall.plan, gap.plan.at, false),
                );
            }
        }
    }

    // What stands in it, and its names
    for (const item of on) {
        if (!CONTENT.has(item.kind) || !item.plan) {
            continue;
        }

        const middle = middleOf(item);

        if (!inside(middle, outline)) {
            continue;
        }

        from.push(item.id);
        made.push({
            id: `p${++k}`,
            kind: item.kind,
            x: item.x,
            y: item.y,
            width: item.width,
            height: item.height,
            rotation: item.rotation ?? 0,
            text: item.text ?? '',
            ...((item as { fontSize?: number }).fontSize
                ? { fontSize: (item as { fontSize?: number }).fontSize }
                : {}),
            // A stair's storey to arrive at is the plan's: the next one up
            plan: own(item.plan, item.kind === 'stair' ? ['to'] : []),
        });
    }

    // Set at 0,0: the top left of the walls' centre lines
    const xs = corners.map((p) => p.x);
    const ys = corners.map((p) => p.y);
    const left = Math.min(...xs);
    const top = Math.min(...ys);

    return {
        items: made.map((item) => moved(item, -left, -top)),
        width: round(Math.max(...xs) - left),
        height: round(Math.max(...ys) - top),
        at: { x: left, y: top },
        from,
    };
}

function wallItem(id: string, part: WallPart): TypeItem {
    const plan = own(part);

    return {
        id,
        kind: 'wall',
        ...wallBox(part),
        rotation: 0,
        text: '',
        plan,
    };
}

function gapItem(
    id: string,
    gap: PlanItem & { plan: OpeningPart },
    wall: string,
    part: WallPart,
    at: number,
    reversed: boolean,
): TypeItem {
    const plan = gap.plan;

    return {
        id,
        kind: gap.kind,
        x: gap.x,
        y: gap.y,
        width: gap.width,
        height: gap.height,
        rotation: 0,
        text: gap.text ?? '',
        plan: {
            ...own(plan),
            wall,
            at: round(clampAt(part, plan.width, at)),
            ...(reversed
                ? {
                      hinge: plan.hinge === 'a' ? 'b' : 'a',
                      side: plan.side === 'left' ? 'right' : 'left',
                  }
                : {}),
        },
    };
}
