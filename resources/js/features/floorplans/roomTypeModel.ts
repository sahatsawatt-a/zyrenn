// Room types (#187), what the rest share: a type as kept (its pieces at
// 0,0, on no storey), the tag each piece put down from one carries, and the
// small sums on pieces the making, turning, putting down and checking use.
import type { PlanItem, Point, WallPart } from './model';
import { project, wallLength } from './model';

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

export const round = (n: number) => Math.round(n * 100) / 100;
export const rounded = (p: Point): Point => ({ x: round(p.x), y: round(p.y) });
export const dot = (a: Point, b: Point) => a.x * b.x + a.y * b.y;
/** Kinds a type holds besides walls, doors and windows. */
export const CONTENT = new Set(['furniture', 'stair', 'room']);

/** A plan piece's tag, if it was put down from a type. */
export const tagOf = (item: { plan?: unknown }): RoomTypeTag | null =>
    ((item.plan as { type?: RoomTypeTag } | undefined)?.type as
        | RoomTypeTag
        | undefined) ?? null;

/** An item's plan part without what only the plan it is on says. */
export const own = (
    plan: unknown,
    also: string[] = [],
): Record<string, unknown> => {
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
export const inBody = (p: Point, wall: WallPart, slack = 0.5) => {
    const { at, off } = project(wall, p);
    const l = wallLength(wall);

    return (
        at >= -wall.thickness / 2 &&
        at <= l + wall.thickness / 2 &&
        Math.abs(off) <= wall.thickness / 2 + slack
    );
};
