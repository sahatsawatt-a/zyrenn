<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import {
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
    SelectValue,
} from '@/components/ui/select';
import { written } from '@/features/boards/circuit/solve';
import { symbolOf, wordsOf } from '@/features/boards/circuit/symbols';
import type { Item } from '@/features/boards/model/items';
import type { Bench } from './simulate';

// A circuit on AC, as a scope shows it: one part's volts through two
// cycles, and what a meter would read of them -- rms and peak, and for a
// smoothed supply its mean and how far it swings (its ripple).
const props = defineProps<{ items: Item[]; bench: Bench }>();

const parts = computed(() =>
    props.items
        .filter(
            (item) =>
                item.kind === 'symbol' &&
                !!props.bench.waves?.get(item.id) &&
                symbolOf(item.symbol)?.sim !== 'arduino',
        )
        .map((item) => ({
            id: item.id,
            name: wordsOf(item).name,
            sim: symbolOf(item.symbol)?.sim,
        })),
);

// What is worth watching first: a smoothing capacitor, else the supply
const picked = ref<string | null>(null);
watch(
    parts,
    (now) => {
        if (!now.some((each) => each.id === picked.value)) {
            picked.value =
                (
                    now.find((each) => each.sim === 'capacitor') ??
                    now.find((each) => each.sim === 'ac') ??
                    now[0]
                )?.id ?? null;
        }
    },
    { immediate: true },
);

const WIDTH = 300;
const HEIGHT = 110;

const shown = computed(() => {
    const id = picked.value;
    const wave = id ? props.bench.waves?.get(id) : undefined;
    const reading = id ? props.bench.parts.get(id) : undefined;

    if (!wave?.length || !reading?.ac) {
        return null;
    }

    const { rms, peak, mean, ripple } = reading.ac;
    // A smoothed supply: mostly one way, a little swing on it -- shown as a
    // scope set to AC shows it, round its mean, so the ripple can be seen
    const smoothed = Math.abs(mean) > 0.5 && ripple < Math.abs(mean);
    // Two cycles, scaled to the larger of its swing either way
    const samples = [...wave, ...wave];
    const middle = smoothed ? mean : 0;
    const most =
        (smoothed
            ? Math.max(0.01, ripple / 2)
            : Math.max(0.5, ...samples.map(Math.abs))) * 1.25;
    const y = (volts: number) =>
        HEIGHT / 2 - ((volts - middle) / most) * (HEIGHT / 2);
    const points = samples
        .map(
            (volts, at) =>
                `${((at / (samples.length - 1)) * WIDTH).toFixed(1)},${y(volts).toFixed(1)}`,
        )
        .join(' ');

    return {
        points,
        zero: y(middle),
        scale: smoothed
            ? `${written(mean, 'V')} ± ${written(most, 'V')}`
            : `±${written(most, 'V')}`,
        said: smoothed
            ? `${written(mean, 'V')} · ripple ${written(ripple, 'V')}`
            : `${written(rms, 'V')} rms · ${written(peak, 'V')} peak`,
        hertz: props.bench.period ? Math.round(1 / props.bench.period) : null,
    };
});
</script>

<template>
    <section
        v-if="parts.length"
        class="space-y-1.5"
        data-test="breadboard-scope"
    >
        <div class="flex items-center gap-2">
            <span class="flex-1 text-xs font-medium">Scope</span>
            <Select v-model="picked">
                <SelectTrigger
                    class="h-7 w-28 text-xs"
                    aria-label="Part shown"
                    data-test="breadboard-scope-part"
                >
                    <SelectValue />
                </SelectTrigger>
                <SelectContent>
                    <SelectItem
                        v-for="part in parts"
                        :key="part.id"
                        :value="part.id"
                        >{{ part.name }}</SelectItem
                    >
                </SelectContent>
            </Select>
        </div>
        <svg
            v-if="shown"
            :viewBox="`0 0 ${WIDTH} ${HEIGHT}`"
            class="bg-muted/60 w-full rounded-md"
            role="img"
            :aria-label="`Volts through two cycles: ${shown.said}`"
            data-test="breadboard-scope-wave"
        >
            <line
                v-for="at in [1, 2, 3]"
                :key="`v${at}`"
                :x1="(WIDTH / 4) * at"
                :x2="(WIDTH / 4) * at"
                y1="0"
                :y2="HEIGHT"
                class="stroke-border"
                stroke-dasharray="2 3"
            />
            <line
                x1="0"
                :x2="WIDTH"
                :y1="shown.zero"
                :y2="shown.zero"
                class="stroke-muted-foreground/50"
            />
            <polyline
                :points="shown.points"
                fill="none"
                class="stroke-emerald-600 dark:stroke-emerald-400"
                stroke-width="2"
                stroke-linejoin="round"
            />
            <text x="4" y="11" class="fill-muted-foreground" font-size="9">
                {{ shown.scale }}
            </text>
        </svg>
        <p
            v-if="shown"
            class="text-muted-foreground text-xs tabular-nums"
            data-test="breadboard-scope-said"
        >
            {{ shown.said
            }}<span v-if="shown.hertz"> · {{ shown.hertz }} Hz</span>
        </p>
    </section>
</template>
