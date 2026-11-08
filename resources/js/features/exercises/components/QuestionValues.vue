<script setup lang="ts">
import { Dices, Plus, RefreshCw, X } from '@lucide/vue';
import { computed, ref, watch } from 'vue';
import NumberField from '@/components/common/NumberField.vue';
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
import { sameness } from '@/composables/useRevisionedSave';
import { previewQuestion } from '../lib/exercises';
import ConditionField from '@/components/formula/ConditionField.vue';
import { exerciseOptions } from '../lib/formulaBox';
import ExerciseFormulaBox from './ExerciseFormulaBox.vue';
import type { Preview, Question, Var } from '../lib/exercises';

// A question's values that change each try, folded away until it has some:
// each a range or a list to pick from, a test saying which draws to use, and a
// look at how it comes out, drawn on the server from what is written now. No
// values, and the question is fixed and stays as written. Kept on the question
// by name; held here as rows, so a name can be typed without its row jumping.
const props = defineProps<{ question: Question; refId: string }>();

type Row = {
    key: number;
    name: string;
    kind: 'range' | 'pick';
    from: number;
    to: number;
    step: number;
    pick: string;
};

let nextKey = 0;

const rowsOf = (vars: Record<string, Var> | undefined): Row[] =>
    Object.entries(vars ?? {}).map(([name, value]) =>
        'pick' in value
            ? {
                  key: nextKey++,
                  name,
                  kind: 'pick',
                  from: 1,
                  to: 10,
                  step: 1,
                  pick: value.pick.join(', '),
              }
            : {
                  key: nextKey++,
                  name,
                  kind: 'range',
                  from: value.from,
                  to: value.to,
                  step: value.step ?? 1,
                  pick: '',
              },
    );

const rows = ref<Row[]>(rowsOf(props.question.vars));

const varOf = (row: Row): Var =>
    row.kind === 'range'
        ? { from: row.from, to: row.to, step: row.step }
        : {
              // Numbers stay numbers, the rest are words
              pick: row.pick
                  .split(',')
                  .map((one) => one.trim())
                  .filter((one) => one !== '')
                  .map((one) =>
                      Number.isNaN(Number(one)) ? one : Number(one),
                  ),
          };

const written = () =>
    Object.fromEntries(
        rows.value
            .filter((row) => row.name.trim() !== '')
            .map((row) => [row.name.trim(), varOf(row)]),
    );

/** The rows onto the question, which the editor saves a moment later. */
const write = () => {
    const vars = written();

    if (Object.keys(vars).length === 0) {
        delete props.question.vars;
        delete props.question.where;
    } else {
        props.question.vars = vars;
    }
};

// Taken from someone else's save: what they wrote
watch(
    () => props.question.vars,
    (now) => {
        if (sameness(now ?? {}) !== sameness(written())) {
            rows.value = rowsOf(now);
        }
    },
);

const open = ref(rows.value.length > 0);

const add = () => {
    open.value = true;
    rows.value.push({
        key: nextKey++,
        name: rows.value.length === 0 ? 'a' : '',
        kind: 'range',
        from: 1,
        to: 10,
        step: 1,
        pick: '',
    });
    write();
};

const remove = (at: number) => {
    rows.value.splice(at, 1);
    write();

    if (rows.value.length === 0) {
        open.value = false;
        preview.value = null;
        problem.value = '';
    }
};

const setKind = (row: Row, kind: unknown) => {
    if (kind === 'range' || kind === 'pick') {
        row.kind = kind;
        write();
    }
};

const setName = (row: Row, name: unknown) => {
    row.name = String(name);
    write();
};

const firstName = computed(() => rows.value[0]?.name.trim() || 'a');

// A formula's example names a number: a name picked from a list won't multiply
const numberName = computed(
    () =>
        rows.value
            .find((row) => row.kind === 'range' && row.name.trim() !== '')
            ?.name.trim() || 'a',
);

const where = computed({
    get: () => props.question.where ?? '',
    set: (now: string) => {
        if (now.trim() === '') {
            delete props.question.where;
        } else {
            props.question.where = now;
        }
    },
});

// ---- how it comes out ----

const preview = ref<Preview | null>(null);
const problem = ref('');
const looking = ref(false);

const look = async () => {
    looking.value = true;
    problem.value = '';

    try {
        preview.value = await previewQuestion(props.refId, props.question);
    } catch (thrown) {
        preview.value = null;
        problem.value =
            thrown instanceof Error ? thrown.message : 'It couldn’t be drawn.';
    } finally {
        looking.value = false;
    }
};
</script>

<template>
    <button
        v-if="!open"
        type="button"
        class="text-muted-foreground hover:text-foreground inline-flex items-center gap-1.5 justify-self-start text-xs"
        data-test="question-values-add"
        @click="add"
    >
        <Dices class="size-3.5" /> Change the numbers or names each try
    </button>

    <div v-else class="grid gap-2 rounded-md border p-2.5">
        <p class="text-xs font-medium">
            Values that change each try
            <span
                class="text-muted-foreground block font-normal"
                data-test="question-values-help"
                >Write <code v-text="`{{${firstName}}}`" /> or a formula like
                <code v-text="`{{= ${numberName} * 2}}`" /> in the question,
                options or why.</span
            >
        </p>

        <div
            v-for="(row, at) in rows"
            :key="row.key"
            class="grid grid-cols-[minmax(0,5rem)_minmax(0,1fr)_auto] items-center gap-1.5 sm:grid-cols-[6rem_7rem_minmax(0,1fr)_auto]"
            data-test="question-value"
        >
            <Input
                :model-value="row.name"
                placeholder="Name"
                aria-label="Its name"
                data-test="question-value-name"
                @update:model-value="setName(row, $event)"
            />
            <Select
                :model-value="row.kind"
                @update:model-value="setKind(row, $event)"
            >
                <SelectTrigger
                    class="w-full"
                    aria-label="Its kind"
                    data-test="question-value-kind"
                >
                    <SelectValue />
                </SelectTrigger>
                <SelectContent>
                    <SelectItem value="range">From, to</SelectItem>
                    <SelectItem value="pick">One of</SelectItem>
                </SelectContent>
            </Select>
            <Button
                variant="ghost"
                size="icon-sm"
                class="sm:order-last"
                aria-label="Remove value"
                data-test="question-value-remove"
                @click="remove(at)"
            >
                <X />
            </Button>
            <div
                v-if="row.kind === 'range'"
                class="col-span-3 grid grid-cols-3 gap-1.5 sm:col-span-1"
            >
                <NumberField
                    v-model="row.from"
                    label="From"
                    compact
                    @update:model-value="write"
                />
                <NumberField
                    v-model="row.to"
                    label="To"
                    compact
                    @update:model-value="write"
                />
                <NumberField
                    v-model="row.step"
                    label="Step"
                    :min="0"
                    compact
                    @update:model-value="write"
                />
            </div>
            <Input
                v-else
                v-model="row.pick"
                class="col-span-3 sm:col-span-1"
                placeholder="Mali, Niran or 1, 2.2, 4.7"
                aria-label="What to pick from, by commas"
                data-test="question-value-pick"
                @update:model-value="write"
            />
        </div>

        <div class="flex flex-wrap items-center gap-2">
            <Button
                v-if="rows.length < 12"
                variant="ghost"
                size="sm"
                data-test="question-value-add"
                @click="add"
            >
                <Plus /> Value
            </Button>
            <Button
                variant="outline"
                size="sm"
                class="ml-auto"
                :disabled="looking"
                data-test="question-preview"
                @click="look"
            >
                <RefreshCw />
                {{ preview ? 'New values' : 'See how it comes out' }}
            </Button>
        </div>

        <div class="grid gap-1 text-xs font-medium">
            <span
                >Only when
                <span class="text-muted-foreground font-normal"
                    >· optional, a test on them, such as
                    <code v-text="`${numberName} != 0`"
                /></span>
            </span>
            <ConditionField
                v-model="where"
                :options="exerciseOptions(Object.keys(question.vars ?? {}))"
                test="question-where-condition"
            >
                <ExerciseFormulaBox
                    v-model="where"
                    :exercise="refId"
                    :vars="question.vars"
                    :where="where"
                    aria-label="Only when"
                    box-test="question-where"
                    result-test="question-where-result"
                />
            </ConditionField>
        </div>

        <p
            v-if="problem"
            class="text-destructive text-xs"
            data-test="question-preview-problem"
        >
            {{ problem }}
        </p>

        <div
            v-if="preview"
            class="bg-muted grid gap-1.5 rounded-md px-3 py-2 text-sm"
            data-test="question-preview-shown"
        >
            <p
                v-if="preview.values"
                class="text-muted-foreground text-xs"
                data-test="question-preview-values"
            >
                {{ preview.values }}
            </p>
            <DocView
                v-if="preview.question.prompt"
                :doc="preview.question.prompt"
                full
            />
            <ul
                v-if="preview.question.options"
                class="list-disc pl-5"
                data-test="question-preview-options"
            >
                <li v-for="option in preview.question.options" :key="option.id">
                    <DocView v-if="option.text" :doc="option.text" full />
                </li>
            </ul>
            <p class="text-xs font-medium" data-test="question-preview-answer">
                Answer: {{ preview.solution.words }}
            </p>
            <DocView
                v-if="preview.solution.why"
                :doc="preview.solution.why"
                full
            />
        </div>
    </div>
</template>
