<script setup lang="ts">
import { Wand2 } from '@lucide/vue';
import { watchDebounced } from '@vueuse/core';
import { computed, ref, useTemplateRef, watch } from 'vue';
import FormulaBox from '@/components/formula/FormulaBox.vue';
import { Button } from '@/components/ui/button';
import {
    TABLE_HOW,
    TRIP_PARTS,
    firstColumn,
    fromTable,
    fromTrip,
    noteChips,
    noteOptions,
    noteSlips,
    suggestNote,
    valueShown,
} from '@/features/notes/lib/valueBox';
import type { ValueNames } from '@/features/notes/lib/valueBox';
import { xsrfToken } from '@/lib/utils';
import { valueNames, values as valuesRoute } from '@/routes/notes';

// A live value's formula, in the shared formula box: the note owner's tables
// and trips as chips, titles, columns and a trip's parts offered as typed, a
// title or column that isn't there caught, what it comes to now under it, and
// a value built a step at a time -- a table or trip, a column or day, what of
// it. Enter keeps it, as before.

const text = defineModel<string>({ required: true });

const props = defineProps<{ note: string | null }>();
const emit = defineEmits<{ save: [] }>();

const box = useTemplateRef<InstanceType<typeof FormulaBox>>('box');

// ---- what it can name, asked for once a note ----
const names = ref<ValueNames>({ tables: [], trips: [], functions: {} });
// Until they arrive nothing is called a slip: every title would look unknown
const loaded = ref(false);
const known = new Map<string, ValueNames>();

watch(
    () => props.note,
    async (note) => {
        if (!note) {
            return;
        }

        if (known.has(note)) {
            names.value = known.get(note)!;
            loaded.value = true;

            return;
        }

        loaded.value = false;
        const response = await fetch(valueNames.url(note), {
            headers: { Accept: 'application/json' },
        }).catch(() => null);

        if (response?.ok) {
            names.value = await response.json();
            known.set(note, names.value);
            loaded.value = true;
        }
    },
    { immediate: true },
);

const slips = computed(() =>
    loaded.value ? noteSlips(text.value, names.value) : [],
);

// ---- what it comes to now ----
// What it comes to, and the words it was worked out for: an answer shows only
// while the box still says them, so one for the words before doesn't linger
const answer = ref<{
    value?: unknown;
    text?: string;
    error?: string;
    for: string;
} | null>(null);
const current = computed(() =>
    answer.value?.for === text.value ? answer.value : null,
);
let asked = 0;

watchDebounced(
    text,
    async (written) => {
        const mine = ++asked;

        if (!props.note || !written.trim()) {
            answer.value = null;

            return;
        }

        const response = await fetch(valuesRoute.url(props.note), {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                Accept: 'application/json',
                'X-Requested-With': 'XMLHttpRequest',
                'X-XSRF-TOKEN': xsrfToken(),
            },
            body: JSON.stringify({ expressions: [written] }),
        }).catch(() => null);

        if (mine !== asked || !response?.ok) {
            return;
        }

        const { values } = await response.json();
        answer.value = values[written]
            ? { ...values[written], for: written }
            : null;
    },
    { debounce: 400, immediate: true },
);

// ---- built a step at a time ----
const building = ref(false);
const source = ref('');
const column = ref('');
const how = ref('sum');
const part = ref('total_cost');
const day = ref(1);

const table = computed(() =>
    source.value.startsWith('table:')
        ? names.value.tables.find((one) => one.title === source.value.slice(6))
        : undefined,
);
const trip = computed(() =>
    source.value.startsWith('trip:')
        ? names.value.trips.find((one) => one.title === source.value.slice(5))
        : undefined,
);

watch(table, (picked) => {
    column.value = firstColumn(picked?.columns ?? []);
});

const built = computed(() => {
    if (table.value && column.value) {
        return fromTable(table.value.title, column.value, how.value);
    }

    if (trip.value) {
        return fromTrip(trip.value.title, part.value, day.value);
    }

    return '';
});

const start = () => {
    building.value = true;
    const first = names.value.tables[0] ?? null;
    source.value = first
        ? `table:${first.title}`
        : names.value.trips[0]
          ? `trip:${names.value.trips[0].title}`
          : '';
};

const take = async () => {
    if (!built.value) {
        return;
    }

    if (!text.value.trim()) {
        text.value = built.value;
    } else {
        await box.value?.insertAtCursor(built.value);
    }

    building.value = false;
};

const PLACEHOLDER = 'e.g. sum(table("Budget").thb)';

const select =
    'border-input bg-background h-8 min-w-0 rounded-md border px-2 text-sm';
</script>

<template>
    <FormulaBox
        ref="box"
        v-model="text"
        :options="noteOptions(names)"
        :chips="noteChips(names)"
        :functions="names.functions"
        :slips="slips"
        :problem="!slips.length ? (current?.error ?? null) : null"
        :suggest-with="(written, at) => suggestNote(written, at, names)"
        :rows="2"
        :placeholder="PLACEHOLDER"
        box-test="note-value-expression"
        problem-test="note-value-problem"
        enter-saves
        @save="emit('save')"
    >
        <p
            v-if="
                current?.text !== undefined && !current?.error && !slips.length
            "
            class="text-muted-foreground text-xs"
            data-test="note-value-now"
        >
            Comes to now:
            <span class="text-foreground font-medium">{{
                valueShown(current)
            }}</span>
        </p>

        <Button
            v-if="!building && (names.tables.length || names.trips.length)"
            type="button"
            variant="outline"
            size="sm"
            class="h-7 w-fit text-xs"
            data-test="note-value-build"
            @click="start"
        >
            <Wand2 class="size-3.5" />
            From a table or trip
        </Button>

        <div
            v-if="building"
            class="bg-muted/40 grid gap-2 rounded-md border p-2 text-sm"
            data-test="note-value-build-form"
        >
            <select
                v-model="source"
                :class="select"
                data-test="note-value-build-source"
            >
                <optgroup v-if="names.tables.length" label="Tables">
                    <option
                        v-for="one in names.tables"
                        :key="one.title"
                        :value="`table:${one.title}`"
                    >
                        {{ one.title }}
                    </option>
                </optgroup>
                <optgroup v-if="names.trips.length" label="Trips">
                    <option
                        v-for="one in names.trips"
                        :key="one.title"
                        :value="`trip:${one.title}`"
                    >
                        {{ one.title }}
                    </option>
                </optgroup>
            </select>

            <div v-if="table" class="flex flex-wrap items-center gap-2">
                <select
                    v-model="how"
                    :class="select"
                    data-test="note-value-build-how"
                >
                    <option
                        v-for="one in TABLE_HOW"
                        :key="one.how"
                        :value="one.how"
                    >
                        {{ one.label }}
                    </option>
                </select>
                <select
                    v-model="column"
                    :class="select"
                    data-test="note-value-build-column"
                >
                    <option
                        v-for="one in table.columns"
                        :key="one.name"
                        :value="one.name"
                    >
                        {{ one.label }}
                    </option>
                </select>
            </div>

            <div v-else-if="trip" class="flex flex-wrap items-center gap-2">
                <select
                    v-model="part"
                    :class="select"
                    data-test="note-value-build-part"
                >
                    <option
                        v-for="(said, name) in TRIP_PARTS"
                        :key="name"
                        :value="name"
                    >
                        {{ said }}
                    </option>
                    <option value="day.cost">a day’s cost</option>
                    <option value="day.date">a day’s date</option>
                </select>
                <label
                    v-if="part.startsWith('day.')"
                    class="flex items-center gap-1"
                >
                    day
                    <input
                        v-model.number="day"
                        type="number"
                        min="1"
                        :max="trip.days || 60"
                        :class="[select, 'w-16']"
                    />
                </label>
            </div>

            <p class="text-muted-foreground font-mono text-xs break-all">
                {{ built || '…' }}
            </p>
            <div class="flex gap-2">
                <Button
                    type="button"
                    size="sm"
                    class="h-7 text-xs"
                    :disabled="!built"
                    data-test="note-value-build-use"
                    @click="take"
                >
                    Use this
                </Button>
                <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    class="h-7 text-xs"
                    @click="building = false"
                >
                    Cancel
                </Button>
            </div>
        </div>
    </FormulaBox>
</template>
