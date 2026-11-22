// A room type put down on a plan (#187), and put down again when it is
// updated: its pieces made new and tagged, walls already there shared, not
// doubled (merge.ts); where a room put down stands now, and what replaces it.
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
    pointAlong,
    project,
    storeyOf,
    wallBox,
} from './model';
import type { Placed, RoomType, RoomTypeTag, Turn } from './roomTypeModel';
import { CONTENT, dot, inBody, round, rounded, tagOf } from './roomTypeModel';
import { laidOut, turnedSize } from './roomTypeTurn';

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
