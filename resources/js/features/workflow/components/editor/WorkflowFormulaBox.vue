<script setup lang="ts">
import { watchDebounced } from '@vueuse/core';
import { computed, ref } from 'vue';
import FormulaBox from '@/components/formula/FormulaBox.vue';
import { runData } from '@/features/workflow/composables/useTestData';
import type { Sample } from '@/features/workflow/composables/useTestData';
import {
    workflowChips,
    workflowOptions,
    workflowSlips,
} from '@/features/workflow/formulaBox';
import { xsrfToken } from '@/lib/utils';
import { formulaCheck } from '@/routes/workflows';

// A step's formula, or a template with {{ formulas }} in it, in the shared
// formula box: the test data's names offered as it is typed and as chips, a
// root or a value mistyped pointed out, and what it comes to on that test
// data -- worked out by the server as a run would, nothing run or kept.
// Attributes given to it (data-takes-data, an aria-label) go on the box, so
// a name clicked or dragged from the test data still lands in it.

defineOptions({ inheritAttrs: false });

const text = defineModel<string>({ required: true });

const props = withDefaults(
    defineProps<{
        kind: 'formula' | 'template';
        samples?: Sample[];
        // The workflow, for the server to work it out in
        workflow: string | null;
        rows?: number;
        placeholder?: string;
        id?: string;
        disabled?: boolean;
        // Chips only where there is room: a step's main settings
        chips?: boolean;
    }>(),
    { samples: () => [], rows: 1, placeholder: '', chips: true },
);

const functions = ref<Record<string, string>>({});
const answer = ref<{
    worked: boolean;
    value: unknown;
    problem: string | null;
} | null>(null);
let asked = 0;

const reached = computed(() => props.samples.some((one) => one.reached));
const slips = computed(() =>
    workflowSlips(text.value, props.samples, props.kind === 'template'),
);

const check = async () => {
    if (!props.workflow) {
        return;
    }

    const mine = ++asked;

    try {
        const response = await fetch(formulaCheck(props.workflow).url, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                Accept: 'application/json',
                'X-Requested-With': 'XMLHttpRequest',
                'X-XSRF-TOKEN': xsrfToken(),
            },
            body: JSON.stringify({
                expression: text.value,
                kind: props.kind,
                ...runData(props.samples),
            }),
        });

        if (!response.ok || mine !== asked) {
            return;
        }

        const next = await response.json();
        functions.value = next.functions ?? {};
        answer.value = {
            worked: next.worked,
            value: next.value,
            problem: next.problem,
        };
    } catch {
        // Offline for a moment: the box still writes, the answer waits
    }
};

watchDebounced(
    () => [text.value, JSON.stringify(runData(props.samples))],
    check,
    { debounce: 400, immediate: true },
);

// A template with no {{ }} is plain words: nothing to work out
const worthShowing = computed(
    () =>
        !!text.value.trim() &&
        (props.kind === 'formula' || text.value.includes('{{')),
);

const shown = (value: unknown): string => {
    if (value === null || value === undefined || value === '') {
        return 'nothing';
    }

    if (typeof value === 'string') {
        return value;
    }

    if (typeof value === 'number') {
        return value.toLocaleString(undefined, { maximumFractionDigits: 6 });
    }

    return JSON.stringify(value);
};
</script>

<template>
    <FormulaBox
        :id="id"
        v-model="text"
        v-bind="$attrs"
        :options="workflowOptions(samples)"
        :chips="chips && !disabled ? workflowChips(samples) : []"
        :functions="functions"
        :slips="slips"
        :problem="worthShowing && reached ? (answer?.problem ?? null) : null"
        dotted
        :template="kind === 'template'"
        :rows="rows"
        :placeholder="placeholder"
        :disabled="disabled"
        box-test="workflow-formula"
        problem-test="workflow-formula-problem"
    >
        <!-- What it comes to on the test data, as a run would work it out -->
        <p
            v-if="worthShowing && !slips.length"
            class="text-muted-foreground min-w-0 text-xs break-words"
            data-test="workflow-formula-result"
        >
            <template v-if="!reached">
                Run it once, or choose a run in the test data, to see what it
                comes to.
            </template>
            <template v-else-if="answer?.worked">
                On the test data:
                <span class="text-foreground font-mono font-medium">{{
                    shown(answer.value)
                }}</span>
            </template>
        </p>
    </FormulaBox>
</template>
