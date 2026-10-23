import { computed, ref, watch } from 'vue';
import type { Ref } from 'vue';

// A design's text as it was before each change, to step back and on
// through: a part dragged, a field set, a shape added. Changes close
// together -- a drag, a stepper held, typing -- are one step.

/** Changes this close in time, in ms, are one step. */
const JOINED_WITHIN = 800;

/** Steps kept, at most. */
const MOST = 100;

export function useTextHistory(text: Ref<string>) {
    const past = ref<string[]>([]);
    const future = ref<string[]>([]);
    let before = text.value;
    let last = 0;
    // The change undo or redo makes is not one to keep
    let stepping = false;

    watch(
        text,
        (now) => {
            if (stepping) {
                stepping = false;
            } else {
                const at = Date.now();

                if (at - last > JOINED_WITHIN || !past.value.length) {
                    past.value.push(before);
                    past.value.splice(0, past.value.length - MOST);
                }

                future.value = [];
                last = at;
            }

            before = now;
        },
        { flush: 'sync' },
    );

    const step = (from: Ref<string[]>, to: Ref<string[]>) => {
        const back = from.value.pop();

        if (back === undefined) {
            return;
        }

        to.value.push(text.value);
        // The next change starts a step of its own
        last = 0;

        if (back !== text.value) {
            stepping = true;
            text.value = back;
        }
    };

    return {
        canUndo: computed(() => past.value.length > 0),
        canRedo: computed(() => future.value.length > 0),
        undo: () => step(past, future),
        redo: () => step(future, past),
        /** Someone else's copy taken: what was before it is not this one's to undo. */
        forget: () => {
            past.value = [];
            future.value = [];
            before = text.value;
        },
    };
}
