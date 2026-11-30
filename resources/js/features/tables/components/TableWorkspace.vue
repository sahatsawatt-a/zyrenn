<script setup lang="ts">
import { useEventListener } from '@vueuse/core';
import {
    CalendarDays,
    ChartColumn,
    Kanban,
    LayoutGrid,
    Map as MapIcon,
    Table2,
    TriangleAlert,
} from '@lucide/vue';
import { computed, defineAsyncComponent, ref, watch } from 'vue';
import BulkSelectionBar from './BulkSelectionBar.vue';
import { Button } from '@/components/ui/button';
import ColumnDialog from './ColumnDialog.vue';
import GridViewGrid from './GridViewGrid.vue';
import TableParameters from './TableParameters.vue';
import TableToolbar from './TableToolbar.vue';
import {
    activeTable,
    activeView,
    columns,
    lookOptions,
    lookView,
    personalLook,
    selectedRowIds,
} from '@/features/tables/composables/useTableState';
import { useTableStore } from '@/features/tables/composables/useTableStore';
import { saveLook } from '@/features/tables/lib/api';
import TableViews from '@/features/tables/views/TableViews.vue';
import ViewChoices from '@/features/tables/views/ViewChoices.vue';
import { fillIn } from '@/features/tables/views/views';
import type { TableLook, ViewOptions } from '@/features/tables/views/views';
import type { ColumnMeta, ColumnOption, ColumnType } from '@/types';

// The whole table: toolbar, grid, the bar for what is selected, and the dialog
// for a column. It works on the shared table state, so whichever page shows
// it -- a saved table or the demo -- only has to load that state first.
const store = useTableStore();

// The map brings the map's code with it: fetched on the Map tab, as a
// note's table view does (views/TableViews)
const TableMapView = defineAsyncComponent(() => import('./TableMapView.vue'));

// Ctrl+Z and Ctrl+Shift+Z (or Ctrl+Y) take a change back, from anywhere in the
// grid. Boxes outside it, like the search or a dialog's fields, keep their own undo.
useEventListener(window, 'keydown', (event: KeyboardEvent) => {
    if (!(event.ctrlKey || event.metaKey) || event.altKey) {
        return;
    }

    const key = event.key.toLowerCase();

    if (key !== 'z' && key !== 'y') {
        return;
    }

    const target = event.target as HTMLElement | null;
    const typing = target?.closest(
        'input, textarea, select, [contenteditable="true"]',
    );

    if (
        target?.closest('[role="dialog"]') ||
        (typing && !typing.closest('[data-table-cell]'))
    ) {
        return;
    }

    event.preventDefault();

    if (key === 'y' || event.shiftKey) {
        store.redo();
    } else {
        store.undo();
    }
});

const emit = defineEmits<{
    // Formulas or parameters changed: only the server works the rows out again
    (e: 'reload'): void;
}>();

const props = defineProps<{
    // How this person last looked at it; none for the demo
    look?: TableLook;
}>();

// The grid, or the rows as a gallery, a board, a calendar, a chart or on a
// map (#82) -- the views a note shows a table through. Each is offered once
// the table has a column for it; which one, and what it is drawn by, is
// remembered for each person on the server
const has = (kinds: string[]) =>
    columns.value.some((column) => kinds.includes(column.type));
const tabs = computed(() =>
    [
        { value: 'grid', label: 'Grid', icon: Table2, on: true },
        { value: 'gallery', label: 'Gallery', icon: LayoutGrid, on: true },
        {
            value: 'board',
            label: 'Board',
            icon: Kanban,
            on: has(['select', 'multi_select']),
        },
        {
            value: 'calendar',
            label: 'Calendar',
            icon: CalendarDays,
            on: has(['date']),
        },
        { value: 'chart', label: 'Chart', icon: ChartColumn, on: true },
        { value: 'map', label: 'Map', icon: MapIcon, on: has(['location']) },
    ].filter((tab) => tab.on),
);
const chosen = lookView;
const options = lookOptions;
// One taken away with its column goes back to the grid
const view = computed(() =>
    tabs.value.some((tab) => tab.value === chosen.value)
        ? chosen.value
        : 'grid',
);

watch(
    () => props.look,
    (look) => {
        personalLook.value = {
            view: look?.view ?? 'grid',
            options: look?.options ?? {},
        };

        // A saved view the table opened on decides, until it is left
        if (activeView.value === null) {
            chosen.value = personalLook.value.view;
            options.value = personalLook.value.options;
        }
    },
    { immediate: true },
);

// Each a click, so sent as it is made
const keep = () => {
    personalLook.value = { view: chosen.value, options: options.value };

    if (activeTable.value) {
        void saveLook(activeTable.value, {
            view: chosen.value,
            options: options.value,
        }).catch(() => {
            // Only how it is looked at: tried again with the next choice
        });
    }
};

const pick = (next: TableLook['view']) => {
    chosen.value = next;
    keep();
};

const choose = (
    next: Partial<Record<keyof ViewOptions, string | string[]>>,
) => {
    const out: Record<string, unknown> = { ...options.value };

    for (const [key, value] of Object.entries(next)) {
        if (value === '' || (Array.isArray(value) && !value.length)) {
            delete out[key];
        } else {
            out[key] = value;
        }
    }

    options.value = out as ViewOptions;
    keep();
};

// The columns shown first, then the hidden ones a view may still be drawn by
const viewColumns = computed(() => {
    const own = columns.value.filter((column) => !column.isPrimary);

    return [
        ...own.filter((column) => !column.hidden),
        ...own.filter((column) => column.hidden),
    ];
});
const shownCount = computed(
    () => viewColumns.value.filter((column) => !column.hidden).length,
);
const filled = computed(() => fillIn(viewColumns.value, options.value));

/** From the map back to the grid, with the row picked there selected. */
const showRow = (id: number) => {
    pick('grid');
    selectedRowIds.value = [id];
};

const showColumnDialog = ref(false);
const editingColumn = ref<ColumnMeta | null>(null);
// Why the server wouldn't take a formula, and whether it is being asked
const columnError = ref<string | null>(null);
const columnBusy = ref(false);

watch(showColumnDialog, (isOpen) => {
    if (isOpen) {
        columnError.value = null;
    }
});

const densityPaddingClass = computed(() => {
    switch (store.density.value) {
        case 'compact':
            return 'px-2 py-0.5 min-h-[30px]';
        case 'spacious':
            return 'px-3 py-3 min-h-[52px]';
        default:
            return 'px-2 py-1.5 min-h-[38px]';
    }
});

const isFiltered = computed(
    () =>
        !!store.searchQuery.value ||
        store.filterCount.value > 0 ||
        store.onlyRepeated.value,
);

const clearFilters = () => {
    store.searchQuery.value = '';
    store.onlyRepeated.value = false;
    store.clearFilters();
};

// Rows sharing a value in a column that takes each value once -- from before
// it was made so, or an import -- and those columns, to choose which to keep
const repeatedIn = computed(() => {
    const names = new Set(
        [...store.repeats.value.values()].flatMap((byColumn) =>
            Object.keys(byColumn),
        ),
    );

    return store.columns.value
        .filter((column) => names.has(column.name))
        .map((column) => `“${column.label}”`)
        .join(', ');
});

const openAddColumn = () => {
    editingColumn.value = null;
    showColumnDialog.value = true;
};

const editColumn = (column: ColumnMeta) => {
    editingColumn.value = column;
    showColumnDialog.value = true;
};

const saveColumn = (payload: {
    name: string;
    label: string;
    type: ColumnType;
    options?: ColumnOption[];
    extra?: Partial<ColumnMeta>;
}) => {
    if (payload.type === 'formula') {
        void saveFormula(payload.label, payload.extra ?? {});

        return;
    }

    if (editingColumn.value) {
        void store.updateColumn(editingColumn.value.name, {
            label: payload.label,
            type: payload.type,
            options: payload.options,
            currencySymbol: payload.extra?.currencySymbol,
            maxRating: payload.extra?.maxRating,
            decimals: payload.extra?.decimals,
            summary: payload.extra?.summary,
            limits: payload.extra?.limits,
        });

        return;
    }

    void store.addColumn(
        payload.name,
        payload.label,
        payload.type,
        payload.options,
        payload.extra,
    );
};

/** A formula column is kept once the server has taken its formula, which it then works out. */
const saveFormula = async (label: string, extra: Partial<ColumnMeta>) => {
    columnBusy.value = true;
    columnError.value = await store.saveFormulaColumn(
        editingColumn.value?.name ?? null,
        { ...extra, label },
    );
    columnBusy.value = false;

    if (columnError.value === null) {
        showColumnDialog.value = false;
        emit('reload');
    }
};

const duplicateSelected = () => {
    store.selectedRowIds.value.forEach((id) => void store.duplicateRow(id));
};
</script>

<template>
    <div
        class="relative flex h-full min-h-0 w-full flex-col gap-3"
        data-test="table-workspace"
    >
        <div class="flex flex-wrap items-start gap-2">
            <TableToolbar
                class="min-w-0 flex-1"
                @open-add-column="openAddColumn"
            />
            <div
                class="flex rounded-md border p-0.5 text-xs"
                role="tablist"
                aria-label="View"
                data-test="table-view"
            >
                <button
                    v-for="tab in tabs"
                    :key="tab.value"
                    type="button"
                    role="tab"
                    :aria-selected="view === tab.value"
                    :aria-label="tab.label"
                    class="flex items-center gap-1.5 rounded px-2 py-1"
                    :class="
                        view === tab.value
                            ? 'bg-primary text-primary-foreground'
                            : 'hover:bg-accent'
                    "
                    :data-test="`tab-${tab.value}`"
                    @click="pick(tab.value as TableLook['view'])"
                >
                    <component :is="tab.icon" class="size-3.5" />
                    <span class="hidden lg:inline">{{ tab.label }}</span>
                </button>
            </div>
        </div>

        <TableParameters @saved="emit('reload')" />

        <div
            v-if="store.repeats.value.size"
            class="flex flex-wrap items-center gap-2 rounded-md border border-amber-500/40 bg-amber-500/10 px-3 py-1.5 text-sm"
            data-test="table-repeats"
        >
            <TriangleAlert class="size-4 shrink-0 text-amber-500" />
            <span class="min-w-0 flex-1">
                {{ store.repeats.value.size }} rows share a value in
                {{ repeatedIn }}, which takes each value once. Tick the ones to
                remove and delete them, or change their values.
            </span>
            <Button
                size="sm"
                variant="outline"
                data-test="table-repeats-show"
                @click="store.onlyRepeated.value = !store.onlyRepeated.value"
            >
                {{ store.onlyRepeated.value ? 'Show all rows' : 'Show them' }}
            </Button>
        </div>

        <TableMapView
            v-if="view === 'map'"
            :columns="store.visibleColumns.value"
            :rows="store.filteredRows.value"
            @show-row="showRow"
        />
        <div
            v-else-if="view !== 'grid'"
            class="flex min-h-0 flex-1 flex-col overflow-hidden rounded-lg border"
            data-test="table-look"
        >
            <div
                class="bg-muted flex flex-wrap items-center gap-1.5 border-b px-2 py-1.5"
            >
                <ViewChoices
                    :view="view"
                    :columns="
                        viewColumns.map((column) => ({
                            value: column.name,
                            label: column.label,
                            type: column.type,
                        }))
                    "
                    :options="filled"
                    @choose="choose"
                />
            </div>
            <div class="min-h-0 flex-1 overflow-auto">
                <TableViews
                    :view="view"
                    :columns="viewColumns"
                    :rows="store.filteredRows.value"
                    :options="filled"
                    :shown="shownCount"
                />
            </div>
        </div>
        <GridViewGrid
            v-else
            :table-key="store.activeTable.value"
            :columns="store.visibleColumns.value"
            :rows="store.filteredRows.value"
            :selected-row-ids="store.selectedRowIds.value"
            :sort="store.sort.value"
            :is-all-selected="store.isAllSelected.value"
            :is-partially-selected="store.isPartiallySelected.value"
            :is-filtered="isFiltered"
            :density-padding-class="densityPaddingClass"
            :rules="store.formatRules.value"
            :repeats="store.repeats.value"
            @select-all="(checked) => store.handleSelectAll(checked)"
            @toggle-row-selection="(id) => store.toggleRowSelection(id)"
            @patch-cell="
                (id, column, value, index) =>
                    store.patchCellValue(id, column, value, index)
            "
            @add-row="() => void store.addRow()"
            @clear-filters="clearFilters"
            @open-add-column="openAddColumn"
            @edit-column="editColumn"
            @sort-column="(name, direction) => store.setSort(name, direction)"
            @hide-column="(name) => store.toggleColumnVisibility(name)"
            @duplicate-column="(name) => store.duplicateColumn(name)"
            @delete-column="(name) => store.deleteColumn(name)"
            @resize-column="
                (name, width) => store.resizeColumnWidth(name, width)
            "
        />

        <BulkSelectionBar
            :selected-ids="store.selectedRowIds.value"
            @clear="store.selectedRowIds.value = []"
            @delete="store.deleteSelectedRows()"
            @duplicate="duplicateSelected"
        />

        <ColumnDialog
            v-model:open="showColumnDialog"
            :column="editingColumn"
            :error="columnError"
            :busy="columnBusy"
            @save="saveColumn"
            @delete="store.deleteColumn"
        />
    </div>
</template>
