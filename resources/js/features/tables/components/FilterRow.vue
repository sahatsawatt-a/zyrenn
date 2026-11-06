<script setup lang="ts">
import { Trash2 } from '@lucide/vue';
import { computed } from 'vue';
import DateTimeField from '@/components/common/DateTimeField.vue';
import { Button } from '@/components/ui/button';
import { useTableStore } from '@/features/tables/composables/useTableStore';
import TicketPick from '@/features/tickets/components/TicketPick.vue';
import type { FilterOperator, TableFilter } from '@/types';

// One condition, in the plain list of filters or in a group.
const props = defineProps<{ filter: TableFilter }>();

const emit = defineEmits<{ (e: 'remove'): void }>();

const store = useTableStore();

const OPERATORS: { value: FilterOperator; label: string }[] = [
    { value: 'contains', label: 'contains' },
    { value: 'not_contains', label: 'does not contain' },
    { value: 'equals', label: 'is' },
    { value: 'not_equals', label: 'is not' },
    { value: 'gt', label: '>' },
    { value: 'lt', label: '<' },
    { value: 'is_empty', label: 'is empty' },
    { value: 'is_not_empty', label: 'is not empty' },
];

// The fields on show, and this condition's own even if it has since been hidden
const columnOptions = computed(() =>
    store.columns.value
        .filter(
            (column) => !column.hidden || column.name === props.filter.column,
        )
        .map((column) => ({
            value: column.name,
            label: column.label,
        })),
);

const asksValue = computed(
    () => !['is_empty', 'is_not_empty'].includes(props.filter.operator),
);
const isDate = computed(
    () =>
        store.columns.value.find(
            (column) => column.name === props.filter.column,
        )?.type === 'date',
);

const field =
    'h-8 rounded-md border border-input bg-transparent px-2 text-xs text-foreground outline-none focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/40 dark:bg-input/30';
</script>

<template>
    <div class="flex items-start gap-1.5" data-test="filter-row">
        <div class="flex min-w-0 flex-1 flex-wrap items-center gap-1.5">
            <TicketPick
                v-model="filter.column"
                compact
                label="Column"
                class="min-w-20 flex-1"
                :options="columnOptions"
            />
            <TicketPick
                compact
                label="How it compares"
                class="w-32"
                :model-value="filter.operator"
                :options="OPERATORS"
                @update:model-value="filter.operator = $event as FilterOperator"
            />
            <DateTimeField
                v-if="asksValue && isDate"
                :model-value="filter.value"
                kind="date"
                label="Date"
                class="min-w-20 flex-1"
                data-test="table-filter-date"
                @update:model-value="filter.value = $event ?? ''"
            />
            <input
                v-else-if="asksValue"
                v-model="filter.value"
                type="text"
                placeholder="Value"
                data-test="filter-value"
                :class="[field, 'min-w-20 flex-1']"
            />
        </div>
        <Button
            variant="ghost"
            size="icon-sm"
            title="Remove this filter"
            @click="emit('remove')"
        >
            <Trash2 class="size-3.5" />
        </Button>
    </div>
</template>
