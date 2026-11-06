<script setup lang="ts">
import { computed, useTemplateRef } from 'vue';
import DocView from '@/features/chat/components/DocView.vue';
import type { Answer, Mark, ShownQuestion } from '../lib/exercises';

// A fill-in-the-blanks question as it is done: its words with a box in each
// gap, in order, so Tab goes from one to the next. A box grows with what is
// typed and wraps with the words on a phone. Enter goes to the next box, and
// from the last checks it when answers show as each is answered. Once marked
// with the answers shown, each box says whether it was right.
const props = defineProps<{
    question: ShownQuestion;
    answer: Answer | undefined;
    mark: Mark | undefined;
    locked: boolean;
    checks: boolean;
}>();

const emit = defineEmits<{
    answer: [answer: Answer];
    check: [];
}>();

const count = computed(() => props.question.blanks?.length ?? 0);

/** What is typed in each, in order: an answer is a list of them. */
const typed = computed<string[]>(() =>
    Array.from({ length: count.value }, (_, at) =>
        Array.isArray(props.answer) && typeof props.answer[at] === 'string'
            ? props.answer[at]
            : '',
    ),
);

const type = (at: number, value: string) => {
    if (props.locked) return;

    const now = [...typed.value];
    now[at] = value;
    emit('answer', now);
};

const root = useTemplateRef<HTMLElement>('root');

const next = (at: number) => {
    const box = root.value?.querySelector<HTMLInputElement>(
        `[data-blank="${at + 1}"]`,
    );

    if (box) {
        box.focus();
    } else if (
        props.checks &&
        !props.locked &&
        typed.value.every((one) => one.trim() !== '')
    ) {
        emit('check');
    }
};

/** Right or not, once said: each blank's own, or the whole when right. */
const look = (at: number) => {
    const right = props.mark?.blanks?.[at] ?? (props.mark?.right || undefined);

    return right === undefined
        ? ''
        : right
          ? 'ex-blank-right'
          : 'ex-blank-wrong';
};

const width = (at: number) =>
    `${Math.min(24, Math.max(5, (typed.value[at]?.length ?? 0) + 2))}ch`;
</script>

<template>
    <div ref="root" class="ex-blanks" data-test="exercise-blanks">
        <DocView v-if="question.prompt" :doc="question.prompt" full>
            <template #blank="{ n }">
                <input
                    :value="typed[n]"
                    :data-blank="n"
                    :aria-label="`Blank ${n + 1}`"
                    :inputmode="
                        question.blanks?.[n]?.kind === 'number'
                            ? 'decimal'
                            : 'text'
                    "
                    class="ex-blank"
                    :class="look(n)"
                    :style="{ width: width(n) }"
                    :readonly="locked"
                    autocomplete="off"
                    autocapitalize="off"
                    spellcheck="false"
                    maxlength="500"
                    data-test="exercise-blank"
                    @input="type(n, ($event.target as HTMLInputElement).value)"
                    @keydown.enter.prevent="next(n)"
                />
            </template>
        </DocView>
    </div>
</template>

<style scoped>
.ex-blanks :deep(p) {
    line-height: 2.1;
}

.ex-blank {
    display: inline-block;
    max-width: 100%;
    height: 1.9em;
    margin: 0 0.15em;
    padding: 0 0.4em;
    vertical-align: baseline;
    font: inherit;
    border: 1px solid var(--input);
    border-radius: 0.375rem;
    background-color: var(--background);
    transition: border-color 0.15s;
}

.ex-blank:focus-visible {
    outline: 2px solid var(--ring);
    outline-offset: 1px;
}

.ex-blank-right {
    border-color: var(--success);
    background-color: color-mix(in oklch, var(--success) 12%, transparent);
}

.ex-blank-wrong {
    border-color: var(--destructive);
    background-color: color-mix(in oklch, var(--destructive) 12%, transparent);
}
</style>
