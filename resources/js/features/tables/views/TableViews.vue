<script setup lang="ts">
import { computed, defineAsyncComponent } from 'vue';
import TableBoardView from '@/features/tables/views/TableBoardView.vue';
import TableCalendarView from '@/features/tables/views/TableCalendarView.vue';
import TableChartView from '@/features/tables/views/TableChartView.vue';
import TableGalleryView from '@/features/tables/views/TableGalleryView.vue';
import TableGridView from '@/features/tables/views/TableGridView.vue';
import type { FormatRule } from '@/features/tables/lib/formats';
import type { TableViewName, ViewOptions } from '@/features/tables/views/views';
import type { ColumnMeta, RowData } from '@/types';

// One table, looked at one way: the views a table shown in a note offers,
// and the Tables app's besides its grid. `shown` is how many of the columns
// a table or a gallery shows; the rest are only what the view is drawn by.
const props = defineProps<{
    view: TableViewName;
    columns: ColumnMeta[];
    rows: RowData[];
    options: ViewOptions;
    shown?: number;
    // The table's colour rules, for a table drawn as a table
    rules?: FormatRule[];
}>();

// The map brings the map's code with it; most tables never show one
const TableMapView = defineAsyncComponent(
    () => import('@/features/tables/components/TableMapView.vue'),
);

const visible = computed(() =>
    props.columns.slice(0, props.shown ?? props.columns.length),
);
</script>

<template>
    <TableGridView
        v-if="view === 'table'"
        :columns="visible"
        :rows="rows"
        :rules="rules"
    />
    <TableGalleryView
        v-else-if="view === 'gallery'"
        :columns="columns"
        :rows="rows"
        :options="options"
        :visible-count="shown"
    />
    <TableBoardView
        v-else-if="view === 'board'"
        :columns="columns"
        :rows="rows"
        :options="options"
    />
    <TableCalendarView
        v-else-if="view === 'calendar'"
        :columns="columns"
        :rows="rows"
        :options="options"
    />
    <TableChartView
        v-else-if="view === 'chart'"
        :columns="columns"
        :rows="rows"
        :options="options"
    />
    <!-- A column, as the Tables app's: the map fills what is left of it -->
    <div v-else class="flex h-96 flex-col" data-test="view-map">
        <TableMapView :columns="columns" :rows="rows" />
    </div>
</template>
