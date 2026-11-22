// Room types (#187): a room on a floor plan kept to put on any plan again --
// its walls cut to it, its doors and windows, what stands in it, its name,
// floor, ceiling and use -- as one of one's own things made on a board
// (board_shapes, kind "room"; the user's own on every plan, a project's on
// its plans). Each room put down from one is tagged with it (`plan.type`):
// a copy (follow false) is on its own from then on; one following its type
// is put down again whenever the type is updated, from the type's new
// revision, where it stands now and turned as it is. Walls a room is put
// against are shared, not doubled (merge.ts). The server does the putting
// down again for the plans other than the one the type was updated from
// (App\Support\FloorPlan\RoomTypes); both agree on the shared cases in
// tests/fixtures/room-type-placements.json.
//
// A type's items are kept with their top left (of the walls' centre lines)
// at 0,0, on no storey, with ids of their own (w1, o1, p1…).
import type { Polygon, RoomShape } from './geometry';
import { crossing, inside } from './geometry';
import type { MergeWall } from './merge';
import { mergeWalls, SLACK } from './merge';
import type {
    OpeningPart,
    PlanItem,
    Point,
    StairPart,
    WallPart,
} from './model';
import {
    along,
    clampAt,
    leftOf,
    pointAlong,
    project,
    storeyOf,
    wallBox,
    wallLength,
} from './model';

export type Turn = 0 | 90 | 180 | 270;

/** What a room put down from a type is tagged with, on each of its pieces. */
export type RoomTypeTag = {
    /** The type's ref. */
    ref: string;
    /** The room put down: every piece of it has the same. */
    of: string;
    /** The type's revision it was put down from. */
    rev: number;
    /** Put down again when the type changes; else a copy, on its own. */
    follow: boolean;
    /** Where the type's top left went, board units. */
    at: Point;
    /** Turned clockwise so far, then -- flipped first -- as drawn. */
    turn: Turn;
    flip: boolean;
    /** The type's own piece this one came from. */
    part: string;
};

/** A piece of a type, as kept: an item's fields the plan reads, on no storey. */
export type TypeItem = {
    id: string;
    kind: string;
    x: number;
    y: number;
    width: number;
    height: number;
    rotation: number;
    text: string;
    fontSize?: number;
    plan: Record<string, unknown>;
};

export type RoomType = {
    ref_id: string;
    name: string;
    items: TypeItem[];
    width: number;
    height: number;
    revision: number;
    preview: string | null;
    shared: boolean;
    can_change: boolean;
};

/** A room put down, as the plan holds it: its pieces and its tag. */
export type Placed = { tag: RoomTypeTag; items: PlanItem[] };

const round = (n: number) => Math.round(n * 100) / 100;
const rounded = (p: Point): Point => ({ x: round(p.x), y: round(p.y) });
const dot = (a: Point, b: Point) => a.x * b.x + a.y * b.y;
/** Kinds a type holds besides walls, doors and windows. */
const CONTENT = new Set(['furniture', 'stair', 'room']);

/** A plan piece's tag, if it was put down from a type. */
export const tagOf = (item: { plan?: unknown }): RoomTypeTag | null =>
    ((item.plan as { type?: RoomTypeTag } | undefined)?.type as
        | RoomTypeTag
        | undefined) ?? null;

/** An item's plan part without what only the plan it is on says. */
const own = (plan: unknown, also: string[] = []): Record<string, unknown> => {
    const copy = { ...(plan as Record<string, unknown>) };

    for (const key of ['storey', 'type', 'phase', ...also]) {
        delete copy[key];
    }

    return copy;
};

/** An item's middle, as it is turned about its top left. */
export const middleOf = (item: {
    x: number;
    y: number;
    width: number;
    height: number;
    rotation?: number;
}): Point => {
    const turn = ((item.rotation ?? 0) * Math.PI) / 180;

    return {
        x:
            item.x +
            (item.width / 2) * Math.cos(turn) -
            (item.height / 2) * Math.sin(turn),
        y:
            item.y +
            (item.width / 2) * Math.sin(turn) +
            (item.height / 2) * Math.cos(turn),
    };
};

/** Whether a point is in a wall's body, a little let pass. */
const inBody = (p: Point, wall: WallPart, slack = 0.5) => {
    const { at, off } = project(wall, p);
    const l = wallLength(wall);

    return (
        at >= -wall.thickness / 2 &&
        at <= l + wall.thickness / 2 &&
        Math.abs(off) <= wall.thickness / 2 + slack
    );
};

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

/** A type's piece moved so far, its wall's ends with it. */
function moved<T extends TypeItem | PlanItem>(
    item: T,
    dx: number,
    dy: number,
): T {
    const plan = item.plan as Record<string, unknown> | undefined;
    const isLine = item.kind === 'wall' || item.kind === 'fence';

    return {
        ...item,
        x: round(item.x + dx),
        y: round(item.y + dy),
        ...(isLine && plan
            ? {
                  plan: {
                      ...plan,
                      a: rounded({
                          x: (plan.a as Point).x + dx,
                          y: (plan.a as Point).y + dy,
                      }),
                      b: rounded({
                          x: (plan.b as Point).x + dx,
                          y: (plan.b as Point).y + dy,
                      }),
                  },
              }
            : {}),
    };
}

/** How big a type is turned so: its width and height swap a quarter turn. */
export const turnedSize = (
    width: number,
    height: number,
    turn: Turn,
): { width: number; height: number } =>
    turn === 90 || turn === 270
        ? { width: height, height: width }
        : { width, height };

const normal = (degrees: number) => round(((degrees % 360) + 360) % 360);

/**
 * A type's pieces flipped (left for right, first) then turned clockwise,
 * kept in their box from 0,0: walls' ends, a door's side, a piece's box as
 * turned about its top left, a stair's way up, a name's middle.
 */
export function transformItems<T extends TypeItem>(
    items: T[],
    width: number,
    height: number,
    turn: Turn,
    flip: boolean,
): { items: T[]; width: number; height: number } {
    const point = (p: Point): Point => {
        const x = flip ? width - p.x : p.x;
        const y = p.y;

        return rounded(
            turn === 90
                ? { x: height - y, y: x }
                : turn === 180
                  ? { x: width - x, y: height - y }
                  : turn === 270
                    ? { x: y, y: width - x }
                    : { x, y },
        );
    };

    const done = items.map((item) => {
        const plan = item.plan;

        if (item.kind === 'wall' || item.kind === 'fence') {
            const part = {
                ...plan,
                a: point(plan.a as Point),
                b: point(plan.b as Point),
            } as unknown as WallPart;

            return {
                ...item,
                ...wallBox(part),
                plan: part as unknown as T['plan'],
            };
        }

        if (
            item.kind === 'door' ||
            item.kind === 'window' ||
            item.kind === 'gate'
        ) {
            return flip
                ? {
                      ...item,
                      plan: {
                          ...plan,
                          side:
                              (plan as unknown as OpeningPart).side === 'left'
                                  ? 'right'
                                  : 'left',
                      },
                  }
                : item;
        }

        if (item.kind === 'room') {
            const middle = point(middleOf(item));

            return {
                ...item,
                x: round(middle.x - item.width / 2),
                y: round(middle.y - item.height / 2),
            };
        }

        // A box turned about its top left: flipped, it is drawn from what was
        // its top right, turned the other way
        const r = ((item.rotation ?? 0) * Math.PI) / 180;
        const corner = flip
            ? {
                  x: item.x + item.width * Math.cos(r),
                  y: item.y + item.width * Math.sin(r),
              }
            : { x: item.x, y: item.y };
        const at = point(corner);

        return {
            ...item,
            x: at.x,
            y: at.y,
            rotation: normal(
                (flip ? -(item.rotation ?? 0) : (item.rotation ?? 0)) + turn,
            ),
            ...(item.kind === 'stair' && flip
                ? {
                      plan: {
                          ...plan,
                          reverse: !(plan as unknown as StairPart).reverse,
                      },
                  }
                : {}),
        };
    });

    return { items: done as T[], ...turnedSize(width, height, turn) };
}

/** A type's pieces as kept again from pieces turned and flipped so: the turn undone, then the flip. */
export function untransformItems<T extends TypeItem>(
    items: T[],
    width: number,
    height: number,
    turn: Turn,
    flip: boolean,
): { items: T[]; width: number; height: number } {
    const back = transformItems(
        items,
        width,
        height,
        ((360 - turn) % 360) as Turn,
        false,
    );

    return transformItems(back.items, back.width, back.height, 0, flip);
}

/** A type laid out where it goes, turned and flipped: its own ids, nothing shared yet. */
export function laidOut(
    type: Pick<RoomType, 'items' | 'width' | 'height'>,
    at: Point,
    turn: Turn,
    flip: boolean,
): TypeItem[] {
    return transformItems(
        type.items,
        type.width,
        type.height,
        turn,
        flip,
    ).items.map((item) => moved(item, at.x, at.y));
}

type Placing = {
    at: Point;
    turn: Turn;
    flip: boolean;
    follow: boolean;
    storey: string;
    /** The storey a stair in it climbs to: the next one up, if there is one. */
    above?: string | null;
    /** The room put down: a new one's, or the one put down again. */
    of: string;
};

/**
 * A type put down on a plan: its pieces made new (ids from `newId`), each
 * tagged, on the storey; where one of its walls runs along a wall already
 * there (`walls`, the storey's) that wall is kept and its own cut back to
 * what isn't covered, its doors put into the wall there.
 */
export function placeRoomType(
    type: Pick<RoomType, 'ref_id' | 'revision' | 'items' | 'width' | 'height'>,
    placing: Placing,
    walls: MergeWall[],
    newId: () => string,
): PlanItem[] {
    const laid = laidOut(type, placing.at, placing.turn, placing.flip);
    const ids = new Map(laid.map((item) => [item.id, newId()]));
    const tag = (part: string): RoomTypeTag => ({
        ref: type.ref_id,
        of: placing.of,
        rev: type.revision,
        follow: placing.follow,
        at: rounded(placing.at),
        turn: placing.turn,
        flip: placing.flip,
        part,
    });

    const made: PlanItem[] = laid.map((item) => {
        const plan: Record<string, unknown> = {
            ...item.plan,
            storey: placing.storey,
            type: tag(item.id),
        };

        if (item.kind === 'door' || item.kind === 'window') {
            plan.wall = ids.get(plan.wall as string) ?? plan.wall;
        }

        if (item.kind === 'stair' && placing.above) {
            plan.to = placing.above;
        }

        return {
            ...(item.fontSize ? { fontSize: item.fontSize } : {}),
            id: ids.get(item.id)!,
            kind: item.kind,
            x: item.x,
            y: item.y,
            width: item.width,
            height: item.height,
            rotation: item.rotation,
            text: item.text,
            plan: plan as never,
        } as PlanItem;
    });

    // Walls already there kept; its own cut back where they cover them
    const own = made.filter((item) => item.kind === 'wall') as MergeWall[];
    const placedIds = new Set(own.map((wall) => wall.id));
    const merged = mergeWalls(
        [...walls, ...own],
        made.filter(
            (item) => item.kind === 'door' || item.kind === 'window',
        ) as never,
        {
            among: placedIds,
            prefer: new Set(walls.map((wall) => wall.id)),
            movable: new Set(placedIds),
            newId,
        },
    );
    const kept = made
        .filter((item) => !merged.removed.has(item.id))
        .map((item) => {
            const wall = merged.changed.get(item.id);
            const gap = merged.openings.get(item.id);

            return wall
                ? { ...item, ...wallBox(wall), plan: wall }
                : gap
                  ? { ...item, plan: gap }
                  : item;
        });

    // The far piece of a wall split in two: a wall of its own, tagged as the
    // wall it came from (its part copied with it)
    for (const piece of merged.added) {
        kept.push({
            id: piece.id,
            kind: 'wall',
            ...wallBox(piece.plan),
            rotation: 0,
            text: '',
            plan: piece.plan,
        });
    }

    // Doors' and windows' boxes round where they are now, near enough until
    // the canvas fits them to their drawing (as the server's PlanItems does)
    const hosts = new Map(walls.map((wall) => [wall.id, wall.plan]));

    for (const item of kept) {
        if (item.kind === 'wall') {
            hosts.set(item.id, item.plan as WallPart);
        }
    }

    return kept.map((item) => {
        const host =
            item.kind === 'door' || item.kind === 'window'
                ? hosts.get((item.plan as OpeningPart).wall)
                : null;

        return host
            ? { ...item, ...roughBox(host, item.plan as OpeningPart) }
            : item;
    });
}

/** A door's box round its middle and as far as its leaf swings: PlanItems::openingBox. */
function roughBox(wall: WallPart, opening: OpeningPart) {
    const middle = pointAlong(wall, opening.at);
    const reach = opening.width + wall.thickness / 2;

    return {
        x: round(middle.x - reach),
        y: round(middle.y - reach),
        width: round(reach * 2),
        height: round(reach * 2),
    };
}

/** The rooms put down from types on a plan, by the room. */
export function placedRooms(items: PlanItem[]): Map<string, Placed> {
    const found = new Map<string, Placed>();

    for (const item of items) {
        const tag = tagOf(item);

        if (!tag) {
            continue;
        }

        const one = found.get(tag.of);

        if (one) {
            one.items.push(item);
        } else {
            found.set(tag.of, { tag, items: [item] });
        }
    }

    return found;
}

/**
 * Where a room put down stands now: where it went, moved as its pieces have
 * been since -- the move most of them agree on (a wall shortened, a bed
 * pushed aside, doesn't count against the rest).
 */
export function whereNow(
    placed: Placed,
    type: Pick<RoomType, 'items' | 'width' | 'height'>,
): Point {
    const { tag } = placed;
    const laid = new Map(
        laidOut(type, tag.at, tag.turn, tag.flip).map((item) => [
            item.id,
            item,
        ]),
    );
    const votes = new Map<string, { d: Point; n: number }>();
    const vote = (d: Point) => {
        const key = `${Math.round(d.x)},${Math.round(d.y)}`;
        const one = votes.get(key);

        if (one) {
            one.n++;
        } else {
            votes.set(key, { d, n: 1 });
        }
    };

    for (const item of placed.items) {
        const was = laid.get(tagOf(item)?.part ?? '');

        if (!was || was.kind !== item.kind) {
            continue;
        }

        if (item.kind === 'wall') {
            const now = item.plan as WallPart;
            const then = was.plan as unknown as WallPart;

            for (const end of ['a', 'b'] as const) {
                vote({
                    x: now[end].x - then[end].x,
                    y: now[end].y - then[end].y,
                });
            }
        } else if (CONTENT.has(item.kind)) {
            vote({ x: item.x - was.x, y: item.y - was.y });
        }
    }

    const best = [...votes.values()].sort((m, k) => k.n - m.n)[0];

    return best
        ? rounded({ x: tag.at.x + best.d.x, y: tag.at.y + best.d.y })
        : tag.at;
}

/** The storey's walls, as merge.ts reads them. */
const wallsOf = (items: PlanItem[], storey: string): MergeWall[] =>
    items.filter(
        (item) =>
            item.kind === 'wall' && !!item.plan && storeyOf(item) === storey,
    ) as MergeWall[];

export type Replaced = {
    /** Ids of the room's pieces as they were: taken away. */
    remove: string[];
    /** The room's pieces as it is put down again. */
    add: PlanItem[];
    /** Other rooms' doors and windows that were in its walls, put into the walls there now. */
    openings: Map<string, OpeningPart>;
};

/**
 * A room put down again from its type (the type's latest revision, or as
 * it was): where it stands now, turned or flipped or switched to follow or
 * not as asked -- a turn about its middle. Other rooms' doors that were in
 * its walls go into whatever wall is there after.
 */
export function replaced(
    items: PlanItem[],
    of: string,
    type: Pick<RoomType, 'ref_id' | 'revision' | 'items' | 'width' | 'height'>,
    change: {
        turn?: Turn;
        flip?: boolean;
        follow?: boolean;
        above?: string | null;
    },
    newId: () => string,
): Replaced | null {
    const placed = placedRooms(items).get(of);

    if (!placed) {
        return null;
    }

    const { tag } = placed;
    const storey = storeyOf(placed.items[0]) ?? '';
    let at = whereNow(placed, type);
    const turn = change.turn ?? tag.turn;

    // Turned: about its middle, so it stays where it is
    if (turn !== tag.turn) {
        const was = turnedSize(type.width, type.height, tag.turn);
        const now = turnedSize(type.width, type.height, turn);
        at = rounded({
            x: at.x + was.width / 2 - now.width / 2,
            y: at.y + was.height / 2 - now.height / 2,
        });
    }

    const remove = new Set(placed.items.map((item) => item.id));
    const removedWalls = placed.items.filter(
        (item) => item.kind === 'wall',
    ) as MergeWall[];
    const others = items.filter((item) => !remove.has(item.id));
    // Other rooms' doors in its walls: where each was, to find a wall there after
    const homeless = others
        .filter(
            (item) =>
                (item.kind === 'door' || item.kind === 'window') &&
                removedWalls.some(
                    (wall) => wall.id === (item.plan as OpeningPart)?.wall,
                ),
        )
        .map((item) => {
            const part = item.plan as OpeningPart;
            const wall = removedWalls.find((one) => one.id === part.wall)!.plan;

            return {
                item,
                part,
                middle: pointAlong(wall, part.at),
                d: along(wall),
            };
        });

    const add = placeRoomType(
        type,
        {
            at,
            turn,
            flip: change.flip ?? tag.flip,
            follow: change.follow ?? tag.follow,
            storey,
            above:
                change.above ??
                (
                    placed.items.find((item) => item.kind === 'stair')?.plan as
                        | StairPart
                        | undefined
                )?.to ??
                null,
            of,
        },
        wallsOf(others, storey),
        newId,
    );

    const there = [...wallsOf(others, storey), ...wallsOf(add, storey)];
    const openings = new Map<string, OpeningPart>();

    for (const { item, part, middle, d } of homeless) {
        const wall = there.find((one) => inBody(middle, one.plan, SLACK));

        if (!wall) {
            continue;
        }

        const reversed = dot(d, along(wall.plan)) < 0;
        openings.set(item.id, {
            ...part,
            wall: wall.id,
            at: round(
                clampAt(wall.plan, part.width, project(wall.plan, middle).at),
            ),
            ...(reversed
                ? {
                      hinge: part.hinge === 'a' ? 'b' : 'a',
                      side: part.side === 'left' ? 'right' : 'left',
                  }
                : {}),
        });
    }

    return { remove: [...remove], add, openings };
}

// --------------------------------------------------------- Changed by hand

type Signed = { key: string; nums: number[] };

/** What a set of pieces is, whatever their ids: for "changed here". */
function signed(
    items: PlanItem[],
    wallOf: (id: string) => WallPart | null,
): Signed[] {
    return items.flatMap((item): Signed[] => {
        const plan = item.plan as Record<string, unknown> | undefined;

        if (!plan) {
            return [];
        }

        if (item.kind === 'wall') {
            const part = plan as unknown as WallPart;
            const [p, q] = [part.a, part.b].sort(
                (m, n) => m.x - n.x || m.y - n.y,
            );

            return [
                {
                    key: `w|${part.thickness}|${part.exterior ? 1 : 0}|${part.height ?? ''}`,
                    nums: [p.x, p.y, q.x, q.y],
                },
            ];
        }

        if (item.kind === 'door' || item.kind === 'window') {
            const part = plan as unknown as OpeningPart;
            const wall = wallOf(part.wall);

            if (!wall) {
                return [];
            }

            const middle = pointAlong(wall, part.at);
            const left = leftOf(wall);
            const side = part.side === 'left' ? 1 : -1;
            const hinge = pointAlong(
                wall,
                part.at + (part.hinge === 'a' ? -1 : 1) * (part.width / 2),
            );

            return [
                {
                    key: `o|${item.kind}|${JSON.stringify(own(plan, ['wall', 'at', 'side', 'hinge']))}`,
                    nums: [
                        middle.x,
                        middle.y,
                        left.x * side * 10,
                        left.y * side * 10,
                        hinge.x,
                        hinge.y,
                    ],
                },
            ];
        }

        if (item.kind === 'room') {
            return [
                {
                    key: `r|${item.text}|${JSON.stringify(sorted(own(plan)))}`,
                    nums: [],
                },
            ];
        }

        const middle = middleOf(item);
        const r = ((item.rotation ?? 0) * Math.PI) / 180;

        return [
            {
                key: `${item.kind}|${item.text ?? ''}|${JSON.stringify(sorted(own(plan, ['to', 'reverse'])))}`,
                nums: [
                    middle.x,
                    middle.y,
                    item.width,
                    item.height,
                    Math.cos(r) * 100,
                    Math.sin(r) * 100,
                    ...(item.kind === 'stair'
                        ? [(plan as unknown as StairPart).reverse ? 1000 : 0]
                        : []),
                ],
            },
        ];
    });
}

const sorted = (plan: Record<string, unknown>) =>
    Object.fromEntries(
        Object.entries(plan).sort(([a], [b]) => a.localeCompare(b)),
    );

/** Whether two sets of pieces are the same, each matched to one within 1.5 cm. */
function same(a: Signed[], b: Signed[]): boolean {
    if (a.length !== b.length) {
        return false;
    }

    const left = [...b];

    for (const one of a) {
        const at = left.findIndex(
            (other) =>
                other.key === one.key &&
                other.nums.length === one.nums.length &&
                other.nums.every((n, i) => Math.abs(n - one.nums[i]) <= 1.5),
        );

        if (at < 0) {
            return false;
        }

        left.splice(at, 1);
    }

    return true;
}

/**
 * Whether a room put down has been changed by hand since: its pieces, and
 * anything put in it since, against it put down again as it was. `shape` is
 * its room on the plan, for what has been put in it.
 */
export function changedHere(
    items: PlanItem[],
    of: string,
    type: Pick<RoomType, 'ref_id' | 'revision' | 'items' | 'width' | 'height'>,
    shape: RoomShape | null,
): boolean {
    const placed = placedRooms(items).get(of);

    if (!placed) {
        return false;
    }

    // Against the type as it was put down: the revision it says
    const again = replaced(
        items,
        of,
        { ...type, revision: placed.tag.rev },
        {},
        (() => {
            let n = 0;

            return () => `~${++n}`;
        })(),
    );

    if (!again) {
        return false;
    }

    const storey = storeyOf(placed.items[0]);
    const extra = shape
        ? items.filter(
              (item) =>
                  !tagOf(item) &&
                  CONTENT.has(item.kind) &&
                  item.kind !== 'room' &&
                  storeyOf(item) === storey &&
                  inside(middleOf(item), shape.outline),
          )
        : [];
    const now = new Map(
        items
            .filter((item) => item.kind === 'wall')
            .map((item) => [item.id, item.plan as WallPart]),
    );
    const after = new Map(now);

    for (const id of again.remove) {
        after.delete(id);
    }

    for (const item of again.add) {
        if (item.kind === 'wall') {
            after.set(item.id, item.plan as WallPart);
        }
    }

    return !same(
        signed([...placed.items, ...extra], (id) => now.get(id) ?? null),
        signed(again.add, (id) => after.get(id) ?? null),
    );
}

/** The room on the plan a room put down is: the one its name is in. */
export const shapeOf = (rooms: RoomShape[], placed: Placed): RoomShape | null =>
    rooms.find((room) =>
        room.labels.some((label) =>
            placed.items.some((item) => item.id === label.id),
        ),
    ) ?? null;
