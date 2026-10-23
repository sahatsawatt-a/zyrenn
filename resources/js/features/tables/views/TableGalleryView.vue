<script setup lang="ts">
import { computed } from 'vue';
import CellShown from '@/features/tables/views/CellShown.vue';
import { pictureOf, shown } from '@/features/tables/views/views';
import type { ViewOptions } from '@/features/tables/views/views';
import type { ColumnMeta, RowData } from '@/types';

// A card for each row: its picture when one of its columns links to one, its
// name, and a few of its other columns.
const props = defineProps<{
    columns: ColumnMeta[];
    rows: RowData[];
    options: ViewOptions;
    visibleCount?: number;
}>();

const titleColumn = computed(
    () =>
        props.columns.find((column) => column.name === props.options.title) ??
        props.columns[0],
);
const pictureColumn = computed(() =>
    props.columns.find((column) => column.name === props.options.picture),
);
// Of the columns shown, those that aren't the card's name or picture
const fields = computed(() =>
    props.columns
        .slice(0, props.visibleCount ?? props.columns.length)
        .filter(
            (column) =>
                column !== titleColumn.value && column !== pictureColumn.value,
        )
        .slice(0, 4),
);
</script>

<template>
    <div
        class="grid grid-cols-2 gap-3 p-3 lg:grid-cols-3"
        data-test="view-gallery"
    >
        <article
            v-for="row in rows"
            :key="row.id"
            class="bg-background flex min-w-0 flex-col overflow-hidden rounded-xl border"
        >
            <img
                v-if="pictureColumn && pictureOf(row[pictureColumn.name])"
                :src="pictureOf(row[pictureColumn.name]) ?? ''"
                alt=""
                loading="lazy"
                class="aspect-[4/3] w-full object-cover"
            />
            <div class="flex min-w-0 flex-col gap-1 p-3">
                <h4 class="truncate text-sm font-semibold">
                    {{
                        titleColumn
                            ? shown(row[titleColumn.name], titleColumn) ||
                              'Untitled'
                            : 'Untitled'
                    }}
                </h4>
                <p
                    v-for="field in fields"
                    :key="field.name"
                    class="flex min-w-0 items-baseline justify-between gap-2 text-xs"
                >
                    <span class="text-muted-foreground shrink-0">{{
                        field.label
                    }}</span>
                    <span class="min-w-0 truncate text-right"
                        ><CellShown :column="field" :value="row[field.name]"
                    /></span>
                </p>
            </div>
        </article>
    </div>
</template>
