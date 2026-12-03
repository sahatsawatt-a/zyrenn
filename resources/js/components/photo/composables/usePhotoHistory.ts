import { computed, ref } from 'vue';
import type { Ref } from 'vue';
import type { PhotoEdit } from '@/lib/photo';
import { stepName } from '@/lib/photo/steps';

// The photo editor's undo and redo: each step is the edit and the ratio its
// crop is held to, and what it is called in the history.

type Step = { edit: PhotoEdit; ratio: string; name: string };

export function usePhotoHistory(edit: Ref<PhotoEdit>, ratio: Ref<string>) {
    const history = ref<Step[]>([]);
    const at = ref(0);

    /**
     * Keep where the edit has got to, as one step to go back over: called
     * `name`, or by how it differs from the step before.
     */
    const record = (name?: string) => {
        const last = history.value[at.value];

        if (
            last &&
            last.ratio === ratio.value &&
            JSON.stringify(last.edit) === JSON.stringify(edit.value)
        ) {
            return;
        }

        history.value = [
            ...history.value.slice(0, at.value + 1),
            {
                edit: edit.value,
                ratio: ratio.value,
                name:
                    name ?? (last ? stepName(last.edit, edit.value) : 'Opened'),
            },
        ];
        at.value = history.value.length - 1;
    };

    /** Back, or on again, to a step. */
    const goTo = (step: number) => {
        const found = history.value[step];

        if (found) {
            at.value = step;
            edit.value = found.edit;
            ratio.value = found.ratio;
        }
    };

    /** A picture opened: its history starts afresh from where it was left. */
    const restart = (from: PhotoEdit) => {
        history.value = [{ edit: from, ratio: 'free', name: 'Opened' }];
        at.value = 0;
    };

    const steps = computed(() => history.value.map(({ name }) => name));
    const canUndo = computed(() => at.value > 0);
    const canRedo = computed(() => at.value < history.value.length - 1);
    const undo = () => canUndo.value && goTo(at.value - 1);
    const redo = () => canRedo.value && goTo(at.value + 1);

    return { record, restart, steps, at, goTo, canUndo, canRedo, undo, redo };
}
