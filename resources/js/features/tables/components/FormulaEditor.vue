<script setup lang="ts">
import { usePage } from '@inertiajs/vue3';
import { ChevronDown, Sparkles, Wand2 } from '@lucide/vue';
import { useDebounceFn } from '@vueuse/core';
import { computed, nextTick, ref, useTemplateRef, watch } from 'vue';
import { Button } from '@/components/ui/button';
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { useTableStore } from '@/features/tables/composables/useTableStore';
import {
    BUILDERS,
    fieldText,
    replaced,
    slipsIn,
    suggest,
    valueText,
} from '@/features/tables/lib/formulaEdit';
import type {
    FormulaCan,
    FormulaField,
    Suggestion,
} from '@/features/tables/lib/formulaEdit';
import { xsrfToken } from '@/lib/utils';
import { formulaPreview } from '@/routes/tables';

// A formula column's formula, for someone new to formulas as much as for an
// expert: the table's fields to click in, common formulas made from plain
// words, suggestions as it is typed and a slip caught by name, and what it
// comes to on the first rows before anything is saved. The text itself stays
// free to write, Enter still saves, and nothing here changes how it is kept.

const text = defineModel<string>({ required: true });

const props = defineProps<{
    // The column being edited, so it is tried as it would be; none when new
    column: string | null;
    // Why the server wouldn't save it
    error?: string | null;
}>();

const emit = defineEmits<{ save: [] }>();

const store = useTableStore();
const page = usePage<{ table?: { ref_id: string; title: string } }>();
const tableRef = computed(
    () => page.props.table?.ref_id ?? store.activeTable.value ?? '',
);
const tableTitle = computed(() => page.props.table?.title ?? '');

const box = useTemplateRef<HTMLTextAreaElement>('box');
const cursor = ref(0);
const focused = ref(false);

// ------------------------------------------------- tried as it is written

type Row = { id: number | null; name: string; value: unknown };

const can = ref<FormulaCan>({ fields: [], parameters: [], functions: {} });
const problem = ref<string | null>(null);
const rows = ref<Row[]>([]);
const trying = ref(false);
let asked = 0;

const tryIt = useDebounceFn(async () => {
    if (!tableRef.value) {
        return;
    }

    const mine = ++asked;
    trying.value = true;

    try {
        const response = await fetch(formulaPreview.url(tableRef.value), {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                Accept: 'application/json',
                'X-Requested-With': 'XMLHttpRequest',
                'X-XSRF-TOKEN': xsrfToken(),
            },
            body: JSON.stringify({
                expression: text.value,
                column: props.column,
            }),
        });

        if (!response.ok || mine !== asked) {
            return;
        }

        const answer = await response.json();
        can.value = {
            fields: answer.fields,
            parameters: answer.parameters,
            functions: answer.functions,
        };
        problem.value = answer.problem;
        rows.value = answer.rows;
    } finally {
        if (mine === asked) {
            trying.value = false;
        }
    }
}, 350);

watch(text, () => void tryIt(), { immediate: true });

// ------------------------------------------------- writing it

const keepCursor = () => {
    cursor.value = box.value?.selectionStart ?? text.value.length;
};

/** `insert` put in where the cursor is (in place of what is picked out). */
const insertAtCursor = async (insert: string) => {
    const from = box.value?.selectionStart ?? text.value.length;
    const to = box.value?.selectionEnd ?? from;
    text.value = replaced(text.value, from, to, insert);
    await nextTick();
    box.value?.focus();
    box.value?.setSelectionRange(from + insert.length, from + insert.length);
    keepCursor();
};

const suggestions = computed(() =>
    focused.value ? suggest(text.value, cursor.value, can.value) : null,
);

const pick = async (item: Suggestion) => {
    if (!suggestions.value) {
        return;
    }

    const from = suggestions.value.from;
    text.value = replaced(text.value, from, cursor.value, item.insert);
    await nextTick();
    box.value?.focus();
    box.value?.setSelectionRange(
        from + item.insert.length,
        from + item.insert.length,
    );
    keepCursor();
};

// Tab takes the first suggestion; Enter still saves, as it always has
const tab = (event: KeyboardEvent) => {
    const first = suggestions.value?.items[0];

    if (first) {
        event.preventDefault();
        void pick(first);
    }
};

// ------------------------------------------------- slips, by name

const slips = computed(() => slipsIn(text.value, can.value));

const fix = (at: number) => {
    const slip = slips.value[at];

    if (slip?.insert) {
        text.value = replaced(text.value, slip.from, slip.to, slip.insert);
    }
};

/** The formula in pieces, each slip marked where it is. */
const pieces = computed(() => {
    const out: { words: string; slip: boolean }[] = [];
    let at = 0;

    for (const slip of slips.value) {
        out.push({ words: text.value.slice(at, slip.from), slip: false });
        out.push({ words: text.value.slice(slip.from, slip.to), slip: true });
        at = slip.to;
    }

    out.push({ words: text.value.slice(at), slip: false });

    return out.filter((piece) => piece.words);
});

/** What is wrong, in plain words: a slip by name first, then what the server says. */
const wrong = computed(
    () => props.error || (slips.value.length ? null : problem.value),
);

// ------------------------------------------------- what it comes to

const shown = (value: unknown): string => {
    if (value === null || value === undefined || value === '') {
        return '—';
    }

    if (typeof value === 'object' && 'error' in (value as object)) {
        return `⚠ ${(value as { error: string }).error}`;
    }

    if (typeof value === 'number') {
        return value.toLocaleString(undefined, { maximumFractionDigits: 4 });
    }

    if (typeof value === 'boolean') {
        return value ? 'true' : 'false';
    }

    return typeof value === 'string' ? value : JSON.stringify(value);
};

// ------------------------------------------------- fields and examples

const NUMBERS = ['numeric', 'integer', 'currency', 'percent', 'formula'];
// The row's own number is no quantity: left out of what a form or example picks
const fieldsOf = (...types: string[]) =>
    can.value.fields.filter(
        (field) => types.includes(field.type) && !field.primary,
    );
const numbers = computed(() => fieldsOf(...NUMBERS));
const dates = computed(() => fieldsOf('date', 'datetime'));
const yesNo = computed(() => fieldsOf('boolean'));

/** Formulas to start from, made with this table's own fields where it has them. */
const examples = computed(() => {
    const [a, b] = numbers.value.map(fieldText);
    const done = yesNo.value[0] ? fieldText(yesNo.value[0]) : null;
    const list: { label: string; formula: string }[] = [];

    if (a && b) {
        list.push({ label: `${a} × ${b}`, formula: `${a} * ${b}` });
    }

    if (a) {
        list.push({
            label: 'Total with 7% VAT',
            formula: `round(${a} * 1.07, 2)`,
        });
    }

    if (done) {
        list.push({
            label: '✅ if done, otherwise ⏳',
            formula: BUILDERS.ifThen(done, '"✅"', '"⏳"'),
        });
    }

    if (a && b) {
        list.push({
            label: `${a} per ${b}`,
            formula: BUILDERS.round(`${a} / ${b}`, 2),
        });
    }

    list.push({
        label: 'A sum from another table',
        formula: BUILDERS.addUp('Budget', 'amount'),
    });

    return list;
});

// ------------------------------------------------- built from plain words

type Kind =
    | 'addUp'
    | 'average'
    | 'percentOf'
    | 'round'
    | 'ifThen'
    | 'daysBetween'
    | 'join';

const KINDS: { kind: Kind; label: string }[] = [
    { kind: 'addUp', label: 'Add up a column' },
    { kind: 'average', label: 'Average of a column' },
    { kind: 'percentOf', label: 'Percent of…' },
    { kind: 'round', label: 'Round to … places' },
    { kind: 'ifThen', label: 'If … then … otherwise …' },
    { kind: 'daysBetween', label: 'Days between two dates' },
    { kind: 'join', label: 'Join text' },
];

const building = ref<Kind | null>(null);
// What each form holds; a field is kept by its name
const form = ref({
    field: '',
    otherTable: '',
    otherField: '',
    percent: 7,
    places: 2,
    roundWhat: '__formula',
    test: '',
    compare: 'is',
    against: '0',
    yes: '✅',
    no: '⏳',
    from: '',
    to: '__today',
    join: ['', '', ''],
    between: ' ',
});

const fieldBy = (name: string) =>
    can.value.fields.find((field) => field.name === name) ?? null;
const asText = (name: string) => {
    const field = fieldBy(name);

    return field ? fieldText(field) : '';
};

const start = (kind: Kind) => {
    building.value = kind;
    const first = (list: FormulaField[]) => list[0]?.name ?? '';
    form.value.field = first(numbers.value) || first(can.value.fields);
    form.value.otherTable = '';
    form.value.otherField = '';
    form.value.test = first(yesNo.value) || first(can.value.fields);
    form.value.from = first(dates.value);
    form.value.join = [
        can.value.fields[0]?.name ?? '',
        can.value.fields[1]?.name ?? '',
        '',
    ];
};

/** The formula the open form makes, or '' while something it needs is missing. */
const built = computed(() => {
    const f = form.value;

    switch (building.value) {
        case 'addUp':
        case 'average': {
            const make = BUILDERS[building.value];

            if (f.otherTable.trim()) {
                return f.otherField.trim()
                    ? make(f.otherTable.trim(), f.otherField.trim())
                    : '';
            }

            return f.field && tableTitle.value
                ? make(tableTitle.value, f.field)
                : '';
        }
        case 'percentOf':
            return f.field
                ? BUILDERS.percentOf(f.percent, asText(f.field))
                : '';
        case 'round': {
            const what =
                f.roundWhat === '__formula'
                    ? text.value.trim()
                    : asText(f.roundWhat);

            return what ? BUILDERS.round(what, f.places) : '';
        }
        case 'ifThen': {
            const field = asText(f.test);

            if (!field) {
                return '';
            }

            const test =
                f.compare === 'is'
                    ? field
                    : `${field} ${f.compare} ${valueText(f.against)}`;

            return BUILDERS.ifThen(test, valueText(f.yes), valueText(f.no));
        }
        case 'daysBetween': {
            const end = (name: string) =>
                name === '__today' ? 'today()' : asText(name);

            return f.from && f.to
                ? BUILDERS.daysBetween(end(f.from), end(f.to))
                : '';
        }
        case 'join': {
            const parts = f.join.filter(Boolean).map(asText);

            return parts.length > 1 ? BUILDERS.join(parts, f.between) : '';
        }
        default:
            return '';
    }
});

/** The form's formula taken: the whole formula when it is empty or rounded, else put in at the cursor. */
const take = async () => {
    if (!built.value) {
        return;
    }

    if (
        !text.value.trim() ||
        (building.value === 'round' && form.value.roundWhat === '__formula')
    ) {
        text.value = built.value;
    } else {
        await insertAtCursor(built.value);
    }

    building.value = null;
};

const select =
    'border-input bg-background h-8 min-w-0 rounded-md border px-2 text-sm';
</script>

<template>
    <div class="grid min-w-0 gap-2" data-test="formula-editor">
        <!-- The table's fields and parameters: a click puts one in -->
        <div
            v-if="can.fields.length || can.parameters.length"
            class="flex flex-wrap gap-1"
            data-test="formula-chips"
        >
            <button
                v-for="field in can.fields"
                :key="field.name"
                type="button"
                class="bg-muted hover:bg-accent max-w-full truncate rounded-full px-2 py-0.5 text-xs"
                :data-test="`formula-chip-${field.name}`"
                @mousedown.prevent
                @click="insertAtCursor(fieldText(field))"
            >
                {{ field.label }}
            </button>
            <button
                v-for="name in can.parameters"
                :key="`p-${name}`"
                type="button"
                class="hover:bg-accent rounded-full border border-dashed px-2 py-0.5 text-xs"
                :data-test="`formula-chip-${name}`"
                @mousedown.prevent
                @click="insertAtCursor(name)"
            >
                {{ name }}
            </button>
        </div>

        <div class="relative">
            <textarea
                id="column-expression"
                ref="box"
                v-model="text"
                rows="3"
                spellcheck="false"
                placeholder="e.g. [Price] * [Qty]"
                class="border-input bg-background focus-visible:ring-ring/50 w-full rounded-md border px-3 py-2 font-mono text-sm outline-none focus-visible:ring-2"
                :aria-invalid="!!wrong || slips.length > 0"
                data-test="column-expression"
                @input="keepCursor"
                @click="keepCursor"
                @keyup="keepCursor"
                @focus="focused = true"
                @blur="focused = false"
                @keydown.tab="tab"
                @keydown.enter.exact.prevent="emit('save')"
            />
            <!-- What goes on from the word typed: Tab takes the first -->
            <ul
                v-if="suggestions?.items.length"
                class="bg-popover absolute inset-x-0 top-full z-20 mt-1 max-h-56 overflow-y-auto rounded-md border p-1 shadow-md"
                data-test="formula-suggestions"
            >
                <li
                    v-for="item in suggestions.items"
                    :key="item.kind + item.label"
                >
                    <button
                        type="button"
                        class="hover:bg-accent flex w-full items-baseline gap-2 rounded px-2 py-1 text-left text-sm"
                        @mousedown.prevent
                        @click="pick(item)"
                    >
                        <span class="font-medium">{{ item.label }}</span>
                        <span
                            class="text-muted-foreground min-w-0 truncate font-mono text-xs"
                            >{{ item.hint }}</span
                        >
                    </button>
                </li>
            </ul>
        </div>

        <!-- A name the table doesn't have: shown where it is, and its likely meaning -->
        <div
            v-if="slips.length"
            class="grid gap-1 text-xs"
            data-test="formula-slips"
        >
            <p class="text-muted-foreground font-mono break-all">
                <template v-for="(piece, at) in pieces" :key="at">
                    <span
                        v-if="piece.slip"
                        class="decoration-destructive text-destructive underline decoration-wavy underline-offset-4"
                        >{{ piece.words }}</span
                    ><template v-else>{{ piece.words }}</template>
                </template>
            </p>
            <p
                v-for="(slip, at) in slips"
                :key="slip.from"
                class="text-destructive"
            >
                No field called “{{ slip.word }}”<template v-if="slip.meant"
                    >: did you mean
                    <button
                        type="button"
                        class="font-semibold underline underline-offset-2"
                        :data-test="`formula-fix-${at}`"
                        @click="fix(at)"
                    >
                        {{ slip.meant }}</button
                    >?</template
                >
            </p>
        </div>
        <!-- What the server said on Save, always; else what is wrong, when no slip says it -->
        <p
            v-if="wrong"
            class="text-destructive text-xs"
            data-test="column-expression-error"
        >
            {{ wrong }}
        </p>

        <!-- What it comes to on the first rows, before anything is saved -->
        <div
            v-if="text.trim() && !wrong && !slips.length && rows.length"
            class="rounded-md border text-xs"
            data-test="formula-preview"
        >
            <p
                class="text-muted-foreground flex items-center justify-between border-b px-2 py-1"
            >
                <span>On the first rows</span>
                <span v-if="trying">Working it out…</span>
            </p>
            <div
                v-for="(row, at) in rows"
                :key="row.id ?? at"
                class="flex justify-between gap-3 px-2 py-1"
                data-test="formula-preview-row"
            >
                <span class="text-muted-foreground min-w-0 truncate">{{
                    row.name || `Row ${at + 1}`
                }}</span>
                <span
                    class="shrink-0 text-right font-medium tabular-nums"
                    :class="{
                        'text-destructive':
                            typeof row.value === 'object' && row.value !== null,
                    }"
                    data-test="formula-preview-value"
                    >{{ shown(row.value) }}</span
                >
            </div>
        </div>

        <!-- Something to start from, while there is nothing written -->
        <div
            v-if="!text.trim() && can.fields.length"
            class="flex flex-wrap items-center gap-1 text-xs"
            data-test="formula-examples"
        >
            <span class="text-muted-foreground">Start from:</span>
            <button
                v-for="example in examples"
                :key="example.label"
                type="button"
                class="hover:bg-accent rounded-md border px-2 py-0.5"
                @click="text = example.formula"
            >
                {{ example.label }}
            </button>
        </div>

        <!-- Common formulas from plain words -->
        <div class="flex flex-wrap items-center gap-2">
            <DropdownMenu>
                <DropdownMenuTrigger as-child>
                    <Button
                        variant="outline"
                        size="sm"
                        class="h-7 text-xs"
                        data-test="formula-build"
                    >
                        <Wand2 class="size-3.5" />
                        Build from plain words
                        <ChevronDown class="size-3.5 opacity-60" />
                    </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="start">
                    <DropdownMenuItem
                        v-for="option in KINDS"
                        :key="option.kind"
                        :data-test="`formula-build-${option.kind}`"
                        @select="start(option.kind)"
                    >
                        {{ option.label }}
                    </DropdownMenuItem>
                </DropdownMenuContent>
            </DropdownMenu>
        </div>

        <div
            v-if="building"
            class="bg-muted/40 grid gap-2 rounded-md border p-2 text-sm"
            data-test="formula-build-form"
        >
            <template v-if="building === 'addUp' || building === 'average'">
                <label class="flex flex-wrap items-center gap-2">
                    {{ building === 'addUp' ? 'Add up' : 'Average of' }}
                    <select
                        v-model="form.field"
                        :class="select"
                        :disabled="!!form.otherTable.trim()"
                        data-test="formula-build-field"
                    >
                        <option
                            v-for="field in numbers"
                            :key="field.name"
                            :value="field.name"
                        >
                            {{ field.label }}
                        </option>
                    </select>
                    in this table, every row
                </label>
                <details class="text-xs">
                    <summary class="text-muted-foreground cursor-pointer">
                        In another table instead
                    </summary>
                    <div class="mt-1 flex flex-wrap gap-2">
                        <input
                            v-model="form.otherTable"
                            :class="select"
                            placeholder="Its title, e.g. Budget"
                        />
                        <input
                            v-model="form.otherField"
                            :class="select"
                            placeholder="Its column's name, e.g. amount"
                        />
                    </div>
                </details>
            </template>

            <label
                v-else-if="building === 'percentOf'"
                class="flex flex-wrap items-center gap-2"
            >
                <input
                    v-model.number="form.percent"
                    type="number"
                    step="any"
                    :class="[select, 'w-20']"
                    data-test="formula-build-percent"
                />
                % of
                <select v-model="form.field" :class="select">
                    <option
                        v-for="field in numbers"
                        :key="field.name"
                        :value="field.name"
                    >
                        {{ field.label }}
                    </option>
                </select>
            </label>

            <label
                v-else-if="building === 'round'"
                class="flex flex-wrap items-center gap-2"
            >
                Round
                <select v-model="form.roundWhat" :class="select">
                    <option value="__formula">the formula so far</option>
                    <option
                        v-for="field in numbers"
                        :key="field.name"
                        :value="field.name"
                    >
                        {{ field.label }}
                    </option>
                </select>
                to
                <input
                    v-model.number="form.places"
                    type="number"
                    min="0"
                    max="6"
                    :class="[select, 'w-16']"
                />
                places
            </label>

            <template v-else-if="building === 'ifThen'">
                <label class="flex flex-wrap items-center gap-2">
                    If
                    <select v-model="form.test" :class="select">
                        <option
                            v-for="field in can.fields"
                            :key="field.name"
                            :value="field.name"
                        >
                            {{ field.label }}
                        </option>
                    </select>
                    <select v-model="form.compare" :class="select">
                        <option value="is">is ticked / true</option>
                        <option value=">">is more than</option>
                        <option value="<">is less than</option>
                        <option value="=">is</option>
                    </select>
                    <input
                        v-if="form.compare !== 'is'"
                        v-model="form.against"
                        :class="[select, 'w-24']"
                    />
                </label>
                <label class="flex flex-wrap items-center gap-2">
                    then
                    <input v-model="form.yes" :class="[select, 'w-24']" />
                    otherwise
                    <input v-model="form.no" :class="[select, 'w-24']" />
                </label>
            </template>

            <label
                v-else-if="building === 'daysBetween'"
                class="flex flex-wrap items-center gap-2"
            >
                Days from
                <select v-model="form.from" :class="select">
                    <option value="__today">today</option>
                    <option
                        v-for="field in dates"
                        :key="field.name"
                        :value="field.name"
                    >
                        {{ field.label }}
                    </option>
                </select>
                to
                <select v-model="form.to" :class="select">
                    <option value="__today">today</option>
                    <option
                        v-for="field in dates"
                        :key="field.name"
                        :value="field.name"
                    >
                        {{ field.label }}
                    </option>
                </select>
            </label>

            <div
                v-else-if="building === 'join'"
                class="flex flex-wrap items-center gap-2"
            >
                Join
                <select
                    v-for="at in [0, 1, 2]"
                    :key="at"
                    v-model="form.join[at]"
                    :class="select"
                >
                    <option value="">—</option>
                    <option
                        v-for="field in can.fields"
                        :key="field.name"
                        :value="field.name"
                    >
                        {{ field.label }}
                    </option>
                </select>
                with
                <input
                    v-model="form.between"
                    :class="[select, 'w-16']"
                    aria-label="Between them"
                />
                between
            </div>

            <p class="text-muted-foreground font-mono text-xs break-all">
                {{ built || '…' }}
            </p>
            <div class="flex gap-2">
                <Button
                    size="sm"
                    class="h-7 text-xs"
                    :disabled="!built"
                    data-test="formula-build-use"
                    @click="take"
                >
                    <Sparkles class="size-3.5" />
                    Use this
                </Button>
                <Button
                    variant="ghost"
                    size="sm"
                    class="h-7 text-xs"
                    @click="building = null"
                >
                    Cancel
                </Button>
            </div>
        </div>

        <details class="text-muted-foreground text-xs leading-5">
            <summary class="cursor-pointer">How formulas are written</summary>
            Worked out for each row, like a spreadsheet. Name a field by its
            name or, in brackets, its label: <code>[Cost (THB)] / people</code>.
            Parameters above the table can be named too. Functions include
            <code>if</code>, <code>round</code>, <code>sum</code>,
            <code>text</code> and <code>date</code>; <code>&amp;</code> joins
            text. Reach a trip or another table by its title:
            <code>trip("Shanghai").day(day).cost</code>,
            <code>sum(table("Budget").thb)</code>.
        </details>
    </div>
</template>
