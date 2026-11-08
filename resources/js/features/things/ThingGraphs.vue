<script setup lang="ts">
import { Ellipsis, Eye, Pause, Play } from '@lucide/vue';
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { Button } from '@/components/ui/button';
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuLabel,
    DropdownMenuSeparator,
    DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import {
    choicesFor,
    graphsOf,
    keepChoices,
    lineOf,
    pinned,
    rangeOf,
    shown,
    spanOf,
    spanWords,
    stale,
    unpinned,
} from '@/features/things/readings';
import { inUnit } from '@/features/things/calibrate';
import type { Named } from '@/features/things/calibrate';
import type { Choices, Readings, Series } from '@/features/things/readings';

// A thing's readings as live graphs (#167): each number it says its own,
// its latest value large, the last two minutes scrolling by; one that is on
// or off a light. Hidden or pinned two to a graph, kept for each thing in
// this browser; paused to read; greyed when it stops coming.

const props = defineProps<{
    readings: Readings;
    // Bumped as each message is heard
    version: number;
    thingRef: string;
    // Each path as its parts name it: name, unit, decimals, calibration (#172)
    names?: Map<string, Named>;
}>();

const named = (path: string) => props.names?.get(path);
/** Calibrated, so its raw reading is worth showing beside it. */
const calibratedHere = (path: string) =>
    (named(path)?.calibration.length ?? 0) === 2;

const WIDTH = 300;
const HEIGHT = 56;
const COLOURS = ['#2563eb', '#f97316'];

const now = ref(Date.now());
const paused = ref(false);
let timer: ReturnType<typeof setInterval> | null = null;

onMounted(() => {
    timer = setInterval(() => {
        if (!paused.value) {
            now.value = Date.now();
            props.readings.trim(now.value);
        }
    }, 250);
});
onBeforeUnmount(() => timer !== null && clearInterval(timer));

const choices = ref<Choices>(choicesFor(props.thingRef));

watch(
    () => props.thingRef,
    (ref) => (choices.value = choicesFor(ref)),
);

const choose = (next: Choices) => {
    choices.value = next;
    keepChoices(props.thingRef, next);
};

// What is drawn: frozen while paused
const frozen = ref<{ at: number; series: Map<string, Series> } | null>(null);

watch(paused, (isPaused) => {
    frozen.value = isPaused
        ? {
              at: now.value,
              series: new Map(
                  [...props.readings.series].map(([path, series]) => [
                      path,
                      { ...series, points: [...series.points] },
                  ]),
              ),
          }
        : null;
    now.value = Date.now();
});

const series = computed(() => {
    void props.version;
    void now.value;

    return frozen.value?.series ?? new Map(props.readings.series);
});
const at = computed(() => frozen.value?.at ?? now.value);
const paths = computed(() => [...series.value.keys()]);
const span = computed(() => spanOf(series.value.values(), at.value));
const graphs = computed(() => graphsOf(paths.value, choices.value));
const hidden = computed(() =>
    choices.value.hidden.filter((path) => series.value.has(path)),
);

const isStale = (path: string) => {
    const one = series.value.get(path);

    return !one || stale(one, at.value);
};
const ago = (path: string) =>
    Math.round(
        (at.value - (series.value.get(path)?.last.at ?? at.value)) / 1000,
    );
const lineFor = (path: string) => {
    const one = series.value.get(path)!;

    return lineOf(
        one.points,
        at.value,
        WIDTH,
        HEIGHT,
        one.onOff ? [-0.15, 1.15] : rangeOf(one.points),
        one.onOff,
        span.value,
    );
};
const rangeWords = (path: string) => {
    const one = series.value.get(path)!;
    const values = one.points.map((point) => point.value);

    return values.length > 1
        ? `${shown(Math.min(...values))} to ${shown(Math.max(...values))}`
        : '';
};
const pinOf = (path: string) =>
    choices.value.pins.find((pin) => pin.includes(path));
</script>

<template>
    <section class="grid gap-2" data-test="thing-graphs">
        <div class="flex items-center gap-2">
            <h3 class="text-sm font-medium">Readings</h3>
            <span class="text-muted-foreground min-w-0 flex-1 truncate text-xs">
                {{
                    paths.length
                        ? paused
                            ? 'Paused'
                            : `The last ${spanWords(span)}`
                        : 'Each number it says shows here as a graph'
                }}
            </span>
            <Button
                v-if="paths.length"
                variant="outline"
                size="sm"
                :aria-pressed="paused"
                data-test="thing-graphs-pause"
                @click="paused = !paused"
            >
                <Play v-if="paused" />
                <Pause v-else />
                {{ paused ? 'Go on' : 'Pause' }}
            </Button>
        </div>

        <div
            v-for="graph in graphs"
            :key="graph.join('+')"
            class="bg-card rounded-lg border p-3"
            data-test="thing-graph"
            :data-paths="graph.join(' ')"
        >
            <div class="flex items-start gap-3">
                <div
                    v-for="(path, index) in graph"
                    :key="path"
                    class="min-w-0 flex-1 transition-opacity"
                    :class="{ 'opacity-40 grayscale': isStale(path) }"
                    data-test="thing-reading"
                    :data-path="path"
                    :data-stale="isStale(path)"
                >
                    <div
                        class="text-muted-foreground flex items-center gap-1.5 text-xs"
                    >
                        <span
                            v-if="graph.length > 1"
                            class="size-2 shrink-0 rounded-full"
                            :style="{ background: COLOURS[index] }"
                        />
                        <span class="truncate" data-test="thing-reading-name">{{
                            named(path)?.label ?? path
                        }}</span>
                    </div>
                    <div class="flex items-center gap-2">
                        <span
                            v-if="series.get(path)!.onOff"
                            class="size-4 shrink-0 rounded-full border"
                            :class="
                                series.get(path)!.last.value
                                    ? 'border-emerald-600 bg-emerald-500 shadow-[0_0_8px] shadow-emerald-500/70'
                                    : 'bg-muted'
                            "
                            data-test="thing-reading-light"
                            :data-on="!!series.get(path)!.last.value"
                        />
                        <span
                            class="text-2xl leading-tight font-semibold tabular-nums"
                            data-test="thing-reading-value"
                            >{{
                                series.get(path)!.onOff
                                    ? series.get(path)!.last.value
                                        ? 'On'
                                        : 'Off'
                                    : inUnit(
                                          series.get(path)!.last.value,
                                          named(path),
                                      )
                            }}</span
                        >
                    </div>
                    <div
                        v-if="calibratedHere(path) && !series.get(path)!.onOff"
                        class="text-muted-foreground text-[11px] tabular-nums"
                        data-test="thing-reading-raw"
                    >
                        raw {{ shown(series.get(path)!.raw) }}
                    </div>
                    <div
                        v-if="isStale(path)"
                        class="text-muted-foreground text-[11px]"
                    >
                        Not heard for {{ ago(path) }} s
                    </div>
                </div>

                <DropdownMenu>
                    <DropdownMenuTrigger as-child>
                        <Button
                            variant="ghost"
                            size="icon-sm"
                            :aria-label="`What to do with ${graph.join(' and ')}`"
                            data-test="thing-graph-menu"
                        >
                            <Ellipsis />
                        </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end" class="w-56">
                        <DropdownMenuItem
                            v-for="path in graph"
                            :key="`hide-${path}`"
                            :data-test="`thing-hide-${path}`"
                            @select="
                                choose({
                                    ...choices,
                                    hidden: [...choices.hidden, path],
                                })
                            "
                        >
                            Hide {{ path }}
                        </DropdownMenuItem>
                        <template v-if="graph.length > 1">
                            <DropdownMenuItem
                                data-test="thing-unpin"
                                @select="choose(unpinned(choices, graph[0]))"
                            >
                                Each on its own graph
                            </DropdownMenuItem>
                        </template>
                        <template
                            v-else-if="
                                paths.filter((other) => other !== graph[0])
                                    .length
                            "
                        >
                            <DropdownMenuSeparator />
                            <DropdownMenuLabel
                                >On one graph with</DropdownMenuLabel
                            >
                            <DropdownMenuItem
                                v-for="other in paths.filter(
                                    (each) =>
                                        each !== graph[0] &&
                                        !choices.hidden.includes(each),
                                )"
                                :key="`pin-${other}`"
                                :data-test="`thing-pin-${other}`"
                                @select="
                                    choose(pinned(choices, graph[0], other))
                                "
                            >
                                {{ other }}
                                <span
                                    v-if="pinOf(other)"
                                    class="text-muted-foreground ml-auto text-xs"
                                    >moves</span
                                >
                            </DropdownMenuItem>
                        </template>
                    </DropdownMenuContent>
                </DropdownMenu>
            </div>

            <svg
                :viewBox="`0 0 ${WIDTH} ${HEIGHT}`"
                preserveAspectRatio="none"
                class="mt-2 h-14 w-full overflow-visible"
                role="img"
                :aria-label="`${graph.join(' and ')} over the last ${spanWords(span)}`"
            >
                <line
                    x1="0"
                    :y1="HEIGHT"
                    :x2="WIDTH"
                    :y2="HEIGHT"
                    class="stroke-border"
                    vector-effect="non-scaling-stroke"
                />
                <path
                    v-for="(path, index) in graph"
                    :key="path"
                    :d="lineFor(path)"
                    fill="none"
                    :stroke="COLOURS[index]"
                    stroke-width="2"
                    stroke-linejoin="round"
                    vector-effect="non-scaling-stroke"
                    :opacity="isStale(path) ? 0.35 : 1"
                    data-test="thing-graph-line"
                />
            </svg>
            <div
                class="text-muted-foreground flex justify-between gap-2 text-[10px] tabular-nums"
            >
                <span>{{ spanWords(span) }} ago</span>
                <span v-if="graph.length === 1" class="truncate">{{
                    rangeWords(graph[0])
                }}</span>
                <span>now</span>
            </div>
        </div>

        <div
            v-if="hidden.length"
            class="flex flex-wrap items-center gap-1.5 text-xs"
            data-test="thing-hidden"
        >
            <span class="text-muted-foreground">Hidden:</span>
            <Button
                v-for="path in hidden"
                :key="path"
                variant="outline"
                size="sm"
                class="h-7 px-2 text-xs"
                :aria-label="`Show ${path}`"
                :data-test="`thing-show-${path}`"
                @click="
                    choose({
                        ...choices,
                        hidden: choices.hidden.filter((each) => each !== path),
                    })
                "
            >
                <Eye class="size-3.5" /> {{ path }}
            </Button>
        </div>
    </section>
</template>
