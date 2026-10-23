<script setup lang="ts">
import { ChevronLeft, ChevronRight } from '@lucide/vue';
import { useMediaQuery } from '@vueuse/core';
import { computed, ref, watch } from 'vue';
import { Button } from '@/components/ui/button';
import { dayOf, shown } from '@/features/tables/views/views';
import type { ViewOptions } from '@/features/tables/views/views';
import type { ColumnMeta, RowData } from '@/types';

// The rows on the days of a date column, a month at a time; on a phone, the
// month's days that have something, as a list.
const props = defineProps<{
    columns: ColumnMeta[];
    rows: RowData[];
    options: ViewOptions;
}>();

const by = computed(() =>
    props.columns.find((column) => column.name === props.options.date),
);
const titleColumn = computed(
    () =>
        props.columns.find((column) => column.name === props.options.title) ??
        props.columns.find((column) => column !== by.value),
);
const narrow = useMediaQuery('(max-width: 640px)');

const days = computed(() => {
    const out = new Map<string, RowData[]>();

    if (by.value) {
        for (const row of props.rows) {
            const day = dayOf(row[by.value.name]);

            if (day) {
                out.set(day, [...(out.get(day) ?? []), row]);
            }
        }
    }

    return out;
});

// Opens on the month of the earliest row, else this month
const month = ref('');
watch(
    days,
    (now) => {
        if (!month.value) {
            month.value = (
                [...now.keys()].sort()[0] ?? new Date().toISOString()
            ).slice(0, 7);
        }
    },
    { immediate: true },
);

const step = (by: number) => {
    const [y, m] = month.value.split('-').map(Number);
    const next = new Date(Date.UTC(y, m - 1 + by, 1));
    month.value = next.toISOString().slice(0, 7);
};

const monthName = computed(() =>
    new Date(`${month.value}-01T00:00:00Z`).toLocaleDateString('en-GB', {
        month: 'long',
        year: 'numeric',
        timeZone: 'UTC',
    }),
);

// The month's weeks, Monday first, padded with the days around it
const cells = computed(() => {
    const [y, m] = month.value.split('-').map(Number);
    const first = new Date(Date.UTC(y, m - 1, 1));
    const start = new Date(first);
    start.setUTCDate(1 - ((first.getUTCDay() + 6) % 7));

    return Array.from({ length: 42 }, (_, i) => {
        const at = new Date(start);
        at.setUTCDate(start.getUTCDate() + i);
        const key = at.toISOString().slice(0, 10);

        return {
            key,
            day: at.getUTCDate(),
            inMonth: at.getUTCMonth() === m - 1,
            rows: days.value.get(key) ?? [],
        };
    }).filter((cell, i, all) => i < 35 || all.slice(35).some((c) => c.inMonth));
});

const listed = computed(() =>
    cells.value.filter((cell) => cell.inMonth && cell.rows.length),
);

const name = (row: RowData) =>
    titleColumn.value
        ? shown(row[titleColumn.value.name], titleColumn.value) || 'Untitled'
        : 'Untitled';

const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
</script>

<template>
    <p v-if="!by" class="text-muted-foreground p-6 text-center text-sm">
        Choose a date column for the calendar.
    </p>
    <div v-else class="flex flex-col gap-2 p-3" data-test="view-calendar">
        <div class="flex items-center gap-2">
            <Button
                variant="ghost"
                size="icon"
                aria-label="The month before"
                @click="step(-1)"
            >
                <ChevronLeft />
            </Button>
            <p class="min-w-36 text-center text-sm font-medium">
                {{ monthName }}
            </p>
            <Button
                variant="ghost"
                size="icon"
                aria-label="The month after"
                @click="step(1)"
            >
                <ChevronRight />
            </Button>
        </div>

        <div role="list" v-if="narrow" class="flex flex-col gap-2">
            <div
                role="listitem"
                v-if="!listed.length"
                class="text-muted-foreground py-4 text-center text-sm"
            >
                Nothing this month.
            </div>
            <div
                role="listitem"
                v-for="cell in listed"
                :key="cell.key"
                class="flex gap-3 text-sm"
            >
                <span
                    class="text-muted-foreground w-10 shrink-0 text-right tabular-nums"
                    >{{ cell.day }}</span
                >
                <span class="flex min-w-0 flex-col gap-0.5">
                    <span
                        v-for="row in cell.rows"
                        :key="row.id"
                        class="truncate"
                        >{{ name(row) }}</span
                    >
                </span>
            </div>
        </div>

        <div
            v-else
            class="grid grid-cols-7 overflow-hidden rounded-lg border text-xs"
        >
            <div
                v-for="weekday in WEEKDAYS"
                :key="weekday"
                class="bg-muted/50 text-muted-foreground border-b px-2 py-1 font-medium"
            >
                {{ weekday }}
            </div>
            <div
                v-for="cell in cells"
                :key="cell.key"
                class="flex min-h-20 min-w-0 flex-col gap-0.5 border-b border-l p-1 first:border-l-0 [&:nth-child(7n+8)]:border-l-0"
                :class="cell.inMonth ? '' : 'bg-muted/30 text-muted-foreground'"
            >
                <span class="tabular-nums">{{ cell.day }}</span>
                <span
                    v-for="row in cell.rows.slice(0, 3)"
                    :key="row.id"
                    class="bg-primary/10 text-foreground truncate rounded px-1"
                    :title="name(row)"
                    >{{ name(row) }}</span
                >
                <span v-if="cell.rows.length > 3" class="text-muted-foreground"
                    >+{{ cell.rows.length - 3 }} more</span
                >
            </div>
        </div>
    </div>
</template>
