<script setup lang="ts">
import { computed } from 'vue';
import CellRegistry from './CellRegistry.vue';
import { frozenStyle } from '@/features/tables/lib/freeze';
import { Checkbox } from '@/components/ui/checkbox';
import { fillClass } from '@/features/tables/composables/tones';
import { formatOf } from '@/features/tables/lib/formats';
import type { FormatRule } from '@/features/tables/lib/formats';
import type { ColumnMeta, RowData } from '@/types';

const props = defineProps<{
    row: RowData;
    rowIndex: number;
    columns: ColumnMeta[];
    isSelected: boolean;
    densityPaddingClass: string;
    // The table's colour rules
    rules?: FormatRule[];
    // How many columns stay put at the left
    frozen?: number;
}>();

const format = computed(() => formatOf(props.rules, props.row));
const widths = computed(() =>
    props.columns.map((column) => column.width || 180),
);

const emit = defineEmits<{
    (e: 'toggle-row-selection', rowId: number): void;
    (
        e: 'patch-cell',
        rowId: number,
        columnName: string,
        value: unknown,
        index: number,
    ): void;
}>();
</script>

<template>
    <!-- The row's colour is solid, so the pinned number cell can inherit it -->
    <div
        data-test="table-row"
        :data-tone="format.row"
        class="group/row border-border/60 flex border-b transition-colors"
        :class="
            isSelected
                ? 'bg-[color-mix(in_oklab,var(--primary)_8%,var(--card))]'
                : format.row
                  ? fillClass(format.row)
                  : 'bg-card hover:bg-[color-mix(in_oklab,var(--muted)_60%,var(--card))]'
        "
    >
        <div
            class="border-border/60 text-muted-foreground sticky left-0 z-10 flex w-14 shrink-0 items-center justify-center border-r bg-inherit text-xs tabular-nums"
        >
            <span :class="isSelected ? 'hidden' : 'group-hover/row:hidden'">
                {{ rowIndex + 1 }}
            </span>
            <Checkbox
                :model-value="isSelected"
                data-test="select-row"
                :class="isSelected ? '' : 'hidden group-hover/row:flex'"
                @update:model-value="emit('toggle-row-selection', row.id)"
            />
        </div>

        <div
            v-for="(column, index) in columns"
            :key="column.name"
            :data-column="column.name"
            :data-tone="format.cells[column.name]"
            :style="{
                width: `${column.width || 180}px`,
                ...frozenStyle(widths, index, frozen ?? 0),
            }"
            class="border-border/60 focus-within:ring-primary/50 relative flex shrink-0 items-center border-r focus-within:ring-2 focus-within:ring-inset"
            :class="[
                densityPaddingClass,
                // A cell's own colour; a frozen one with none takes the row's,
                // so what scrolls under it doesn't show through
                fillClass(format.cells[column.name]) ||
                    (index < (frozen ?? 0) ? 'bg-inherit' : ''),
            ]"
        >
            <CellRegistry
                :column="column"
                :model-value="row[column.name]"
                @update:model-value="
                    emit('patch-cell', row.id, column.name, $event, rowIndex)
                "
            />
        </div>

        <div class="w-12 shrink-0" />
    </div>
</template>
