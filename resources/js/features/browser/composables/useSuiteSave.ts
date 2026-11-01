// A suite kept as it is written: saved a moment after each change, each new
// step given its lasting id first, and the list of suites told its new name.

import { useDebounceFn } from '@vueuse/core';
import { ref } from 'vue';
import type { Ref } from 'vue';
import { toast } from 'vue-sonner';
import { ask } from '../http';
import { stepId } from '../steps';
import type { Suite, SuiteSummary } from '../types';

export type SaveStatus = 'saved' | 'saving' | 'unsaved' | 'error';

export function useSuiteSave(
    suite: Ref<Suite | null>,
    summaries: Ref<SuiteSummary[]>,
) {
    const status = ref<SaveStatus>('saved');
    let pending = false;

    async function saveNow() {
        if (!pending || !suite.value) {
            return;
        }

        pending = false;
        status.value = 'saving';
        const saving = suite.value;

        // Each step made here since the last save: given its own id now, once,
        // so the next save sends the same one and its history follows it
        for (const check of saving.checks) {
            for (const step of check.steps) {
                step.id ??= stepId();
            }
        }

        try {
            await ask(
                { url: saving.urls.update, method: 'patch' },
                { title: saving.title, checks: saving.checks },
            );
            status.value = pending ? 'unsaved' : 'saved';
            const listed = summaries.value.find(
                (one) => one.ref_id === saving.ref_id,
            );

            if (listed) {
                listed.title = saving.title;
                listed.checks = saving.checks.length;
            }
        } catch (problem) {
            status.value = 'error';
            toast.error((problem as Error).message);
        }
    }

    const saveSoon = useDebounceFn(saveNow, 700);
    const changed = () => {
        pending = true;
        status.value = 'unsaved';
        void saveSoon();
    };

    return { status, saveNow, changed };
}
