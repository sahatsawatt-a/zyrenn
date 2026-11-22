// Walls lying on each other made one (#187): a room built inside a warehouse
// whose wall runs where the warehouse's does keeps the warehouse's, and loses
// its own there. Of two walls on each other the stronger is kept -- an outside
// wall over an inside one, then the thicker, then the longer -- and the other
// is cut back to what the kept one doesn't cover: taken away whole, shortened,
// or split in two. Its doors and windows go into the wall kept, and the walls
// that met it there are carried onto the kept one's line, so a room it closed
// stays closed. The same sums put a room type down against walls already
// there (roomTypes.ts), and the server's (App\Support\FloorPlan\WallMerge)
// do them for MCP and for rooms following a type.
import type { OpeningPart, Point, WallPart } from './model';
import {
    along,
    clampAt,
    leftOf,
    pointAlong,
    project,
    wallLength,
} from './model';

/** How much is let pass: pieces drawn by hand are a little off. */
export const SLACK = 2;
/** Walls within this many degrees of each other run the same way. */
const PARALLEL = Math.cos((3 * Math.PI) / 180);
/** Alongside for less than this, two walls only touch: end to end, at a corner. */
const TOUCH = 5;

const dot = (a: Point, b: Point) => a.x * b.x + a.y * b.y;
const minus = (a: Point, b: Point): Point => ({ x: a.x - b.x, y: a.y - b.y });
const round = (p: Point): Point => ({
    x: Math.round(p.x * 100) / 100,
    y: Math.round(p.y * 100) / 100,
});

/**
 * Where along `one` (from its a end) `other` lies on it: running the same
 * way, its line closer than their half thicknesses -- a wall a little askew
 * lies on it for part. Null where it doesn't.
 */
export function alongside(
    one: WallPart,
    other: WallPart,
): { from: number; to: number } | null {
    const d = along(one);

    if (Math.abs(dot(d, along(other))) < PARALLEL) {
        return null;
    }

    const n = leftOf(one);
    const l = wallLength(one);
    const ta = dot(minus(other.a, one.a), d);
    const tb = dot(minus(other.b, one.a), d);
    const oa = dot(minus(other.a, one.a), n);
    const ob = dot(minus(other.b, one.a), n);
    const reach = (one.thickness + other.thickness) / 2 - SLACK;
    let from = Math.max(0, Math.min(ta, tb));
    let to = Math.min(l, Math.max(ta, tb));

    if (Math.abs(tb - ta) > 1e-6) {
        // off(t) = oa + (ob - oa) (t - ta) / (tb - ta), kept within ±reach
        const slope = (ob - oa) / (tb - ta);

        if (Math.abs(slope) > 1e-9) {
            const at = (off: number) => ta + (off - oa) / slope;
            const [low, high] = [at(-reach), at(reach)].sort((m, k) => m - k);
            from = Math.max(from, low);
            to = Math.min(to, high);
        } else if (Math.abs(oa) >= reach) {
            return null;
        }
    }

    return to > from ? { from, to } : null;
}

/** Which of two walls is kept: an outside wall, then the thicker, then the longer. */
export const strength = (wall: WallPart): number =>
    (wall.exterior ? 1e9 : 0) + wall.thickness * 1e5 + wallLength(wall);

/** Where two lines cross: through p along d, through q along e. */
function crossing(p: Point, d: Point, q: Point, e: Point): Point | null {
    const det = d.x * e.y - d.y * e.x;

    if (Math.abs(det) < 1e-9) {
        return null;
    }

    const t = ((q.x - p.x) * e.y - (q.y - p.y) * e.x) / det;

    return { x: p.x + d.x * t, y: p.y + d.y * t };
}

export type MergeWall = { id: string; plan: WallPart };
export type MergeOpening = { id: string; plan: OpeningPart };

export type Merged = {
    /** Walls changed: shortened, or an end carried onto a kept wall's line. */
    changed: Map<string, WallPart>;
    /** Walls made: the far piece of one split in two. */
    added: MergeWall[];
    /** Walls taken away: wholly on another. */
    removed: Set<string>;
    /** Doors and windows moved: into the wall kept, or along their own piece. */
    openings: Map<string, OpeningPart>;
    /** How many times one wall was cut back to another. */
    merges: number;
};

type Options = {
    /**
     * Only pairs with at least one of these in them; left out, every pair
     * -- "merge all".
     */
    among?: Set<string> | null;
    /** A wall's ids for the far piece of one split in two. */
    newId: () => string;
    /** Kept over any wall not in it, whatever their strength: walls already there. */
    prefer?: Set<string>;
    /** The only walls whose ends may be carried onto a kept wall's line; left out, any. */
    movable?: Set<string>;
};

/**
 * Every pair of walls lying on each other (among those asked) made one: the
 * weaker cut back to what the stronger doesn't cover, its doors and windows
 * into the stronger, the walls that met it carried onto the stronger's line.
 */
export function mergeWalls(
    walls: MergeWall[],
    openings: MergeOpening[],
    { among = null, newId, prefer, movable }: Options,
): Merged {
    // A working copy, changed as it goes: each cut sees the ones before
    const live = new Map(walls.map((wall) => [wall.id, { ...wall.plan }]));
    const gaps = new Map(openings.map((one) => [one.id, { ...one.plan }]));
    const asked = among ? new Set(among) : null;
    const born = new Set<string>();
    const touched = new Set<string>();
    const movedGaps = new Set<string>();
    const removed = new Set<string>();
    let merges = 0;

    const rank = (id: string) =>
        (prefer?.has(id) ? 1e15 : 0) + strength(live.get(id)!);
    /** Of the two, the one cut back: the weaker; even, the later. */
    const weaker = (i: string, j: string) =>
        rank(i) < rank(j) || (rank(i) === rank(j) && i > j) ? i : j;

    /** Openings on a wall whose a end moved: kept where they were along it. */
    const keepGaps = (id: string, before: WallPart, after: WallPart) => {
        for (const [gid, gap] of gaps) {
            if (gap.wall !== id) {
                continue;
            }

            const at = project(after, pointAlong(before, gap.at)).at;

            if (Math.abs(at - gap.at) > 0.01) {
                gaps.set(gid, { ...gap, at: clampAt(after, gap.width, at) });
                movedGaps.add(gid);
            }
        }
    };

    const cut = (
        sid: string,
        eid: string,
        span: { from: number; to: number },
    ) => {
        const s = live.get(sid)!;
        const e = live.get(eid)!;
        const l = wallLength(s);
        const drop = Math.max(s.thickness, e.thickness);
        const keepHead = span.from > drop;
        const keepTail = l - span.to > drop;
        const from = keepHead ? span.from : 0;
        const to = keepTail ? span.to : l;
        const head: WallPart | null = keepHead
            ? { ...s, b: round(pointAlong(s, from)) }
            : null;
        const tail: WallPart | null = keepTail
            ? { ...s, a: round(pointAlong(s, to)) }
            : null;
        const tailId = keepTail && keepHead ? newId() : sid;
        const sd = along(s);
        const ed = along(e);
        const reversed = dot(sd, ed) < 0;

        // Its doors and windows: along their own piece, or into the kept wall
        for (const [gid, gap] of gaps) {
            if (gap.wall !== sid) {
                continue;
            }

            if (head && gap.at < from) {
                continue;
            }

            if (tail && gap.at > to) {
                gaps.set(gid, {
                    ...gap,
                    wall: tailId,
                    at: clampAt(tail, gap.width, gap.at - to),
                });
                movedGaps.add(gid);
                continue;
            }

            const at = project(e, pointAlong(s, gap.at)).at;
            gaps.set(gid, {
                ...gap,
                wall: eid,
                at: clampAt(e, gap.width, at),
                ...(reversed
                    ? {
                          hinge: gap.hinge === 'a' ? 'b' : 'a',
                          side: gap.side === 'left' ? 'right' : 'left',
                      }
                    : {}),
            });
            movedGaps.add(gid);
        }

        // The walls that met it where it goes: carried onto the kept one's line
        const reach = s.thickness / 2 + SLACK;

        for (const [wid, wall] of live) {
            if (wid === sid || wid === eid || (movable && !movable.has(wid))) {
                continue;
            }

            let next = wall;

            for (const end of ['a', 'b'] as const) {
                const at = project(s, wall[end]);

                if (
                    Math.abs(at.off) > reach ||
                    at.at < from - reach ||
                    at.at > to + reach ||
                    (head && at.at < from - SLACK) ||
                    (tail && at.at > to + SLACK)
                ) {
                    continue;
                }

                const onto = crossing(wall[end], along(wall), e.a, ed);

                const far = onto
                    ? Math.hypot(onto.x - wall[end].x, onto.y - wall[end].y)
                    : Infinity;

                // Already on the kept one's line, or too far off to be meant
                if (far < 0.01 || far > s.thickness + e.thickness + SLACK) {
                    continue;
                }

                next = { ...next, [end]: round(onto!) };
            }

            if (next !== wall) {
                keepGaps(wid, wall, next);
                live.set(wid, next);
                touched.add(wid);
            }
        }

        if (head && tail) {
            live.set(sid, head);
            live.set(tailId, tail);
            born.add(tailId);
            touched.add(sid);
            // The far piece is asked about as the wall it came from was
            if (asked?.has(sid)) {
                asked.add(tailId);
            }
            if (movable?.has(sid)) {
                movable.add(tailId);
            }
        } else if (head || tail) {
            live.set(sid, (head ?? tail)!);
            touched.add(sid);
        } else {
            live.delete(sid);
            removed.add(sid);
        }

        merges++;
    };

    // Cut by cut, until no two lie on each other: each cut changes what the
    // next sees (a split wall's pieces, a carried end)
    for (let guard = 0; guard < 10000; guard++) {
        let found: {
            s: string;
            e: string;
            span: { from: number; to: number };
        } | null = null;
        const ids = [...live.keys()];

        search: for (let i = 0; i < ids.length; i++) {
            for (let j = i + 1; j < ids.length; j++) {
                const [p, q] = [ids[i], ids[j]];

                if (asked && !asked.has(p) && !asked.has(q)) {
                    continue;
                }

                const s = weaker(p, q);
                const e = s === p ? q : p;
                const span = alongside(live.get(s)!, live.get(e)!);

                if (span && span.to - span.from > TOUCH) {
                    found = { s, e, span };
                    break search;
                }
            }
        }

        if (!found) {
            break;
        }

        cut(found.s, found.e, found.span);
    }

    const changed = new Map<string, WallPart>();

    for (const id of touched) {
        if (!born.has(id) && live.has(id)) {
            changed.set(id, live.get(id)!);
        }
    }

    const opened = new Map<string, OpeningPart>();

    for (const id of movedGaps) {
        opened.set(id, gaps.get(id)!);
    }

    return {
        changed,
        added: [...born]
            .filter((id) => live.has(id))
            .map((id) => ({ id, plan: live.get(id)! })),
        removed,
        openings: opened,
        merges,
    };
}

/** Whether any of these walls lies on another: what Merge would do something to. */
export function overlapping(
    walls: MergeWall[],
    among: Set<string> | null = null,
): number {
    let count = 0;

    for (let i = 0; i < walls.length; i++) {
        for (let j = i + 1; j < walls.length; j++) {
            if (among && !among.has(walls[i].id) && !among.has(walls[j].id)) {
                continue;
            }

            const span = alongside(walls[i].plan, walls[j].plan);

            if (span && span.to - span.from > TOUCH) {
                count++;
            }
        }
    }

    return count;
}
