<script setup lang="ts">
import { computed } from 'vue';
import { cellText } from '@/features/tables/composables/cellText';
import { chipClass } from '@/features/tables/composables/tones';
import CellShown from '@/features/tables/views/CellShown.vue';
import { shown } from '@/features/tables/views/views';
import type { ViewOptions } from '@/features/tables/views/views';
import type { ColumnMeta, RowData } from '@/types';

// The rows as cards in columns, one column for each choice of a choice
// column -- in the choices' own order, then any value that isn't one, then
// the rows with none.
const props = defineProps<{
    columns: ColumnMeta[];
    rows: RowData[];
    options: ViewOptions;
}>();

const NONE = '\u0000';

const by = computed(() =>
    props.columns.find((column) => column.name === props.options.group),
);
const titleColumn = computed(
    () =>
        props.columns.find((column) => column.name === props.options.title) ??
        props.columns.find((column) => column !== by.value),
);
// A few of the rest: a link, often a picture's, says little on a card
const fields = computed(() =>
    props.columns
        .filter(
            (column) =>
                column !== by.value &&
                column !== titleColumn.value &&
                column.type !== 'url',
        )
        .slice(0, 3),
);

const lanes = computed(() => {
    const column = by.value;

    if (!column) {
        return [];
    }

    const groups = new Map<string, RowData[]>(
        (column.options ?? []).map((option) => [option.value, []]),
    );

    for (const row of props.rows) {
        const value = row[column.name];
        const keys = Array.isArray(value)
            ? value.map(String)
            : value === null || value === undefined || value === ''
              ? [NONE]
              : [cellText(value)];

        for (const key of keys.length ? keys : [NONE]) {
            groups.set(key, [...(groups.get(key) ?? []), row]);
        }
    }

    return [...groups.entries()].map(([key, rows]) => ({
        key,
        label: key === NONE ? `No ${column.label.toLowerCase()}` : key,
        color: column.options?.find((option) => option.value === key)?.color,
        rows,
    }));
});
</script>

<template>
    <p v-if="!by" class="text-muted-foreground p-6 text-center text-sm">
        Choose a column to group by.
    </p>
    <div
        v-else
        class="flex snap-x gap-3 overflow-x-auto p-3"
        data-test="view-board"
    >
        <section
            v-for="lane in lanes"
            :key="lane.key"
            class="bg-muted/50 flex min-w-44 flex-1 snap-start flex-col gap-2 rounded-xl p-2"
        >
            <header class="flex items-center justify-between gap-2 px-1">
                <span
                    class="truncate rounded-md px-1.5 py-0.5 text-xs font-medium"
                    :class="chipClass(lane.color)"
                    >{{ lane.label }}</span
                >
                <span class="text-muted-foreground text-xs tabular-nums">{{
                    lane.rows.length
                }}</span>
            </header>
            <article
                v-for="row in lane.rows"
                :key="row.id"
                class="bg-background flex flex-col gap-1 rounded-lg border p-2 text-sm"
            >
                <p class="font-medium">
                    {{
                        titleColumn
                            ? shown(row[titleColumn.name], titleColumn) ||
                              'Untitled'
                            : 'Untitled'
                    }}
                </p>
                <p
                    v-for="field in fields"
                    :key="field.name"
                    class="text-muted-foreground flex justify-between gap-2 text-xs"
                >
                    <span>{{ field.label }}</span>
                    <span class="text-foreground truncate"
                        ><CellShown :column="field" :value="row[field.name]"
                    /></span>
                </p>
            </article>
        </section>
    </div>
</template>
