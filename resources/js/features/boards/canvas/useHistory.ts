import { computed, shallowRef } from 'vue';
import type { Ref } from 'vue';
import type { Item } from '../model/items';

// A board's undo and redo (useBoard), and the copy of an item they keep.

/**
 * Undo that lives somewhere else: a shared board's, which takes back only
 * your own changes (see useBoardSync).
 */
export type BoardHistory = {
    commit: () => void;
    undo: () => void;
    redo: () => void;
    canUndo: Ref<boolean>;
    canRedo: Ref<boolean>;
};

// Not structuredClone: items.value holds Vue reactive proxies, which it
// refuses to clone. Items are flat, so a shallow copy plus the point list
// is the whole job.
export const copyItem = (item: Item): Item => ({
    ...item,
    points: [...item.points],
    ...(item.pressures ? { pressures: [...item.pressures] } : {}),
    // (a table's rows are its own, not shared with a copy of it)
    ...(item.rows ? { rows: item.rows.map((row) => ({ ...row })) } : {}),
    from: item.from ? { ...item.from } : null,
    to: item.to ? { ...item.to } : null,
});

/**
 * History is whole-board snapshots rather than a list of reversible commands:
 * a board this size is a few kilobytes of JSON, and it means a new tool cannot
 * forget to write its own undo step.
 */
export function useHistory(items: Ref<Item[]>, selection: Ref<string[]>) {
    const past: Item[][] = [];
    const future: Item[][] = [];

    const snapshot = (): Item[] => items.value.map(copyItem);

    // Set once the board is shared; everything below then asks it instead
    const shared = shallowRef<BoardHistory | null>(null);

    /** Call before any change that should be undoable. */
    const commit = () => {
        if (shared.value) {
            shared.value.commit();

            return;
        }

        past.push(snapshot());

        if (past.length > 60) {
            past.shift();
        }

        future.length = 0;
    };

    const undo = () => {
        if (shared.value) {
            shared.value.undo();

            return;
        }

        const previous = past.pop();

        if (!previous) {
            return;
        }

        future.push(snapshot());
        items.value = previous;
        selection.value = selection.value.filter((id) =>
            previous.some((item) => item.id === id),
        );
    };

    const redo = () => {
        if (shared.value) {
            shared.value.redo();

            return;
        }

        const next = future.pop();

        if (!next) {
            return;
        }

        past.push(snapshot());
        items.value = next;
    };

    const canUndo = computed(() =>
        shared.value ? shared.value.canUndo.value : past.length > 0,
    );
    const canRedo = computed(() =>
        shared.value ? shared.value.canRedo.value : future.length > 0,
    );

    /** Nothing to undo or redo: a board opened afresh. */
    const forget = () => {
        past.length = 0;
        future.length = 0;
    };

    /** Hands undo and redo to a shared board's own history. */
    const shareHistory = (history: BoardHistory) => {
        shared.value = history;
        forget();
    };

    return { commit, undo, redo, canUndo, canRedo, forget, shareHistory };
}
