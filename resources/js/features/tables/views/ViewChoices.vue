<script setup lang="ts">
import { Checkbox } from '@/components/ui/checkbox';
import {
    Popover,
    PopoverContent,
    PopoverTrigger,
} from '@/components/ui/popover';
import TicketPick from '@/features/tickets/components/TicketPick.vue';
import { NUMBER_TYPES } from '@/features/tables/views/views';
import type { TableViewName, ViewOptions } from '@/features/tables/views/views';

// What a view is drawn by -- a card's name and picture, the board's groups,
// the calendar's dates, a chart's x and y -- as dropdowns. Shared by a table
// shown in a note, which names columns by their labels, and the Tables app,
// which names them by their names: `columns` says which, as each one's value.
const props = defineProps<{
    view: TableViewName;
    columns: { value: string; label: string; type: string }[];
    options: ViewOptions;
}>();

const emit = defineEmits<{
    // '' for none
    choose: [Partial<Record<keyof ViewOptions, string | string[]>>];
}>();

// "None": a choice can't be empty in a Select, so it stands for one
const NONE = { value: '__none__', label: '—' };

const columnsOf = (kinds?: string[]) =>
    props.columns
        .filter((column) => !kinds || kinds.includes(column.type))
        .map(({ value, label }) => ({ value, label }));

const choose = (key: keyof ViewOptions, value: string) =>
    emit('choose', { [key]: value === NONE.value ? '' : value });

const ys = () => props.options.y ?? [];
const toggleY = (value: string, on: boolean) =>
    emit('choose', {
        y: on ? [...ys(), value] : ys().filter((each) => each !== value),
    });
const labelOf = (value: string) =>
    props.columns.find((column) => column.value === value)?.label ?? value;
</script>

<template>
    <TicketPick
        v-if="view === 'gallery' || view === 'board' || view === 'calendar'"
        compact
        label="Name"
        placeholder="Name…"
        data-test="view-choice-title"
        :model-value="options.title ?? ''"
        :options="[NONE, ...columnsOf()]"
        @update:model-value="choose('title', $event)"
    />
    <TicketPick
        v-if="view === 'gallery'"
        compact
        label="Picture"
        placeholder="Picture…"
        data-test="view-choice-picture"
        :model-value="options.picture ?? ''"
        :options="[NONE, ...columnsOf(['url', 'varchar', 'text', 'formula'])]"
        @update:model-value="choose('picture', $event)"
    />
    <TicketPick
        v-if="view === 'board'"
        compact
        label="Group by"
        placeholder="Group by…"
        data-test="view-choice-group"
        :model-value="options.group ?? ''"
        :options="columnsOf(['select', 'multi_select'])"
        @update:model-value="choose('group', $event)"
    />
    <TicketPick
        v-if="view === 'calendar'"
        compact
        label="Date"
        placeholder="Date…"
        data-test="view-choice-date"
        :model-value="options.date ?? ''"
        :options="columnsOf(['date', 'formula'])"
        @update:model-value="choose('date', $event)"
    />

    <template v-if="view === 'chart'">
        <TicketPick
            compact
            label="Chart"
            data-test="view-choice-chart"
            :model-value="options.chart ?? 'bar'"
            :options="[
                { value: 'bar', label: 'Bars' },
                { value: 'line', label: 'Line' },
                { value: 'pie', label: 'Pie' },
            ]"
            @update:model-value="choose('chart', $event)"
        />
        <TicketPick
            compact
            label="Along the bottom"
            placeholder="Along the bottom…"
            data-test="view-choice-x"
            :model-value="options.x ?? ''"
            :options="columnsOf()"
            @update:model-value="choose('x', $event)"
        />
        <Popover>
            <PopoverTrigger class="view-chip" data-test="table-block-y">
                {{ ys().length ? ys().map(labelOf).join(', ') : 'Numbers…' }}
            </PopoverTrigger>
            <PopoverContent class="w-56 p-2" align="start">
                <label
                    v-for="column in columnsOf(NUMBER_TYPES)"
                    :key="column.value"
                    class="hover:bg-muted flex cursor-pointer items-center gap-2 rounded px-2 py-1 text-sm"
                >
                    <Checkbox
                        :model-value="ys().includes(column.value)"
                        @update:model-value="
                            toggleY(column.value, $event === true)
                        "
                    />
                    {{ column.label }}
                </label>
            </PopoverContent>
        </Popover>
        <TicketPick
            compact
            label="Rows that share"
            data-test="view-choice-sum"
            :model-value="options.sum ?? 'sum'"
            :options="[
                { value: 'sum', label: 'Added up' },
                { value: 'avg', label: 'Averaged' },
                { value: 'count', label: 'Counted' },
            ]"
            @update:model-value="choose('sum', $event)"
        />
    </template>
</template>

<style scoped>
.view-chip {
    display: inline-flex;
    align-items: center;
    height: 1.75rem;
    max-width: 14rem;
    padding: 0 0.375rem;
    overflow: hidden;
    font-size: 0.75rem;
    color: var(--muted-foreground);
    text-overflow: ellipsis;
    white-space: nowrap;
    border: 1px solid var(--border);
    border-radius: var(--radius-sm);
    background-color: var(--background);
}
.view-chip:hover {
    color: var(--foreground);
}
</style>
