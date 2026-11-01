import { computed, ref } from 'vue';
import type { Ref } from 'vue';
import type { PhotoEdit } from '@/lib/photo';

// The photo editor's undo and redo: each step is the edit and the ratio its
// crop is held to.

type Step = { edit: PhotoEdit; ratio: string };

export function usePhotoHistory(edit: Ref<PhotoEdit>, ratio: Ref<string>) {
    const history = ref<Step[]>([]);
    const at = ref(0);

    /** Keep where the edit has got to, as one step to go back over. */
    const record = () => {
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
            { edit: edit.value, ratio: ratio.value },
        ];
        at.value = history.value.length - 1;
    };

    const goTo = (step: number) => {
        at.value = step;
        edit.value = history.value[step].edit;
        ratio.value = history.value[step].ratio;
    };

    /** A picture opened: its history starts afresh from where it was left. */
    const restart = (from: PhotoEdit) => {
        history.value = [{ edit: from, ratio: 'free' }];
        at.value = 0;
    };

    const canUndo = computed(() => at.value > 0);
    const canRedo = computed(() => at.value < history.value.length - 1);
    const undo = () => canUndo.value && goTo(at.value - 1);
    const redo = () => canRedo.value && goTo(at.value + 1);

    return { record, restart, canUndo, canRedo, undo, redo };
}
