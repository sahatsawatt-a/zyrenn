// A change to a floor plan's pieces made on its board as one step to undo
// (#187): pieces taken away, walls and doors changed, pieces put down -- each
// box fitted to its drawing after. Unlike the board's own remove, a door in a
// wall taken away is left for the change to move, not taken with it: a room
// put down again gives its neighbours' doors back to the walls there.
import type { useBoard } from '@/features/boards/canvas/useBoard';
import type { Item, ItemKind } from '@/features/boards/model/items';
import type { Merged } from './merge';
import type { OpeningPart, PlanItem, WallPart } from './model';

type Board = ReturnType<typeof useBoard>;

export type PlanChange = {
    remove?: Iterable<string>;
    walls?: Map<string, WallPart>;
    openings?: Map<string, OpeningPart>;
    add?: PlanItem[];
};

/** A change made on the board; answers the items put down. */
export function applyChange(
    board: Board,
    change: PlanChange,
    fit: (item: Item) => void,
    { step = true }: { step?: boolean } = {},
): Item[] {
    if (step) {
        board.commit();
    }

    const gone = new Set(change.remove ?? []);

    if (gone.size) {
        board.items.value = board.items.value.filter(
            (item) => !gone.has(item.id),
        );
    }

    const added: Item[] = [];

    for (const one of change.add ?? []) {
        const item = board.makeItem(one.kind as ItemKind, 0, 0);
        Object.assign(item, JSON.parse(JSON.stringify(one)));
        board.items.value.push(item);
        added.push(item);
    }

    // Walls first, then what is in them, each fitted to its drawing
    for (const item of board.items.value) {
        const wall = change.walls?.get(item.id);

        if (wall) {
            item.plan = wall;
            fit(item);
        }
    }

    for (const item of board.items.value) {
        const gap = change.openings?.get(item.id);

        if (gap) {
            item.plan = gap;
        }

        if (gap || added.includes(item)) {
            fit(item);
        }
    }

    return added;
}

/** Walls merged (merge.ts) as a change: the far pieces of split walls made walls of their own. */
export const mergedChange = (merged: Merged): PlanChange => ({
    remove: merged.removed,
    walls: merged.changed,
    openings: merged.openings,
    add: merged.added.map((piece) => ({
        id: piece.id,
        kind: 'wall',
        x: 0,
        y: 0,
        width: 0,
        height: 0,
        rotation: 0,
        text: '',
        plan: piece.plan,
    })),
});
