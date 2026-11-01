<script setup lang="ts">
import { computed } from 'vue';
import { writtenValue } from '@/features/boards/circuit/symbols';
import type { SymbolDef } from '@/features/boards/circuit/symbols';
import { markedOf } from '@/features/circuits/catalogue';
import type { PartRecord } from '@/features/circuits/catalogue';
import MarkingChip from '@/features/circuits/MarkingChip.vue';
import ValueReader from './ValueReader.vue';

// The values a part comes in, on its page: how many and between what, each
// as it is marked (one chosen is shown at the top), and what is seen on one
// read back as a value.

const props = defineProps<{
    partKey: string;
    record: PartRecord | null;
    symbol: SymbolDef;
    // The value it is drawn at now
    drawnAt: string;
}>();
const emit = defineEmits<{ show: [value: string] }>();

const written = (value: string) => writtenValue(props.symbol, value);

// How many it comes in and between what: "61 values, 10 Ω to 1 MΩ (E12)"
const valuesSummary = computed(() => {
    const choices = props.symbol.choices ?? [];

    if (choices.length < 2) {
        return choices.map(written).join('');
    }

    const series = props.record?.values?.series;

    return `${choices.length} ${props.record?.variants ? 'kinds' : 'values'}, ${written(choices[0])} to ${written(choices[choices.length - 1])}${series ? ` (the ${series} series)` : ''}`;
});
// Each of its values with how it is marked, for the chart
const valueChart = computed(() =>
    (props.symbol.choices ?? []).map((value) => ({
        value,
        written: written(value),
        marked: markedOf(props.partKey, value),
    })),
);
</script>

<template>
    <section id="values" class="space-y-5" data-test="part-values-tab">
        <!-- Every value, each as it is marked -->
        <section class="space-y-2">
            <h3 class="text-sm font-medium" data-test="part-values">
                {{ valuesSummary }}
            </h3>
            <ul
                class="grid grid-cols-2 gap-1.5 sm:grid-cols-3 lg:grid-cols-4"
                data-test="part-values-chart"
            >
                <li v-for="each in valueChart" :key="each.value">
                    <button
                        type="button"
                        class="hover:bg-muted flex w-full items-center justify-between gap-2 rounded-md border px-2 py-1.5 text-left text-xs"
                        :class="{
                            'bg-muted font-medium': each.value === drawnAt,
                        }"
                        :aria-pressed="each.value === drawnAt"
                        @click="emit('show', each.value)"
                    >
                        <!-- A colour named, as an LED's; a unit kept as written -->
                        <span
                            :class="{
                                capitalize: !!record?.variants,
                            }"
                            >{{ each.written }}</span
                        >
                        <MarkingChip :marked="each.marked" />
                    </button>
                </li>
            </ul>
        </section>

        <!-- And the other way: what is seen on one, as a value -->
        <ValueReader
            v-if="
                record?.marking &&
                ['bands', 'code'].includes(record.marking.kind)
            "
            :marking="record.marking"
            :unit="symbol.unit ?? ''"
            :value="drawnAt"
        />
    </section>
</template>
