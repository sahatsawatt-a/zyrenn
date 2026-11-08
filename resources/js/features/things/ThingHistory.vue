<script setup lang="ts">
import { Download } from '@lucide/vue';
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import SegmentTabs from '@/components/common/SegmentTabs.vue';
import type { Segment } from '@/components/common/SegmentTabs.vue';
import { Button } from '@/components/ui/button';
import { history as historyRoute } from '@/routes/things';
import { csv as historyCsv } from '@/routes/things/history';
import { thingCall } from './things';
import type { Thing } from './things';

// A thing's readings over days (#173), under its live graphs: the last
// hour, day or week of each reading, a point a step -- its average as a
// line, its low and high as a band -- as calibrated; and all of it as CSV.

type Point = { at: string; avg: number; low: number; high: number };
type History = {
    span: Span;
    from: string;
    to: string;
    step: number;
    days: number;
    kept: boolean;
    readings: { path: string; label: string; unit: string; points: Point[] }[];
};
type Span = 'hour' | 'day' | 'week';

const props = defineProps<{ thing: Thing }>();

const SPANS: Segment<Span>[] = [
    { value: 'hour', label: 'Hour', test: 'thing-history-hour' },
    { value: 'day', label: 'Day', test: 'thing-history-day' },
    { value: 'week', label: 'Week', test: 'thing-history-week' },
];

const span = ref<Span>('day');
const history = ref<History | null>(null);
const said = ref('');

async function load() {
    const got = await thingCall<History>(
        historyRoute(props.thing.ref_id, { query: { span: span.value } }),
    );

    if (typeof got === 'string') {
        said.value = got;
    } else {
        said.value = '';
        history.value = got;
    }
}

onMounted(load);
watch(span, load);
// Kept a minute at a time: asked again each minute while it is looked at
const fresh = setInterval(
    () => document.visibilityState === 'visible' && void load(),
    60_000,
);
onBeforeUnmount(() => clearInterval(fresh));

const csv = computed(() => historyCsv(props.thing.ref_id).url);

// ---- drawn: each reading's line and band across the span
const WIDTH = 300;
const HEIGHT = 56;

function drawn(points: Point[]) {
    if (!history.value || !points.length) {
        return { line: '', band: '', low: 0, high: 0 };
    }

    const from = Date.parse(history.value.from);
    const to = Date.parse(history.value.to);
    const low = Math.min(...points.map((point) => point.low));
    const high = Math.max(...points.map((point) => point.high));
    const room = high - low || 1;
    const x = (at: string) => ((Date.parse(at) - from) / (to - from)) * WIDTH;
    const y = (value: number) =>
        HEIGHT - 4 - ((value - low) / room) * (HEIGHT - 8);
    const line = points
        .map(
            (point, at) =>
                `${at ? 'L' : 'M'}${x(point.at).toFixed(1)},${y(point.avg).toFixed(1)}`,
        )
        .join(' ');
    const band =
        points
            .map(
                (point, at) =>
                    `${at ? 'L' : 'M'}${x(point.at).toFixed(1)},${y(point.high).toFixed(1)}`,
            )
            .join(' ') +
        ' ' +
        [...points]
            .reverse()
            .map(
                (point) =>
                    `L${x(point.at).toFixed(1)},${y(point.low).toFixed(1)}`,
            )
            .join(' ') +
        ' Z';

    return { line, band, low, high };
}

const amount = (value: number, unit: string) =>
    `${Number(value.toFixed(2))}${unit ? (['%', '°', '°C'].includes(unit) ? unit : ` ${unit}`) : ''}`;
</script>

<template>
    <section class="grid gap-3" data-test="thing-history">
        <div class="flex flex-wrap items-center gap-2">
            <h3 class="text-sm font-medium">Over days</h3>
            <SegmentTabs v-model="span" :options="SPANS" label="How far back" />
            <Button
                v-if="history?.kept && history.readings.length"
                as="a"
                :href="csv"
                variant="ghost"
                size="sm"
                class="ml-auto"
                data-test="thing-history-csv"
            >
                <Download /> CSV
            </Button>
        </div>

        <p v-if="said" class="text-destructive text-sm">{{ said }}</p>
        <p
            v-else-if="history && !history.kept"
            class="text-muted-foreground text-sm"
        >
            Readings aren’t kept on this machine yet.
        </p>
        <p
            v-else-if="history && !history.readings.length"
            class="text-muted-foreground text-sm"
            data-test="thing-history-none"
        >
            Nothing kept for this {{ span }} yet. Each reading is kept a minute
            at a time, for {{ history.days }} days.
        </p>

        <div v-if="history?.readings.length" class="grid gap-2 sm:grid-cols-2">
            <div
                v-for="reading in history.readings"
                :key="reading.path"
                class="bg-card rounded-lg border p-3"
                data-test="thing-history-reading"
                :data-path="reading.path"
                :data-points="reading.points.length"
            >
                <div class="flex items-baseline gap-2">
                    <span class="text-muted-foreground truncate text-xs">{{
                        reading.label
                    }}</span>
                    <span
                        v-if="reading.points.length"
                        class="ml-auto text-sm font-semibold tabular-nums"
                        >{{
                            amount(reading.points.at(-1)!.avg, reading.unit)
                        }}</span
                    >
                </div>
                <svg
                    :viewBox="`0 0 ${WIDTH} ${HEIGHT}`"
                    class="h-14 w-full"
                    preserveAspectRatio="none"
                    role="img"
                    :aria-label="`${reading.label} over the last ${span}`"
                >
                    <path
                        :d="drawn(reading.points).band"
                        class="fill-primary/15"
                    />
                    <path
                        :d="drawn(reading.points).line"
                        class="stroke-primary fill-none"
                        stroke-width="1.5"
                        vector-effect="non-scaling-stroke"
                    />
                </svg>
                <div
                    class="text-muted-foreground flex justify-between text-[11px] tabular-nums"
                >
                    <span>{{
                        span === 'hour'
                            ? 'an hour ago'
                            : span === 'day'
                              ? 'a day ago'
                              : 'a week ago'
                    }}</span>
                    <span
                        >{{ amount(drawn(reading.points).low, reading.unit) }}
                        to
                        {{
                            amount(drawn(reading.points).high, reading.unit)
                        }}</span
                    >
                    <span>now</span>
                </div>
            </div>
        </div>
    </section>
</template>
