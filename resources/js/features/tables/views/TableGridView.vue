<script setup lang="ts">
import CellShown from '@/features/tables/views/CellShown.vue';
import { isNumeric } from '@/features/tables/views/views';
import type { ColumnMeta, RowData } from '@/types';

// The rows as a table, read-only: numbers lined up on the right.
defineProps<{ columns: ColumnMeta[]; rows: RowData[] }>();
</script>

<template>
    <div class="overflow-x-auto" data-test="view-table">
        <table class="w-full border-collapse text-sm">
            <thead>
                <tr class="border-b">
                    <th
                        v-for="column in columns"
                        :key="column.name"
                        class="text-muted-foreground px-3 py-2 text-xs font-medium whitespace-nowrap"
                        :class="isNumeric(column) ? 'text-right' : 'text-left'"
                    >
                        {{ column.label }}
                    </th>
                </tr>
            </thead>
            <tbody>
                <tr
                    v-for="row in rows"
                    :key="row.id"
                    class="border-b last:border-0"
                >
                    <td
                        v-for="column in columns"
                        :key="column.name"
                        class="px-3 py-1.5 align-top"
                        :class="
                            isNumeric(column)
                                ? 'text-right whitespace-nowrap tabular-nums'
                                : column.type === 'date'
                                  ? 'whitespace-nowrap'
                                  : 'min-w-32'
                        "
                    >
                        <CellShown :column="column" :value="row[column.name]" />
                    </td>
                </tr>
            </tbody>
        </table>
    </div>
</template>
