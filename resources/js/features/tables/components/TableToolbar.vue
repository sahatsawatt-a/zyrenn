<script setup lang="ts">
import {
    ArrowDownWideNarrow,
    ArrowUpDown,
    ArrowUpNarrowWide,
    Download,
    Eye,
    ListFilter,
    Upload,
    Plus,
    Redo2,
    Rows3,
    Search,
    Trash2,
    Undo2,
    X,
} from '@lucide/vue';
import Tip from '@/components/common/Tip.vue';
import { computed, ref } from 'vue';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuLabel,
    DropdownMenuRadioGroup,
    DropdownMenuRadioItem,
    DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import {
    Popover,
    PopoverContent,
    PopoverTrigger,
} from '@/components/ui/popover';
import { columnIcon } from '@/features/tables/composables/columnTypes';
import TicketPick from '@/features/tickets/components/TicketPick.vue';
import FilterRow from './FilterRow.vue';
import TableFormatRules from './TableFormatRules.vue';
import TableImportDialog from './TableImportDialog.vue';
import { useTableStore } from '@/features/tables/composables/useTableStore';
import type { TableDensity } from '@/types';

const emit = defineEmits<{
    (e: 'open-add-column'): void;
}>();

const store = useTableStore();
const fieldSearch = ref('');

const MATCHES = [
    { value: 'and', label: 'All' },
    { value: 'or', label: 'Any' },
] as const;

// Joining by any, and groups, stay out of the way until asked for
const groupsWanted = ref(false);
const showGroups = computed(
    () => groupsWanted.value || store.filtersGrouped.value,
);

const clearAllFilters = () => {
    store.clearFilters();
    groupsWanted.value = false;
};

const DENSITIES: TableDensity[] = ['compact', 'normal', 'spacious'];

const hiddenCount = computed(
    () => store.columns.value.filter((column) => column.hidden).length,
);

const listedFields = computed(() => {
    const search = fieldSearch.value.toLowerCase();

    return search
        ? store.columns.value.filter((column) =>
              column.label.toLowerCase().includes(search),
          )
        : store.columns.value;
});

const sortedLabel = computed(
    () =>
        store.columns.value.find(
            (column) => column.name === store.sort.value?.column,
        )?.label,
);

const sortBy = (column: string) => {
    if (column) {
        store.setSort(column, store.sort.value?.direction ?? 'asc');
    }
};

// The fields on show, and the one sorted by even if it has since been hidden
const columnOptions = computed(() =>
    store.columns.value
        .filter(
            (column) =>
                !column.hidden || column.name === store.sort.value?.column,
        )
        .map((column) => ({
            value: column.name,
            label: column.label,
        })),
);

const rowCount = computed(() => {
    const shown = store.filteredRows.value.length;
    const all = store.rows.value.length;

    return shown === all
        ? `${all} ${all === 1 ? 'row' : 'rows'}`
        : `${shown} of ${all} rows`;
});

// The small controls inside the popovers, drawn the way the app's inputs are
const importing = ref(false);

const field =
    'h-8 rounded-md border border-input bg-transparent px-2 text-xs text-foreground outline-none focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/40 dark:bg-input/30';
</script>

<template>
    <div class="flex flex-wrap items-center gap-1.5 text-sm">
        <div class="relative mr-1 w-full sm:w-56">
            <Search
                class="text-muted-foreground pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2"
            />
            <input
                v-model="store.searchQuery.value"
                type="text"
                placeholder="Search rows"
                data-test="table-search"
                class="border-input placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-ring/40 dark:bg-input/30 h-8 w-full rounded-md border bg-transparent pr-7 pl-8 text-sm outline-none focus-visible:ring-2"
            />
            <button
                v-if="store.searchQuery.value"
                type="button"
                class="text-muted-foreground hover:text-foreground absolute top-1/2 right-2 -translate-y-1/2 rounded p-0.5"
                title="Clear the search"
                @click="store.searchQuery.value = ''"
            >
                <X class="size-3.5" />
            </button>
        </div>

        <!-- Filter -->
        <Popover>
            <PopoverTrigger as-child>
                <Button
                    :variant="store.filterCount.value ? 'secondary' : 'ghost'"
                    size="sm"
                    data-test="table-filter"
                >
                    <ListFilter />
                    Filter
                    <span
                        v-if="store.filterCount.value"
                        class="bg-primary text-primary-foreground rounded-full px-1.5 text-[10px] leading-4 font-semibold"
                    >
                        {{ store.filterCount.value }}
                    </span>
                </Button>
            </PopoverTrigger>
            <PopoverContent
                align="start"
                class="flex max-h-(--reka-popover-content-available-height) max-w-[calc(100vw-1rem)] flex-col overflow-y-auto p-3"
                :class="showGroups ? 'w-[32rem]' : 'w-[26rem]'"
                data-test="filter-box"
            >
                <div class="mb-2 flex items-center justify-between gap-2">
                    <span class="text-muted-foreground text-xs font-medium">
                        Show rows where…
                    </span>
                    <button
                        v-if="
                            store.filterCount.value ||
                            store.filtersGrouped.value
                        "
                        type="button"
                        class="text-muted-foreground hover:text-destructive text-xs"
                        data-test="filter-clear"
                        @click="clearAllFilters"
                    >
                        Clear all
                    </button>
                </div>

                <div
                    v-if="showGroups"
                    class="mb-2 flex items-center gap-2 text-xs"
                >
                    <span class="text-muted-foreground">Rows must meet</span>
                    <div
                        class="bg-muted grid grid-cols-2 gap-0.5 rounded-md p-0.5"
                    >
                        <button
                            v-for="match in MATCHES"
                            :key="match.value"
                            type="button"
                            class="rounded px-2 py-0.5 font-medium whitespace-nowrap transition-colors"
                            :class="
                                store.filterMatch.value === match.value
                                    ? 'bg-background text-foreground shadow-xs'
                                    : 'text-muted-foreground hover:text-foreground'
                            "
                            :aria-pressed="
                                store.filterMatch.value === match.value
                            "
                            :data-test="`filter-match-${match.value}`"
                            @click="store.filterMatch.value = match.value"
                        >
                            {{ match.label }}
                        </button>
                    </div>
                </div>

                <p
                    v-if="!store.filterCount.value"
                    class="text-muted-foreground py-3 text-center text-xs"
                >
                    No filters yet.
                </p>

                <div class="flex flex-col gap-1.5">
                    <template
                        v-for="(filter, at) in store.filters.value"
                        :key="filter.id"
                    >
                        <span
                            v-if="showGroups && at > 0"
                            class="text-muted-foreground text-[11px] font-medium uppercase"
                            data-test="filter-join"
                        >
                            {{ store.filterMatch.value }}
                        </span>
                        <FilterRow
                            :filter="filter"
                            @remove="store.removeFilter(filter.id)"
                        />
                    </template>

                    <template
                        v-for="(group, at) in store.filterGroups.value"
                        :key="group.id"
                    >
                        <span
                            v-if="store.filters.value.length || at > 0"
                            class="text-muted-foreground text-[11px] font-medium uppercase"
                            data-test="filter-join"
                        >
                            {{ store.filterMatch.value }}
                        </span>
                        <div
                            class="flex flex-col gap-1.5 rounded-md border p-2"
                            data-test="filter-group"
                        >
                            <div class="flex items-center gap-2 text-xs">
                                <span class="text-muted-foreground">
                                    A group that meets
                                </span>
                                <div
                                    class="bg-muted grid grid-cols-2 gap-0.5 rounded-md p-0.5"
                                >
                                    <button
                                        v-for="match in MATCHES"
                                        :key="match.value"
                                        type="button"
                                        class="rounded px-2 py-0.5 font-medium whitespace-nowrap transition-colors"
                                        :class="
                                            group.match === match.value
                                                ? 'bg-background text-foreground shadow-xs'
                                                : 'text-muted-foreground hover:text-foreground'
                                        "
                                        :aria-pressed="
                                            group.match === match.value
                                        "
                                        :data-test="`group-match-${match.value}`"
                                        @click="group.match = match.value"
                                    >
                                        {{ match.label }}
                                    </button>
                                </div>
                                <Button
                                    variant="ghost"
                                    size="icon-sm"
                                    class="ml-auto"
                                    title="Remove this group"
                                    data-test="group-remove"
                                    @click="store.removeGroup(group.id)"
                                >
                                    <Trash2 class="size-3.5" />
                                </Button>
                            </div>
                            <template
                                v-for="(filter, inside) in group.filters"
                                :key="filter.id"
                            >
                                <span
                                    v-if="inside > 0"
                                    class="text-muted-foreground text-[11px] font-medium uppercase"
                                >
                                    {{ group.match }}
                                </span>
                                <FilterRow
                                    :filter="filter"
                                    @remove="
                                        store.removeFromGroup(
                                            group.id,
                                            filter.id,
                                        )
                                    "
                                />
                            </template>
                            <Button
                                variant="ghost"
                                size="sm"
                                class="text-muted-foreground self-start"
                                data-test="group-add-condition"
                                @click="store.addToGroup(group.id)"
                            >
                                <Plus /> Add a condition
                            </Button>
                        </div>
                    </template>
                </div>

                <div class="mt-2 flex flex-wrap items-center gap-1">
                    <Button
                        variant="ghost"
                        size="sm"
                        class="text-muted-foreground"
                        @click="store.addFilter()"
                    >
                        <Plus /> Add a filter
                    </Button>
                    <Button
                        v-if="showGroups"
                        variant="ghost"
                        size="sm"
                        class="text-muted-foreground"
                        data-test="filter-add-group"
                        @click="store.addGroup()"
                    >
                        <Plus /> Add a group
                    </Button>
                    <button
                        v-if="!showGroups"
                        type="button"
                        class="text-muted-foreground hover:text-foreground ml-auto text-xs"
                        data-test="filter-more"
                        @click="groupsWanted = true"
                    >
                        Any of these, or groups
                    </button>
                    <button
                        v-else-if="!store.filtersGrouped.value"
                        type="button"
                        class="text-muted-foreground hover:text-foreground ml-auto text-xs"
                        data-test="filter-less"
                        @click="groupsWanted = false"
                    >
                        Just the list
                    </button>
                </div>
            </PopoverContent>
        </Popover>

        <!-- Sort -->
        <Popover>
            <PopoverTrigger as-child>
                <Button
                    :variant="store.sort.value ? 'secondary' : 'ghost'"
                    size="sm"
                    data-test="table-sort"
                >
                    <ArrowUpDown />
                    <template v-if="store.sort.value">
                        {{ sortedLabel }}
                        <ArrowUpNarrowWide
                            v-if="store.sort.value.direction === 'asc'"
                        />
                        <ArrowDownWideNarrow v-else />
                    </template>
                    <template v-else>Sort</template>
                </Button>
            </PopoverTrigger>
            <PopoverContent align="start" class="w-72 p-3">
                <div class="mb-2 flex items-center justify-between">
                    <span class="text-muted-foreground text-xs font-medium">
                        Sort rows by
                    </span>
                    <button
                        v-if="store.sort.value"
                        type="button"
                        class="text-muted-foreground hover:text-destructive text-xs"
                        @click="store.clearSort()"
                    >
                        Clear
                    </button>
                </div>
                <TicketPick
                    compact
                    label="Sort by"
                    placeholder="Pick a column"
                    class="w-full"
                    data-test="table-sort-column"
                    :model-value="store.sort.value?.column ?? ''"
                    :options="columnOptions"
                    @update:model-value="sortBy"
                />
                <div
                    v-if="store.sort.value"
                    class="bg-muted mt-2 grid grid-cols-2 gap-1 rounded-md p-1"
                >
                    <button
                        v-for="direction in ['asc', 'desc'] as const"
                        :key="direction"
                        type="button"
                        class="rounded px-2 py-1 text-xs font-medium transition-colors"
                        :class="
                            store.sort.value.direction === direction
                                ? 'bg-background text-foreground shadow-xs'
                                : 'text-muted-foreground hover:text-foreground'
                        "
                        @click="
                            store.setSort(store.sort.value.column, direction)
                        "
                    >
                        {{ direction === 'asc' ? 'A → Z' : 'Z → A' }}
                    </button>
                </div>
            </PopoverContent>
        </Popover>

        <!-- Which columns show -->
        <Popover>
            <PopoverTrigger as-child>
                <Button
                    :variant="hiddenCount ? 'secondary' : 'ghost'"
                    size="sm"
                    data-test="table-fields"
                >
                    <Eye />
                    {{ hiddenCount ? `${hiddenCount} hidden` : 'Fields' }}
                </Button>
            </PopoverTrigger>
            <PopoverContent align="start" class="w-64 p-2">
                <input
                    v-model="fieldSearch"
                    type="text"
                    placeholder="Find a field"
                    :class="[field, 'mb-1.5 w-full']"
                />
                <div class="flex max-h-64 flex-col overflow-y-auto">
                    <label
                        v-for="column in listedFields"
                        :key="column.name"
                        class="hover:bg-muted flex items-center gap-2 rounded-md px-2 py-1.5 text-sm"
                        :class="
                            column.isPrimary
                                ? 'cursor-not-allowed opacity-60'
                                : 'cursor-pointer'
                        "
                    >
                        <Checkbox
                            :model-value="!column.hidden"
                            :disabled="column.isPrimary"
                            @update:model-value="
                                store.toggleColumnVisibility(column.name)
                            "
                        />
                        <component
                            :is="columnIcon(column.type)"
                            class="text-muted-foreground size-3.5 shrink-0"
                        />
                        <span class="truncate">{{ column.label }}</span>
                    </label>
                </div>
                <Button
                    v-if="hiddenCount"
                    variant="ghost"
                    size="sm"
                    class="text-muted-foreground mt-1 w-full"
                    @click="store.showAllColumns()"
                >
                    Show all
                </Button>
            </PopoverContent>
        </Popover>

        <TableFormatRules />

        <!-- Row height -->
        <DropdownMenu>
            <DropdownMenuTrigger as-child>
                <Button variant="ghost" size="sm" data-test="table-density">
                    <Rows3 />
                    <span class="capitalize">{{ store.density.value }}</span>
                </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start" class="w-40">
                <DropdownMenuLabel class="text-muted-foreground text-xs">
                    Row height
                </DropdownMenuLabel>
                <DropdownMenuRadioGroup
                    :model-value="store.density.value"
                    @update:model-value="
                        store.density.value = $event as TableDensity
                    "
                >
                    <DropdownMenuRadioItem
                        v-for="density in DENSITIES"
                        :key="density"
                        :value="density"
                        class="capitalize"
                    >
                        {{ density }}
                    </DropdownMenuRadioItem>
                </DropdownMenuRadioGroup>
            </DropdownMenuContent>
        </DropdownMenu>

        <div class="ml-auto flex items-center gap-1.5">
            <span
                class="text-muted-foreground mr-1 text-xs tabular-nums"
                data-test="table-count"
            >
                {{ rowCount }}
            </span>
            <Tip text="Undo (Ctrl+Z)">
                <Button
                    variant="ghost"
                    size="icon-sm"
                    aria-label="Undo"
                    data-test="table-undo"
                    :disabled="!store.canUndo.value"
                    @click="store.undo()"
                >
                    <Undo2 />
                </Button>
            </Tip>
            <Tip text="Redo (Ctrl+Shift+Z)">
                <Button
                    variant="ghost"
                    size="icon-sm"
                    aria-label="Redo"
                    data-test="table-redo"
                    :disabled="!store.canRedo.value"
                    @click="store.redo()"
                >
                    <Redo2 />
                </Button>
            </Tip>
            <Button
                variant="ghost"
                size="sm"
                title="Bring rows in from a CSV file"
                data-test="table-import"
                @click="importing = true"
            >
                <Upload />
                <span class="hidden md:inline">Import</span>
            </Button>
            <TableImportDialog v-model:open="importing" />
            <DropdownMenu>
                <DropdownMenuTrigger as-child>
                    <Button
                        variant="ghost"
                        size="sm"
                        title="Download the rows shown"
                        data-test="table-export"
                    >
                        <Download />
                        <span class="hidden md:inline">Export</span>
                    </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" class="w-48">
                    <DropdownMenuLabel class="text-muted-foreground text-xs">
                        The rows and columns shown
                    </DropdownMenuLabel>
                    <DropdownMenuItem
                        data-test="table-export-csv"
                        @select="store.exportToCsv()"
                    >
                        CSV (.csv)
                    </DropdownMenuItem>
                    <DropdownMenuItem
                        data-test="table-export-excel"
                        @select="store.exportToExcel()"
                    >
                        Excel (.xlsx)
                    </DropdownMenuItem>
                </DropdownMenuContent>
            </DropdownMenu>
            <Button
                variant="outline"
                size="sm"
                data-test="add-column"
                @click="emit('open-add-column')"
            >
                <Plus /> Field
            </Button>
            <Button size="sm" data-test="add-row" @click="store.addRow()">
                <Plus /> Row
            </Button>
        </div>
    </div>
</template>
