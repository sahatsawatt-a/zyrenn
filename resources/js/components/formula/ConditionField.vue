<script setup lang="ts">
import { Code, ListChecks, Plus, X } from '@lucide/vue';
import { computed, ref, watch } from 'vue';
import { alone, fromFormula, OPS, toFormula } from '@/lib/conditions';
import type { Condition, Op, Row } from '@/lib/conditions';
import type { BoxOption } from '@/lib/formulaBox';

// A test written in plain words -- [a name] [is / is more than / contains /
// is empty …] [a value or another name], several joined by All or Any --
// above the screen's own formula box (the slot), which shows the formula
// they make, what it comes to and what is wrong, and stays free to write:
// each writes the other. "Just the formula" folds the words away; a formula
// the words can't say shows the box alone and is left as it is.

const text = defineModel<string>({ required: true });

const props = withDefaults(
    defineProps<{
        // The screen's names: offered on the left, and on the right too
        options: BoxOption[];
        disabled?: boolean;
        // For the screen's own browser suites
        test?: string;
    }>(),
    { disabled: false, test: 'condition' },
);

const names = computed(() => [
    ...new Set(props.options.map((option) => option.insert)),
]);
const listId = `condition-names-${Math.random().toString(36).slice(2, 8)}`;

const blankRow = (): Row => ({ left: '', op: 'is', right: '' });

const read = (): Condition | null => {
    const condition = fromFormula(text.value);

    return condition && condition.rows.length === 0
        ? { ...condition, rows: [blankRow()] }
        : condition;
};

const condition = ref<Condition>(read() ?? { join: 'and', rows: [blankRow()] });

// Whoever chose formulas sees formulas first next time, on this device
const KEPT = 'zyrenn.conditions.as';
const preferred = (): string | null => {
    try {
        return localStorage.getItem(KEPT);
    } catch {
        return null;
    }
};
const prefer = (as: 'words' | 'formula') => {
    try {
        localStorage.setItem(KEPT, as);
    } catch {
        // Kept for this time only
    }
};

// In words unless the words can't say it, or formulas are preferred
const words = ref(
    fromFormula(text.value) !== null && preferred() !== 'formula',
);

const write = () => {
    text.value = toFormula(condition.value);
};

// Written elsewhere (the formula box, a click in the test data): read again
watch(text, (now) => {
    if (now === toFormula(condition.value)) {
        return;
    }

    const again = read();

    if (again) {
        condition.value = again;
    } else {
        words.value = false;
    }
});

const readable = computed(() => fromFormula(text.value) !== null);

const toWords = () => {
    const again = read();

    if (again) {
        condition.value = again;
        words.value = true;
        prefer('words');
    }
};

const toFormulaBox = () => {
    words.value = false;
    prefer('formula');
};

const setRow = (at: number, patch: Partial<Row>) => {
    const row = { ...condition.value.rows[at], ...patch };

    // A value typed that is one of the names is that name
    if ('right' in patch) {
        row.name = names.value.includes(row.right.trim());
    }

    condition.value.rows.splice(at, 1, row);
    write();
};

const add = () => {
    condition.value.rows.push(blankRow());
};

const remove = (at: number) => {
    condition.value.rows.splice(at, 1);

    if (!condition.value.rows.length) {
        condition.value.rows.push(blankRow());
    }

    write();
};

const setJoin = (join: string) => {
    condition.value.join = join === 'or' ? 'or' : 'and';
    write();
};

const field =
    'border-input bg-background h-8 min-w-0 rounded-md border px-2 text-sm disabled:opacity-60';
</script>

<template>
    <div class="grid min-w-0 gap-2" :data-test="test">
        <div class="flex flex-wrap items-center justify-between gap-2">
            <p
                v-if="words && condition.rows.length > 1"
                class="flex items-center gap-1.5 text-xs"
            >
                Passes when
                <select
                    :value="condition.join"
                    :class="[field, 'h-7']"
                    :disabled="disabled"
                    aria-label="All or any of these"
                    :data-test="`${test}-join`"
                    @change="
                        setJoin(($event.target as HTMLSelectElement).value)
                    "
                >
                    <option value="and">all</option>
                    <option value="or">any</option>
                </select>
                of these are true
            </p>
            <span v-else />
            <button
                v-if="words"
                type="button"
                class="text-muted-foreground hover:text-foreground inline-flex items-center gap-1 text-xs"
                :data-test="`${test}-as-formula`"
                @click="toFormulaBox"
            >
                <Code class="size-3.5" /> Just the formula
            </button>
            <button
                v-else-if="readable"
                type="button"
                class="text-muted-foreground hover:text-foreground inline-flex items-center gap-1 text-xs"
                :data-test="`${test}-as-words`"
                @click="toWords"
            >
                <ListChecks class="size-3.5" /> Build it in plain words
            </button>
        </div>

        <template v-if="words">
            <datalist :id="listId">
                <option v-for="name in names" :key="name" :value="name" />
            </datalist>
            <div
                v-for="(row, at) in condition.rows"
                :key="at"
                class="flex flex-wrap items-center gap-1.5"
                :data-test="`${test}-row`"
            >
                <input
                    :value="row.left"
                    :list="listId"
                    :class="[field, 'w-40 grow font-mono']"
                    placeholder="A name"
                    aria-label="What is tested"
                    spellcheck="false"
                    :disabled="disabled"
                    :data-test="`${test}-left`"
                    @input="
                        setRow(at, {
                            left: ($event.target as HTMLInputElement).value,
                        })
                    "
                />
                <select
                    :value="row.op"
                    :class="field"
                    aria-label="How"
                    :disabled="disabled"
                    :data-test="`${test}-op`"
                    @change="
                        setRow(at, {
                            op: ($event.target as HTMLSelectElement)
                                .value as Op,
                        })
                    "
                >
                    <option v-for="one in OPS" :key="one.op" :value="one.op">
                        {{ one.said }}
                    </option>
                </select>
                <input
                    v-if="!alone(row.op)"
                    :value="row.right"
                    :list="listId"
                    :class="[field, 'w-32 grow', row.name ? 'font-mono' : '']"
                    placeholder="A value, or a name"
                    aria-label="What it is tested against"
                    spellcheck="false"
                    :disabled="disabled"
                    :data-test="`${test}-right`"
                    @input="
                        setRow(at, {
                            right: ($event.target as HTMLInputElement).value,
                        })
                    "
                />
                <button
                    v-if="!disabled"
                    type="button"
                    class="text-muted-foreground hover:text-foreground rounded p-1"
                    aria-label="Remove this test"
                    :data-test="`${test}-remove`"
                    @click="remove(at)"
                >
                    <X class="size-3.5" />
                </button>
            </div>
            <button
                v-if="!disabled"
                type="button"
                class="text-muted-foreground hover:text-foreground inline-flex w-fit items-center gap-1 text-xs"
                :data-test="`${test}-add`"
                @click="add"
            >
                <Plus class="size-3.5" /> And another test
            </button>
        </template>

        <!-- The screen's own formula box: the formula the words make -->
        <slot />
    </div>
</template>
