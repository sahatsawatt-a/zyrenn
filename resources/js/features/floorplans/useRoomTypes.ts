// Room types on a floor plan's page (#187): the types offered (the user's
// own, and the project's on its plan), a room kept as one, one put down --
// following its type or as a copy -- turned, flipped, switched between the
// two, reset, and the type updated from a room (its other rooms on this plan
// follow at once; the server puts down those on other plans). Walls lying on
// each other made one (merge.ts) is here too, as it is the same kind of
// change. Given by the canvas to its plan's panels.
import { inject, provide, ref, shallowRef } from 'vue';
import type { InjectionKey } from 'vue';
import { toast } from 'vue-sonner';
import { headers, problem } from '@/features/boards/canvas/useMyShapes';
import type { useBoard } from '@/features/boards/canvas/useBoard';
import type { Item } from '@/features/boards/model/items';
import { newId } from '@/features/boards/model/items';
import { destroy, update as rename } from '@/routes/board-shapes';
import { index, store } from '@/routes/boards/room-types';
import { update } from '@/routes/room-types';
import type { PlanContext } from './context';
import type { RoomShape } from './geometry';
import { mergeWalls, overlapping } from './merge';
import type { MergeWall } from './merge';
import type { PlanItem, Point, WallPart } from './model';
import { storeyOf } from './model';
import { applyChange, mergedChange } from './planChanges';
import type { Placed, RoomType, Turn, TypeItem } from './roomTypes';
import {
    changedHere,
    laidOut,
    placedRooms,
    placeRoomType,
    replaced,
    roomTypeOf,
    shapeOf,
    tagOf,
    turnedSize,
    untransformItems,
    whereNow,
} from './roomTypes';

type Board = ReturnType<typeof useBoard>;

export type Armed = { type: RoomType; turn: Turn; flip: boolean };

type Options = {
    board: Board;
    plan: PlanContext;
    /** The board's ref, for the types offered on it. */
    boardRef: () => string | null;
    /** Whether the person may change the plan. */
    editable: () => boolean;
    /** Fits a plan piece's box to its drawing. */
    fit: (item: Item) => void;
    /** A picture of a part of the board, for a type's card. */
    picture: (box: {
        x: number;
        y: number;
        width: number;
        height: number;
    }) => string | null;
    /** How near counts, in board units, at the zoom shown. */
    reach: () => number;
    /** Kept for the project: whether the board is a project's that the person may keep types for. */
    forProject: () => boolean;
};

const KEY: InjectionKey<ReturnType<typeof makeRoomTypes>> =
    Symbol('room-types');

function makeRoomTypes(o: Options) {
    const types = ref<RoomType[]>([]);
    const loaded = ref(false);
    /** Rooms put down from the Rooms tab follow their type, or are copies. */
    const follow = ref(true);
    const armed = ref<Armed | null>(null);
    /** The room about to go down, where the pointer is. */
    const ghost = shallowRef<{
        items: TypeItem[];
        at: Point;
        width: number;
        height: number;
    } | null>(null);
    const busy = ref(false);

    const storey = () => o.plan.storey.value;
    const items = () => o.board.items.value as unknown as PlanItem[];
    const typeOf = (ref: string) =>
        types.value.find((one) => one.ref_id === ref) ?? null;
    const wallsHere = (except: Set<string> = new Set()): MergeWall[] =>
        items().filter(
            (item) =>
                item.kind === 'wall' &&
                !!item.plan &&
                storeyOf(item) === storey() &&
                !except.has(item.id),
        ) as MergeWall[];
    /** The storey a stair climbs to: the next one up. */
    const above = () => {
        const storeys = [...o.plan.settings.value.storeys].sort(
            (m, n) => m.elevation - n.elevation,
        );
        const here = storeys.findIndex((one) => one.id === storey());

        return storeys[here + 1]?.id ?? null;
    };

    async function load() {
        const board = o.boardRef();

        if (!board) {
            return;
        }

        const response = await fetch(index.url(board), { headers: headers() });

        if (response.ok) {
            types.value = (await response.json()).types;
            loaded.value = true;
            catchUp();
        }
    }

    // ------------------------------------------------------------ Keeping
    /** The room on the plan a room's name is in. */
    const shapeOfLabel = (label: string): RoomShape | null =>
        o.plan.shape.value.rooms.find((room) =>
            room.labels.some((one) => one.id === label),
        ) ?? null;

    /**
     * A room kept as a type: its walls cut to it, its doors, what is in it.
     * The room on the plan becomes the type's first, following it.
     */
    async function save(
        label: string,
        name: string,
        forProject: boolean,
    ): Promise<RoomType | null> {
        const shape = shapeOfLabel(label);
        const board = o.boardRef();

        if (!shape || !board) {
            toast.error(
                'Close the room with walls first: it is kept from the space they close.',
            );

            return null;
        }

        const made = roomTypeOf(shape, items(), storey(), {
            thickness: o.plan.settings.value.interior,
        });

        if (!made) {
            return null;
        }

        busy.value = true;

        try {
            const response = await fetch(store.url(board), {
                method: 'POST',
                headers: headers(),
                body: JSON.stringify({
                    name,
                    items: made.items,
                    width: made.width,
                    height: made.height,
                    preview: o.picture({
                        x: made.at.x - 20,
                        y: made.at.y - 20,
                        width: made.width + 40,
                        height: made.height + 40,
                    }),
                    for_project: forProject,
                }),
            });

            if (!response.ok) {
                toast.error(
                    await problem(response, 'The room could not be kept.'),
                );

                return null;
            }

            const type: RoomType = await response.json();
            types.value = [...types.value, type].sort((a, b) =>
                a.name.localeCompare(b.name),
            );

            // The room itself put down again from it, the same, now following it
            const remove = new Set(made.from);
            const add = placeRoomType(
                type,
                {
                    at: made.at,
                    turn: 0,
                    flip: false,
                    follow: true,
                    storey: storey(),
                    above: above(),
                    of: `r${newId()}`,
                },
                wallsHere(remove),
                newId,
            );
            const done = applyChange(o.board, { remove, add }, o.fit);
            pick(done);
            toast.success(`“${type.name}” is under Rooms, to put on any plan.`);

            return type;
        } finally {
            busy.value = false;
        }
    }

    // ---------------------------------------------------------- Putting down
    /** A type picked in the Rooms tab: the next click puts it down; picked again, put away. */
    const arm = (type: RoomType) => {
        armed.value =
            armed.value?.type.ref_id === type.ref_id
                ? null
                : { type, turn: 0, flip: false };
        ghost.value = null;
    };
    const disarm = () => {
        armed.value = null;
        ghost.value = null;
    };
    const turnArmed = () => {
        if (armed.value) {
            armed.value = {
                ...armed.value,
                turn: ((armed.value.turn + 90) % 360) as Turn,
            };
        }
    };
    const flipArmed = () => {
        if (armed.value) {
            armed.value = { ...armed.value, flip: !armed.value.flip };
        }
    };

    /** Where it goes with the pointer at its middle: its corners caught on walls' ends and lines near. */
    function snapped(pointer: Point, one: Armed): Point {
        const size = turnedSize(one.type.width, one.type.height, one.turn);
        const at = {
            x: pointer.x - size.width / 2,
            y: pointer.y - size.height / 2,
        };
        const laid = laidOut(one.type, at, one.turn, one.flip).filter(
            (item) => item.kind === 'wall',
        );
        const corners = laid.flatMap((item) => [
            item.plan.a as Point,
            item.plan.b as Point,
        ]);
        const xs: number[] = [];
        const ys: number[] = [];

        for (const wall of wallsHere()) {
            const { a, b } = wall.plan;
            xs.push(a.x, b.x);
            ys.push(a.y, b.y);
        }

        const reach = o.reach();
        const best = (mine: number[], theirs: number[]) => {
            let shift: number | null = null;

            for (const m of mine) {
                for (const t of theirs) {
                    if (
                        Math.abs(t - m) <= reach &&
                        (shift === null || Math.abs(t - m) < Math.abs(shift))
                    ) {
                        shift = t - m;
                    }
                }
            }

            return shift;
        };
        const dx =
            best(
                corners.map((p) => p.x),
                xs,
            ) ?? Math.round(at.x / 5) * 5 - at.x;
        const dy =
            best(
                corners.map((p) => p.y),
                ys,
            ) ?? Math.round(at.y / 5) * 5 - at.y;

        return {
            x: Math.round((at.x + dx) * 100) / 100,
            y: Math.round((at.y + dy) * 100) / 100,
        };
    }

    const hover = (pointer: Point) => {
        const one = armed.value;

        if (!one) {
            ghost.value = null;

            return;
        }

        const at = snapped(pointer, one);
        ghost.value = {
            items: laidOut(one.type, at, one.turn, one.flip),
            at,
            ...turnedSize(one.type.width, one.type.height, one.turn),
        };
    };

    /** The armed type put down at the pointer; it stays armed for the next. */
    const put = (pointer: Point) => {
        const one = armed.value;

        if (!one || !o.editable()) {
            return;
        }

        const at = snapped(pointer, one);
        const add = placeRoomType(
            one.type,
            {
                at,
                turn: one.turn,
                flip: one.flip,
                follow: follow.value,
                storey: storey(),
                above: above(),
                of: `r${newId()}`,
            },
            wallsHere(),
            newId,
        );
        pick(applyChange(o.board, { add }, o.fit));
    };

    /** Its name picked, to see it in the panel. */
    const pick = (done: Item[]) => {
        const name = done.find((item) => item.kind === 'room');

        if (name) {
            o.board.select([name.id]);
        }
    };

    // ------------------------------------------------- A room put down
    const placed = (of: string): Placed | null =>
        placedRooms(items()).get(of) ?? null;

    /** A room put down again from its type, as asked: one step to undo. */
    function again(
        of: string,
        change: Parameters<typeof replaced>[3],
        type?: RoomType | null,
        step = true,
    ) {
        const one = placed(of);
        const kind = type ?? (one ? typeOf(one.tag.ref) : null);

        if (!one || !kind) {
            return false;
        }

        const made = replaced(items(), of, kind, change, newId);

        if (!made) {
            return false;
        }

        const wasPicked = o.board.selection.value.some((id) =>
            made.remove.includes(id),
        );
        const done = applyChange(o.board, made, o.fit, { step });

        if (wasPicked) {
            pick(done);
        }

        return true;
    }

    /** Turned a quarter clockwise, about its middle. */
    const turn = (of: string) => {
        const one = placed(of);

        if (one) {
            again(of, { turn: ((one.tag.turn + 90) % 360) as Turn });
        }
    };
    const flip = (of: string) => {
        const one = placed(of);

        if (one) {
            again(of, { flip: !one.tag.flip });
        }
    };
    /** Put down again as its type is now, its own changes left. */
    const reset = (of: string) => again(of, {});

    /** Following its type, or a copy on its own: a copy made follows from the type as it is now. */
    function setFollow(of: string, on: boolean) {
        const one = placed(of);

        if (!one) {
            return;
        }

        if (on) {
            again(of, { follow: true });

            return;
        }

        // A copy keeps everything as it is: only its pieces' tags say so
        o.board.updateEach(
            new Map(
                one.items.map((item) => [
                    item.id,
                    {
                        plan: {
                            ...(item.plan as object),
                            type: { ...tagOf(item)!, follow: false },
                        },
                    } as unknown as Partial<Item>,
                ]),
            ),
        );
    }

    /** Whether a room put down has been changed by hand since. */
    const changed = (of: string): boolean => {
        const one = placed(of);
        const kind = one ? typeOf(one.tag.ref) : null;

        return (
            !!one &&
            !!kind &&
            changedHere(
                items(),
                of,
                kind,
                shapeOf(o.plan.shape.value.rooms, one),
            )
        );
    };

    /**
     * The type made as this room now is: a new revision. The rooms following
     * it on this plan are put down again from it at once; those on other plans
     * by the server.
     */
    async function updateType(of: string) {
        const one = placed(of);
        const type = one ? typeOf(one.tag.ref) : null;
        const shape = one ? shapeOf(o.plan.shape.value.rooms, one) : null;
        const board = o.boardRef();

        if (!one || !type || !shape || !board) {
            return;
        }

        // Its sides keep the type's walls where it shares a thicker one
        const hints = laidOut(
            type,
            whereNow(one, type),
            one.tag.turn,
            one.tag.flip,
        )
            .filter((item) => item.kind === 'wall')
            .map((item) => item.plan as unknown as WallPart);
        const made = roomTypeOf(shape, items(), storey(), {
            thickness: o.plan.settings.value.interior,
            hints,
        });

        if (!made) {
            return;
        }

        const kept = untransformItems(
            made.items,
            made.width,
            made.height,
            one.tag.turn,
            one.tag.flip,
        );
        busy.value = true;

        try {
            const response = await fetch(update.url(type.ref_id), {
                method: 'PUT',
                headers: headers(),
                body: JSON.stringify({
                    items: kept.items,
                    width: kept.width,
                    height: kept.height,
                    board,
                    preview: o.picture({
                        x: made.at.x - 20,
                        y: made.at.y - 20,
                        width: made.width + 40,
                        height: made.height + 40,
                    }),
                }),
            });

            if (!response.ok) {
                toast.error(
                    await problem(response, 'The type could not be updated.'),
                );

                return;
            }

            const next: RoomType & {
                followed?: { plans: number; rooms: number };
            } = await response.json();
            types.value = types.value.map((t) =>
                t.ref_id === next.ref_id ? next : t,
            );

            // This room, from what it was made of; then the others following it here
            o.board.commit();
            const remove = new Set([
                ...one.items.map((item) => item.id),
                ...made.from,
            ]);
            const add = placeRoomType(
                next,
                {
                    at: made.at,
                    turn: one.tag.turn,
                    flip: one.tag.flip,
                    follow: true,
                    storey: storey(),
                    above: above(),
                    of,
                },
                wallsHere(remove),
                newId,
            );
            pick(applyChange(o.board, { remove, add }, o.fit, { step: false }));
            let here = 0;

            for (const [other, room] of placedRooms(items())) {
                if (
                    other !== of &&
                    room.tag.ref === next.ref_id &&
                    room.tag.follow
                ) {
                    again(other, {}, next, false);
                    here++;
                }
            }

            const away = next.followed?.rooms ?? 0;
            toast.success(
                `“${next.name}” updated${here || away ? `: ${here + away} other room${here + away === 1 ? '' : 's'} following it${away ? `, ${away} on other plans` : ''}` : ''}.`,
            );
        } finally {
            busy.value = false;
        }
    }

    /** Rooms following a type that has changed since they were put down: put down again, once. */
    function catchUp() {
        if (!o.editable()) {
            return;
        }

        const stale = [...placedRooms(items())].filter(([, room]) => {
            const type = typeOf(room.tag.ref);

            return room.tag.follow && !!type && type.revision > room.tag.rev;
        });

        if (!stale.length) {
            return;
        }

        o.board.commit();

        for (const [of] of stale) {
            again(of, {}, null, false);
        }

        toast.success(
            `${stale.length} room${stale.length === 1 ? '' : 's'} put down again from ${stale.length === 1 ? 'its' : 'their'} updated type.`,
        );
    }

    // ------------------------------------------------------------- Manage
    async function renameType(type: RoomType, name: string) {
        const response = await fetch(rename.url(type.ref_id), {
            method: 'PATCH',
            headers: headers(),
            body: JSON.stringify({ name }),
        });

        if (!response.ok) {
            toast.error(await problem(response, 'It could not be renamed.'));

            return;
        }

        types.value = types.value.map((one) =>
            one.ref_id === type.ref_id ? { ...one, name } : one,
        );
    }

    async function removeType(type: RoomType) {
        const response = await fetch(destroy.url(type.ref_id), {
            method: 'DELETE',
            headers: headers(),
        });

        if (!response.ok) {
            toast.error(await problem(response, 'It could not be deleted.'));

            return;
        }

        types.value = types.value.filter((one) => one.ref_id !== type.ref_id);

        if (armed.value?.type.ref_id === type.ref_id) {
            disarm();
        }
    }

    // ------------------------------------------------------- Merging walls
    /** How many pairs of walls lie on each other: among these, or all on the storey. */
    const overlaps = (among: Set<string> | null = null) =>
        overlapping(wallsHere(), among);

    /** Walls lying on each other made one: among these (and whatever lies on them), or all. */
    function merge(among: Set<string> | null = null) {
        const merged = mergeWalls(
            wallsHere(),
            items().filter(
                (item) =>
                    (item.kind === 'door' || item.kind === 'window') &&
                    storeyOf(item) === storey(),
            ) as never,
            { among, newId },
        );

        if (!merged.merges) {
            return 0;
        }

        applyChange(o.board, mergedChange(merged), o.fit);
        o.board.select([]);

        return merged.merges;
    }

    return {
        types,
        loaded,
        follow,
        armed,
        ghost,
        busy,
        load,
        save,
        arm,
        disarm,
        turnArmed,
        flipArmed,
        hover,
        put,
        placed,
        typeOf,
        turn,
        flip,
        reset,
        setFollow,
        changed,
        updateType,
        renameType,
        removeType,
        overlaps,
        merge,
        forProject: o.forProject,
        editable: o.editable,
    };
}

export type RoomTypes = ReturnType<typeof makeRoomTypes>;

/** Room types for the plan on this board, given to its panels. */
export function provideRoomTypes(o: Options): RoomTypes {
    const made = makeRoomTypes(o);
    provide(KEY, made);

    return made;
}

/** The plan's room types, where the canvas gave them; null on a board with none. */
export const useRoomTypes = (): RoomTypes | null => inject(KEY, null);

/** The room put down a piece belongs to, if any: for the panel. */
export const placedOf = (item: { plan?: unknown } | null): string | null =>
    item ? (tagOf(item)?.of ?? null) : null;
