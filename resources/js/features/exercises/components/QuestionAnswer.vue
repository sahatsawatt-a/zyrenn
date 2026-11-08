<script setup lang="ts">
import { ArrowDown, ArrowUp, Check, X } from '@lucide/vue';
import { computed } from 'vue';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
    SelectValue,
} from '@/components/ui/select';
import DocView from '@/features/chat/components/DocView.vue';
import type {
    Answer,
    Choice,
    Doc,
    Mark,
    ShownQuestion,
    Written,
} from '../lib/exercises';
import { points } from '../lib/partialMarks';

// One question's answer, as its kind takes it: an option, several, true or
// false, a number, words, an order put right with arrows, pairs chosen from
// a list, a written answer -- each big enough for a thumb. "Check" hands it
// to the server when answers show as each is answered; otherwise what is
// chosen is kept as it changes. Once marked, the right answer the server
// sent back shows on it. A written answer is always checked: the model
// answer comes back, and the doer says whether they had it. Blanks are typed
// in the words themselves (BlanksSentence): here only their Check and mark.
const props = defineProps<{
    question: ShownQuestion;
    answer: Answer | undefined;
    mark: Mark | undefined;
    locked: boolean;
    // Answered one at a time, each checked: a "Check" button where a choice
    // isn't one click
    checks: boolean;
    busy: boolean;
    // A written question's model answer, once the server has sent it
    model?: Doc;
}>();

const emit = defineEmits<{
    answer: [answer: Answer];
    check: [];
}>();

const solution = computed(() => props.mark?.solution);
// Not wholly right, but given part of its points
const partly = computed(
    () => !!props.mark && !props.mark.right && props.mark.points > 0,
);
const right = computed(() => solution.value?.right);

const textOf = (choice: Choice) => choice.text;

// ---- choices ----

const chosen = (id: string) =>
    props.question.kind === 'choice'
        ? props.answer === id
        : Array.isArray(props.answer) && props.answer.includes(id);

const choose = (id: string) => {
    if (props.locked) return;

    if (props.question.kind === 'choice') {
        emit('answer', id);

        if (props.checks) emit('check');

        return;
    }

    const now = Array.isArray(props.answer) ? [...props.answer] : [];
    emit(
        'answer',
        now.includes(id) ? now.filter((one) => one !== id) : [...now, id],
    );
};

/** How an option looks once marked: right, chosen and wrong, or neither. */
const optionLook = (id: string) => {
    if (!solution.value) {
        return props.mark && chosen(id)
            ? props.mark.right
                ? 'ex-right'
                : 'ex-wrong'
            : '';
    }

    const isRight = Array.isArray(right.value)
        ? (right.value as string[]).includes(id)
        : right.value === id;

    return isRight ? 'ex-right' : chosen(id) ? 'ex-wrong' : '';
};

// ---- true or false ----

const tell = (truth: boolean) => {
    if (props.locked) return;
    emit('answer', truth);

    if (props.checks) emit('check');
};

const truthLook = (truth: boolean) => {
    if (!props.mark) return '';

    if (solution.value) {
        return solution.value.right === truth
            ? 'ex-right'
            : props.answer === truth
              ? 'ex-wrong'
              : '';
    }

    return props.answer === truth
        ? props.mark.right
            ? 'ex-right'
            : 'ex-wrong'
        : '';
};

// ---- a number or words ----

const typed = computed({
    get: () => (typeof props.answer === 'string' ? props.answer : ''),
    set: (value: string | number) => emit('answer', String(value)),
});

// ---- written, then marked by the doer ----

const written = computed<Written | null>(() =>
    props.answer &&
    typeof props.answer === 'object' &&
    !Array.isArray(props.answer) &&
    typeof (props.answer as Partial<Written>).text === 'string'
        ? (props.answer as Written)
        : null,
);

const writing = computed({
    get: () => written.value?.text ?? '',
    set: (text: string) => emit('answer', { text }),
});

const say = (had: boolean) => {
    if (props.locked) return;
    emit('answer', { text: writing.value, had });
    emit('check');
};

const textArea =
    'bg-background dark:bg-input/30 w-full rounded-md border px-3 py-2 text-sm';

// ---- an order ----

const order = computed<Choice[]>(() => {
    const items = props.question.items ?? [];
    const ids = Array.isArray(props.answer) ? (props.answer as string[]) : [];

    return ids.length === items.length
        ? ids
              .map((id) => items.find((item) => item.id === id))
              .filter((item): item is Choice => !!item)
        : items;
});

const move = (from: number, by: number) => {
    const ids = order.value.map((item) => item.id);
    const to = from + by;

    if (props.locked || to < 0 || to >= ids.length) return;

    [ids[from], ids[to]] = [ids[to], ids[from]];
    emit('answer', ids);
};

const rightOrder = computed(() =>
    Array.isArray(right.value)
        ? (right.value as string[])
              .map((id) => props.question.items?.find((item) => item.id === id))
              .filter((item): item is Choice => !!item)
        : [],
);

// ---- pairs ----

const paired = computed<Record<string, string>>(() =>
    props.answer &&
    typeof props.answer === 'object' &&
    !Array.isArray(props.answer)
        ? (props.answer as Record<string, string>)
        : {},
);

const pair = (left: string, rid: unknown) => {
    if (props.locked || typeof rid !== 'string') return;
    emit('answer', { ...paired.value, [left]: rid });
};

const rightOf = (rid: string | undefined) =>
    props.question.rights?.find((one) => one.id === rid);

const rightPairs = computed(() =>
    right.value &&
    typeof right.value === 'object' &&
    !Array.isArray(right.value)
        ? (right.value as Record<string, string>)
        : null,
);

/** Whether there is enough to check: something chosen, typed, every pair. */
const ready = computed(() => {
    const answer = props.answer;

    switch (props.question.kind) {
        case 'choices':
            return Array.isArray(answer) && answer.length > 0;
        case 'number':
        case 'text':
            return typeof answer === 'string' && answer.trim() !== '';
        case 'written':
            return writing.value.trim() !== '';
        case 'blanks':
            return (
                Array.isArray(answer) &&
                answer.length === (props.question.blanks?.length ?? 0) &&
                answer.every((one) => String(one).trim() !== '')
            );
        case 'order':
            return true;
        case 'match':
            return (props.question.lefts ?? []).every(
                (left) => !!paired.value[left.id],
            );
        default:
            return answer !== undefined;
    }
});

const checkable = computed(() =>
    props.question.kind === 'written'
        ? !props.locked && !props.model
        : props.checks &&
          !props.locked &&
          !['choice', 'truefalse'].includes(props.question.kind),
);

const check = () => {
    if (!ready.value || props.busy) return;

    // Left as it came is an answer too: the order shown
    if (props.question.kind === 'order' && !Array.isArray(props.answer)) {
        emit(
            'answer',
            order.value.map((item) => item.id),
        );
    }

    emit('check');
};
</script>

<template>
    <div class="grid gap-2">
        <!-- One option, or several -->
        <div
            v-if="question.kind === 'choice' || question.kind === 'choices'"
            class="grid gap-1.5"
            :role="question.kind === 'choice' ? 'radiogroup' : 'group'"
        >
            <p
                v-if="question.kind === 'choices' && !locked"
                class="text-muted-foreground text-xs"
            >
                Choose every right one.
            </p>
            <button
                v-for="option in question.options"
                :key="option.id"
                type="button"
                class="ex-option"
                :class="optionLook(option.id)"
                :role="question.kind === 'choice' ? 'radio' : 'checkbox'"
                :aria-checked="chosen(option.id)"
                :disabled="locked"
                data-test="exercise-option"
                @click="choose(option.id)"
            >
                <span
                    class="ex-mark"
                    :class="{
                        'rounded-full': question.kind === 'choice',
                        'rounded-sm': question.kind === 'choices',
                        'ex-mark-on': chosen(option.id),
                    }"
                >
                    <Check
                        v-if="optionLook(option.id) === 'ex-right'"
                        class="size-3"
                    />
                    <X
                        v-else-if="optionLook(option.id) === 'ex-wrong'"
                        class="size-3"
                    />
                </span>
                <DocView v-if="textOf(option)" :doc="textOf(option)!" full />
            </button>
        </div>

        <!-- True or false -->
        <div
            v-else-if="question.kind === 'truefalse'"
            class="grid grid-cols-2 gap-1.5"
            role="radiogroup"
        >
            <button
                v-for="truth in [true, false]"
                :key="String(truth)"
                type="button"
                class="ex-option justify-center"
                :class="truthLook(truth)"
                role="radio"
                :aria-checked="answer === truth"
                :disabled="locked"
                :data-test="`exercise-${truth ? 'true' : 'false'}`"
                @click="tell(truth)"
            >
                {{ truth ? 'True' : 'False' }}
            </button>
        </div>

        <!-- A number, or words -->
        <div
            v-else-if="question.kind === 'number' || question.kind === 'text'"
            class="flex items-center gap-2"
        >
            <Input
                v-model="typed"
                :inputmode="question.kind === 'number' ? 'decimal' : 'text'"
                :placeholder="
                    question.kind === 'number' ? 'A number' : 'Your answer'
                "
                :readonly="locked"
                class="max-w-xs"
                :class="
                    mark
                        ? mark.right
                            ? 'border-success'
                            : partly
                              ? 'border-amber-500'
                              : 'border-destructive'
                        : ''
                "
                data-test="exercise-typed"
                @keydown.enter.prevent="check"
            />
            <span v-if="question.unit" class="text-muted-foreground text-sm">{{
                question.unit
            }}</span>
        </div>

        <!-- Written: checked, the model answer shown, then marked by the doer -->
        <div v-else-if="question.kind === 'written'" class="grid gap-2">
            <textarea
                v-model="writing"
                rows="3"
                maxlength="5000"
                :class="textArea"
                placeholder="Your answer"
                :readonly="locked || !!model"
                aria-label="Your answer"
                data-test="exercise-written"
            />
            <template v-if="model">
                <div class="ex-why" data-test="exercise-model">
                    <b>Answer</b>
                    <DocView :doc="model" full />
                </div>
                <div class="flex flex-wrap items-center gap-2">
                    <span class="text-muted-foreground text-sm"
                        >Did you have it?</span
                    >
                    <Button
                        size="sm"
                        :variant="written?.had === true ? 'default' : 'outline'"
                        :aria-pressed="written?.had === true"
                        :disabled="locked"
                        data-test="exercise-had"
                        @click="say(true)"
                    >
                        <Check /> I had it
                    </Button>
                    <Button
                        size="sm"
                        :variant="
                            written?.had === false ? 'default' : 'outline'
                        "
                        :aria-pressed="written?.had === false"
                        :disabled="locked"
                        data-test="exercise-had-not"
                        @click="say(false)"
                    >
                        <X /> I didn’t
                    </Button>
                </div>
            </template>
        </div>

        <!-- An order, put right with arrows -->
        <ol v-else-if="question.kind === 'order'" class="grid gap-1.5">
            <li
                v-for="(item, at) in order"
                :key="item.id"
                class="ex-option cursor-default"
                :class="mark ? (mark.right ? 'ex-right' : 'ex-wrong') : ''"
                data-test="exercise-item"
            >
                <span class="text-muted-foreground w-5 shrink-0 text-xs">{{
                    at + 1
                }}</span>
                <DocView
                    v-if="item.text"
                    :doc="item.text"
                    full
                    class="min-w-0 flex-1"
                />
                <span v-if="!locked" class="ml-auto flex shrink-0 gap-1">
                    <Button
                        variant="ghost"
                        size="icon-sm"
                        :disabled="at === 0"
                        :aria-label="`Move ${at + 1} up`"
                        @click="move(at, -1)"
                    >
                        <ArrowUp />
                    </Button>
                    <Button
                        variant="ghost"
                        size="icon-sm"
                        :disabled="at === order.length - 1"
                        :aria-label="`Move ${at + 1} down`"
                        @click="move(at, 1)"
                    >
                        <ArrowDown />
                    </Button>
                </span>
            </li>
        </ol>

        <!-- Pairs: each on the left given one from the right -->
        <div v-else-if="question.kind === 'match'" class="grid gap-1.5">
            <div
                v-for="left in question.lefts"
                :key="left.id"
                class="grid items-center gap-1.5 sm:grid-cols-2"
                data-test="exercise-pair"
            >
                <DocView v-if="left.text" :doc="left.text" full />
                <Select
                    :model-value="paired[left.id]"
                    :disabled="locked"
                    @update:model-value="pair(left.id, $event)"
                >
                    <SelectTrigger
                        class="w-full"
                        :class="
                            mark
                                ? rightPairs &&
                                  rightPairs[left.id] === paired[left.id]
                                    ? 'border-success'
                                    : rightPairs
                                      ? 'border-destructive'
                                      : ''
                                : ''
                        "
                        data-test="exercise-pair-pick"
                    >
                        <SelectValue placeholder="Choose…" />
                    </SelectTrigger>
                    <SelectContent>
                        <SelectItem
                            v-for="one in question.rights"
                            :key="one.id"
                            :value="one.id"
                        >
                            <DocView v-if="one.text" :doc="one.text" full />
                        </SelectItem>
                    </SelectContent>
                </Select>
            </div>
        </div>

        <div v-if="checkable" class="flex items-center gap-2">
            <Button
                size="sm"
                :disabled="!ready || busy"
                data-test="exercise-check"
                @click="check"
            >
                Check
            </Button>
        </div>

        <div
            v-if="mark"
            class="text-sm font-semibold"
            :class="
                mark.right
                    ? 'text-success'
                    : partly
                      ? 'text-amber-700 dark:text-amber-400'
                      : 'text-destructive-on-surface'
            "
            data-test="exercise-verdict"
        >
            {{
                mark.right
                    ? 'Right.'
                    : partly
                      ? `Partly right: ${points(mark.points)} of ${question.points} ${question.points === 1 ? 'point' : 'points'}.`
                      : 'Not quite.'
            }}
        </div>

        <!-- The right answer, where it was not shown on the answer itself -->
        <div
            v-if="
                solution &&
                mark &&
                !mark.right &&
                ['number', 'text', 'order', 'match', 'blanks'].includes(
                    question.kind,
                )
            "
            class="ex-why"
            data-test="exercise-solution"
        >
            <b>Answer:</b>
            <template v-if="question.kind === 'order'">
                <ol class="mt-1 list-decimal pl-5">
                    <li v-for="item in rightOrder" :key="item.id">
                        <DocView v-if="item.text" :doc="item.text" full />
                    </li>
                </ol>
            </template>
            <template v-else-if="question.kind === 'match' && rightPairs">
                <ul class="mt-1 grid gap-1">
                    <li
                        v-for="left in question.lefts"
                        :key="left.id"
                        class="flex flex-wrap items-center gap-1"
                    >
                        <DocView v-if="left.text" :doc="left.text" full />
                        <span aria-hidden="true">→</span>
                        <DocView
                            v-if="rightOf(rightPairs[left.id])?.text"
                            :doc="rightOf(rightPairs[left.id])!.text!"
                            full
                        />
                    </li>
                </ul>
            </template>
            <span v-else class="ml-1">{{ solution.words }}</span>
        </div>
    </div>
</template>

<style scoped>
.ex-option {
    display: flex;
    align-items: center;
    gap: 0.625rem;
    min-height: 2.75rem;
    padding: 0.5rem 0.75rem;
    font-size: 0.875rem;
    text-align: left;
    border: 1px solid var(--border);
    border-radius: 0.625rem;
    background-color: var(--card);
    transition:
        background-color 0.15s,
        border-color 0.15s;
}

button.ex-option:hover:not(:disabled) {
    background-color: var(--muted);
}

.ex-option:disabled {
    cursor: default;
}

.ex-option[aria-checked='true']:not(.ex-right, .ex-wrong) {
    border-color: var(--primary);
}

.ex-mark {
    display: grid;
    place-items: center;
    flex: none;
    width: 1.125rem;
    height: 1.125rem;
    border: 1.5px solid var(--muted-foreground);
}

.ex-mark-on {
    border-color: var(--primary);
    box-shadow: inset 0 0 0 3px var(--card);
    background-color: var(--primary);
}

.ex-right {
    border-color: var(--success);
    background-color: color-mix(in oklch, var(--success) 12%, transparent);
}

.ex-right .ex-mark {
    color: var(--card);
    border-color: var(--success);
    box-shadow: none;
    background-color: var(--success);
}

.ex-wrong {
    border-color: var(--destructive);
    background-color: color-mix(in oklch, var(--destructive) 12%, transparent);
}

.ex-wrong .ex-mark {
    color: var(--card);
    border-color: var(--destructive);
    box-shadow: none;
    background-color: var(--destructive);
}

.ex-why {
    padding: 0.5625rem 0.75rem;
    font-size: 0.875rem;
    border-radius: 0.625rem;
    background-color: var(--muted);
}
</style>
