import { computed } from 'vue';
import { futureSteps, pastSteps } from './useTableState';
import type { TableStep } from './useTableState';

/** The most steps kept to go back through. */
const MOST = 100;

/** Typing into one cell within this long is one step, not one for each letter. */
const TYPING_MS = 1000;

// Undo takes back one's own changes, each as a step that knows how to undo and
// redo itself, rather than putting back a picture of the whole table: in a table
// shared live, a picture would also take back what everyone else did since.
export function useTableHistory() {
    const record = (step: TableStep) => {
        pastSteps.value.push(step);

        if (pastSteps.value.length > MOST) {
            pastSteps.value.shift();
        }

        futureSteps.value = [];
    };

    /**
     * A cell changed from one value to another. `apply` puts a value in it and
     * saves it. More typing in the same cell joins the step already there, which
     * keeps the value it began with.
     */
    const recordCell = (
        key: string,
        before: unknown,
        after: unknown,
        apply: (value: unknown) => void,
    ) => {
        const last = pastSteps.value.at(-1);
        const now = Date.now();

        if (last?.typing?.key === key && now - last.typing.at < TYPING_MS) {
            last.typing.at = now;
            last.redo = () => apply(after);
            futureSteps.value = [];

            return;
        }

        record({
            undo: () => apply(before),
            redo: () => apply(after),
            typing: { key, at: now },
        });
    };

    const undo = () => {
        const step = pastSteps.value.pop();

        if (step) {
            step.typing = undefined;
            step.undo();
            futureSteps.value.push(step);
        }
    };

    const redo = () => {
        const step = futureSteps.value.pop();

        if (step) {
            step.redo();
            pastSteps.value.push(step);
        }
    };

    // A change that can't be taken back -- a column removed with what was in it --
    // means the steps before it may no longer fit the table, so they go
    const clear = () => {
        pastSteps.value = [];
        futureSteps.value = [];
    };

    return {
        record,
        recordCell,
        clear,
        undo,
        redo,
        canUndo: computed(() => pastSteps.value.length > 0),
        canRedo: computed(() => futureSteps.value.length > 0),
    };
}
