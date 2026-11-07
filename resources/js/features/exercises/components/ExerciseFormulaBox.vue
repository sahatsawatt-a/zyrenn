<script setup lang="ts">
import { Dices } from '@lucide/vue';
import { watchDebounced } from '@vueuse/core';
import { computed, ref } from 'vue';
import FormulaBox from '@/components/formula/FormulaBox.vue';
import { xsrfToken } from '@/lib/utils';
import { formulaCheck } from '@/routes/exercises';
import { exerciseOptions, exerciseSlips } from '../lib/formulaBox';
import type { Var } from '../lib/exercises';

// A question's formula -- its answer, a true or false, its "Only when" -- in
// the shared formula box: the values that change each try as chips and as
// typed, a name it hasn't pointed out with the value meant, and what it comes
// to on one draw of them, worked out by the server as a try would. "Other
// values" draws again. Enter doesn't break the line: a formula is one line.

defineOptions({ inheritAttrs: false });

const text = defineModel<string>({ required: true });

const props = withDefaults(
    defineProps<{
        // The exercise, for the server to work it out in
        exercise: string;
        vars: Record<string, Var> | undefined;
        // The question's "Only when", which a draw keeps to; none for itself
        where?: string;
        placeholder?: string;
        boxTest: string;
        resultTest: string;
    }>(),
    { where: '', placeholder: '' },
);

const names = computed(() => Object.keys(props.vars ?? {}));
const slips = computed(() => exerciseSlips(text.value, names.value));

const functions = ref<Record<string, string>>({});
const answer = ref<{
    problem: string | null;
    values: string | null;
    value: unknown;
} | null>(null);
const draw = ref(1);
let asked = 0;

const check = async () => {
    const mine = ++asked;

    try {
        const response = await fetch(formulaCheck(props.exercise).url, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                Accept: 'application/json',
                'X-Requested-With': 'XMLHttpRequest',
                'X-XSRF-TOKEN': xsrfToken(),
            },
            body: JSON.stringify({
                expression: text.value,
                vars: props.vars ?? {},
                where: props.where,
                draw: draw.value,
            }),
        });

        if (!response.ok || mine !== asked) {
            return;
        }

        const next = await response.json();
        functions.value = next.functions ?? {};
        answer.value = {
            problem: next.problem,
            values: next.values,
            value: next.value,
        };
    } catch {
        // Offline for a moment: the box still writes, the answer waits
    }
};

watchDebounced(
    () => [
        text.value,
        JSON.stringify(props.vars ?? {}),
        props.where,
        draw.value,
    ],
    check,
    { debounce: 400, immediate: true },
);

const shown = (value: unknown): string => {
    if (value === true) {
        return 'true';
    }

    if (value === false) {
        return 'false';
    }

    return value === null || value === undefined || value === ''
        ? 'nothing'
        : String(value);
};

const worthShowing = computed(() => !!text.value.trim() && !slips.value.length);
</script>

<template>
    <FormulaBox
        v-model="text"
        v-bind="$attrs"
        :options="exerciseOptions(names)"
        :chips="exerciseOptions(names).filter((one) => one.kind === 'value')"
        :functions="functions"
        :slips="slips"
        :problem="worthShowing ? (answer?.problem ?? null) : null"
        :rows="1"
        :placeholder="placeholder"
        enter-saves
        :box-test="boxTest"
        :problem-test="`${resultTest}-problem`"
    >
        <!-- What it comes to on one draw, and another draw at a click -->
        <div
            v-if="worthShowing && answer && !answer.problem"
            class="text-muted-foreground flex min-w-0 flex-wrap items-center gap-x-2 text-xs font-normal"
        >
            <p class="min-w-0 break-words" :data-test="resultTest">
                {{ answer.values ? `With ${answer.values}:` : 'Comes to:' }}
                <span class="text-foreground font-mono font-medium">{{
                    shown(answer.value)
                }}</span>
            </p>
            <button
                v-if="answer.values"
                type="button"
                class="hover:text-foreground inline-flex items-center gap-1 underline-offset-2 hover:underline"
                :data-test="`${resultTest}-again`"
                @click="draw++"
            >
                <Dices class="size-3.5" /> Other values
            </button>
        </div>
    </FormulaBox>
</template>
