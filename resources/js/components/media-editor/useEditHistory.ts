import { computed, ref, watch } from 'vue';
import type { Ref } from 'vue';
import type { MediaEdit } from '@/lib/mediaEdit';

// The video editor's Undo: each step the edit was before, the last fifty,
// and whether it is changed from what it was when opened.

export function useEditHistory(edit: Ref<MediaEdit | null>) {
    // What it was when opened, and each step before, for Undo -- set as it opens
    let started = '';
    const steps = ref<string[]>([]);
    let last = '';

    const changed = computed(
        () => edit.value !== null && JSON.stringify(edit.value) !== started,
    );

    watch(
        edit,
        (now, before) => {
            const json = JSON.stringify(now);

            if (before && last && json !== last) {
                steps.value = [...steps.value.slice(-49), last];
            }

            last = json;
        },
        { deep: true },
    );

    /** Back one step: whether there was one. */
    function undo(): boolean {
        const before = steps.value.pop();

        if (before) {
            last = before;
            edit.value = JSON.parse(before);
        }

        return !!before;
    }

    return {
        steps,
        changed,
        undo,
        /** No steps back, as it starts opening. */
        forget() {
            steps.value = [];
        },
        /** What it is now is what it was when opened. */
        begin() {
            started = JSON.stringify(edit.value);
        },
    };
}
