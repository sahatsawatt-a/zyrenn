<script setup lang="ts">
import { useElementSize } from '@vueuse/core';
import { computed, ref } from 'vue';
import {
    buckets,
    compact,
    readable,
    ticks,
} from '@/features/tables/views/views';
import type { Bucket, ViewOptions } from '@/features/tables/views/views';
import type { ColumnMeta, RowData } from '@/types';

// A table as a chart: one column along the bottom, number columns up the
// side, rows that share a place on the bottom added up, averaged or counted.
// Bars lie on their side, so long names read; a line is for numbers or
// dates along the bottom; a pie only for parts of a whole, four at most --
// one colour each, never a colour twice.
// Marks wear the chart colours (--plot-1..4), in that order and no more;
// every word stays in the page's own ink.
const props = defineProps<{
    columns: ColumnMeta[];
    rows: RowData[];
    options: ViewOptions;
}>();

const MOST_SERIES = 4;
const COLOURS = [
    'var(--plot-1)',
    'var(--plot-2)',
    'var(--plot-3)',
    'var(--plot-4)',
];
const MOST_SLICES = COLOURS.length;

const x = computed(() =>
    props.columns.find((column) => column.name === props.options.x),
);
const ys = computed(() =>
    (props.options.y ?? [])
        .map((name) => props.columns.find((column) => column.name === name))
        .filter((column): column is ColumnMeta => !!column)
        .slice(0, MOST_SERIES),
);
const counting = computed(() => props.options.sum === 'count');
const names = computed(() =>
    counting.value ? ['Rows'] : ys.value.map((column) => column.label),
);
const points = computed<Bucket[]>(() =>
    x.value && (counting.value || ys.value.length)
        ? buckets(props.rows, x.value, ys.value, props.options.sum)
        : [],
);

// A pie of one series, a handful of slices, nothing below zero; else bars
const pieFits = computed(
    () =>
        names.value.length === 1 &&
        points.value.length > 1 &&
        points.value.length <= MOST_SLICES &&
        points.value.every((p) => p.values[0] >= 0),
);
const form = computed(() =>
    props.options.chart === 'pie' && !pieFits.value
        ? 'bar'
        : (props.options.chart ?? 'bar'),
);
const why = computed(() => {
    if (props.options.chart === 'pie' && !pieFits.value) {
        return names.value.length > 1
            ? 'A pie shows one column: drawn as bars.'
            : `A pie is for ${MOST_SLICES} parts or fewer: drawn as bars.`;
    }

    return (props.options.y?.length ?? 0) > MOST_SERIES
        ? `The first ${MOST_SERIES} columns are drawn.`
        : '';
});

const most = computed(() =>
    Math.max(0, ...points.value.flatMap((p) => p.values)),
);
const least = computed(() =>
    Math.min(0, ...points.value.flatMap((p) => p.values)),
);

// ---- Bars: a row for each place on the bottom, a bar for each column
const width = (value: number) =>
    `${most.value > 0 ? Math.max(0, (value / most.value) * 100) : 0}%`;

// ---- Line: drawn to the width it is given
const box = ref<HTMLElement | null>(null);
const { width: boxWidth } = useElementSize(box);
const W = computed(() => Math.max(280, boxWidth.value));
const H = 240;
const PAD = { top: 12, right: 16, bottom: 28, left: 44 };
const yTicks = computed(() => ticks(least.value, most.value));
const yTop = computed(() => yTicks.value[yTicks.value.length - 1] ?? 1);
const yBottom = computed(() => yTicks.value[0] ?? 0);
const px = (i: number) =>
    PAD.left +
    (points.value.length > 1
        ? (i / (points.value.length - 1)) * (W.value - PAD.left - PAD.right)
        : (W.value - PAD.left - PAD.right) / 2);
const py = (v: number) =>
    PAD.top +
    (1 - (v - yBottom.value) / (yTop.value - yBottom.value || 1)) *
        (H - PAD.top - PAD.bottom);
const paths = computed(() =>
    names.value.map((_, s) =>
        points.value
            .map(
                (p, i) =>
                    `${i ? 'L' : 'M'}${px(i).toFixed(1)},${py(p.values[s]).toFixed(1)}`,
            )
            .join(' '),
    ),
);
// The bottom's names: the first, the last, and a few between that fit
const xLabels = computed(() => {
    const n = points.value.length;
    const room = Math.max(2, Math.floor((W.value - PAD.left - PAD.right) / 90));
    const every = Math.max(1, Math.ceil(n / room));

    return points.value
        .map((p, i) => ({ i, label: p.label }))
        .filter(({ i }) => i % every === 0 || i === n - 1);
});

// ---- Pie: slices from the top, clockwise
const slices = computed(() => {
    const total = points.value.reduce((sum, p) => sum + p.values[0], 0) || 1;
    let at = -Math.PI / 2;

    return points.value.map((p, i) => {
        const turn = (p.values[0] / total) * Math.PI * 2;
        const [a, b] = [at, (at += turn)];
        const r = 90;
        const large = turn > Math.PI ? 1 : 0;
        const path =
            turn >= Math.PI * 2 - 1e-6
                ? `M0,${-r}A${r},${r} 0 1 1 0,${r}A${r},${r} 0 1 1 0,${-r}Z`
                : `M0,0L${(r * Math.cos(a)).toFixed(2)},${(r * Math.sin(a)).toFixed(2)}A${r},${r} 0 ${large} 1 ${(r * Math.cos(b)).toFixed(2)},${(r * Math.sin(b)).toFixed(2)}Z`;

        return {
            path,
            colour: COLOURS[i],
            label: p.label,
            value: p.values[0],
            share: p.values[0] / total,
        };
    });
});

// ---- The hover readout: what is under the pointer, every series at once
const hover = ref<{
    left: number;
    top: number;
    label: string;
    values: number[];
} | null>(null);
const showAt = (event: PointerEvent | FocusEvent, p: Bucket) => {
    const host = (event.currentTarget as HTMLElement | SVGElement)
        .closest('[data-chart]')
        ?.getBoundingClientRect();
    const mark = (event.currentTarget as Element).getBoundingClientRect();

    hover.value = host
        ? {
              left: mark.left - host.left + mark.width / 2,
              top: mark.top - host.top,
              label: p.label,
              values: p.values,
          }
        : null;
};
const onLine = (event: PointerEvent) => {
    const svg = event.currentTarget as SVGSVGElement;
    const rect = svg.getBoundingClientRect();
    const at = ((event.clientX - rect.left) / rect.width) * W.value;
    const n = points.value.length;
    const i = Math.max(
        0,
        Math.min(
            n - 1,
            Math.round(
                ((at - PAD.left) / (W.value - PAD.left - PAD.right || 1)) *
                    (n - 1),
            ),
        ),
    );
    const p = points.value[i];

    if (p) {
        hover.value = {
            left: (px(i) / W.value) * rect.width,
            top: 0,
            label: p.label,
            values: p.values,
        };
        lineAt.value = i;
    }
};
const lineAt = ref<number | null>(null);
const leave = () => {
    hover.value = null;
    lineAt.value = null;
};
</script>

<template>
    <div
        class="relative flex flex-col gap-2 p-3"
        data-chart
        data-test="view-chart"
    >
        <p v-if="!x" class="text-muted-foreground p-6 text-center text-sm">
            Choose a column to go along the bottom.
        </p>
        <p
            v-else-if="!points.length"
            class="text-muted-foreground p-6 text-center text-sm"
        >
            {{
                counting || ys.length
                    ? 'No rows have a value there to draw.'
                    : 'Choose a number column to draw.'
            }}
        </p>

        <template v-else>
            <!-- A legend for two or more; one names itself in the block's title.
                 Lists here are divs: in a note, its own list rules would
                 make them bullets -->
            <div
                role="list"
                v-if="names.length > 1 && form !== 'pie'"
                class="flex flex-wrap gap-x-4 gap-y-1 text-xs"
            >
                <div
                    role="listitem"
                    v-for="(name, s) in names"
                    :key="name"
                    class="flex items-center gap-1.5"
                >
                    <span
                        :class="
                            form === 'line'
                                ? 'h-0.5 w-3.5 rounded-full'
                                : 'size-2.5 rounded-sm'
                        "
                        :style="{ backgroundColor: COLOURS[s] }"
                    ></span>
                    {{ name }}
                </div>
            </div>

            <!-- Bars, on their side -->
            <div
                v-if="form === 'bar'"
                class="flex flex-col gap-2"
                @pointerleave="leave"
            >
                <div
                    v-for="p in points"
                    :key="p.key"
                    class="grid grid-cols-[minmax(5rem,11rem)_1fr] items-center gap-3"
                >
                    <span
                        class="truncate text-right text-xs"
                        :title="p.label"
                        >{{ p.label }}</span
                    >
                    <div
                        class="flex flex-col gap-0.5 outline-none"
                        tabindex="0"
                        :aria-label="`${p.label}: ${p.values.map((v, s) => `${names[s]} ${readable(v)}`).join(', ')}`"
                        @pointerenter="showAt($event, p)"
                        @focus="showAt($event, p)"
                        @blur="leave"
                    >
                        <div
                            v-for="(value, s) in p.values"
                            :key="s"
                            class="flex items-center gap-1.5"
                        >
                            <span
                                class="h-3 rounded-r-[4px] transition-opacity"
                                :style="{
                                    width: width(value),
                                    backgroundColor: COLOURS[s],
                                    minWidth: value > 0 ? '2px' : '0',
                                }"
                            ></span>
                            <span
                                class="text-muted-foreground shrink-0 text-xs tabular-nums"
                                >{{ readable(value) }}</span
                            >
                        </div>
                    </div>
                </div>
            </div>

            <!-- A line, for numbers or dates along the bottom -->
            <div v-else-if="form === 'line'" ref="box" class="w-full">
                <svg
                    :viewBox="`0 0 ${W} ${H}`"
                    class="block w-full"
                    role="img"
                    :aria-label="`${names.join(', ')} by ${x.label}`"
                    @pointermove="onLine"
                    @pointerleave="leave"
                >
                    <g
                        class="text-muted-foreground"
                        fill="currentColor"
                        font-size="11"
                    >
                        <g v-for="tick in yTicks" :key="tick">
                            <line
                                :x1="PAD.left"
                                :x2="W - PAD.right"
                                :y1="py(tick)"
                                :y2="py(tick)"
                                stroke="var(--border)"
                                stroke-width="1"
                            />
                            <text
                                :x="PAD.left - 6"
                                :y="py(tick) + 4"
                                text-anchor="end"
                            >
                                {{ compact(tick) }}
                            </text>
                        </g>
                        <text
                            v-for="label in xLabels"
                            :key="label.i"
                            :x="px(label.i)"
                            :y="H - 8"
                            :text-anchor="
                                label.i === 0
                                    ? 'start'
                                    : label.i === points.length - 1
                                      ? 'end'
                                      : 'middle'
                            "
                        >
                            {{ label.label }}
                        </text>
                    </g>
                    <line
                        v-if="lineAt !== null"
                        :x1="px(lineAt)"
                        :x2="px(lineAt)"
                        :y1="PAD.top"
                        :y2="H - PAD.bottom"
                        stroke="var(--muted-foreground)"
                        stroke-width="1"
                    />
                    <g v-for="(path, s) in paths" :key="s">
                        <path
                            :d="path"
                            fill="none"
                            :stroke="COLOURS[s]"
                            stroke-width="2"
                            stroke-linejoin="round"
                            stroke-linecap="round"
                        />
                        <circle
                            v-for="(p, i) in points"
                            v-show="points.length <= 40 || lineAt === i"
                            :key="i"
                            :cx="px(i)"
                            :cy="py(p.values[s])"
                            r="4"
                            :fill="COLOURS[s]"
                            stroke="var(--background)"
                            stroke-width="2"
                        />
                    </g>
                </svg>
            </div>

            <!-- A pie: parts of a whole, a handful at most -->
            <div v-else class="flex flex-wrap items-center gap-6">
                <svg
                    viewBox="-100 -100 200 200"
                    class="size-48 shrink-0"
                    role="img"
                    :aria-label="`${names[0]} by ${x.label}`"
                >
                    <path
                        v-for="(slice, i) in slices"
                        :key="i"
                        :d="slice.path"
                        :fill="slice.colour"
                        stroke="var(--background)"
                        stroke-width="2"
                        stroke-linejoin="round"
                    />
                </svg>
                <div role="list" class="flex flex-col gap-1.5 text-sm">
                    <div
                        role="listitem"
                        v-for="(slice, i) in slices"
                        :key="i"
                        class="flex items-center gap-2"
                    >
                        <span
                            class="size-2.5 shrink-0 rounded-sm"
                            :style="{ backgroundColor: slice.colour }"
                        ></span>
                        <span class="min-w-0 truncate">{{ slice.label }}</span>
                        <span class="text-muted-foreground tabular-nums"
                            >{{ readable(slice.value) }} ·
                            {{ Math.round(slice.share * 100) }}%</span
                        >
                    </div>
                </div>
            </div>

            <p v-if="why" class="text-muted-foreground text-xs">{{ why }}</p>

            <!-- The readout: the value leads, the name follows -->
            <div
                v-if="hover && form !== 'pie'"
                class="bg-popover text-popover-foreground pointer-events-none absolute z-10 -translate-x-1/2 -translate-y-full rounded-md border px-2.5 py-1.5 text-xs shadow-md"
                :style="{ left: `${hover.left}px`, top: `${hover.top + 8}px` }"
            >
                <p class="text-muted-foreground mb-0.5">{{ hover.label }}</p>
                <p
                    v-for="(value, s) in hover.values"
                    :key="s"
                    class="flex items-center gap-1.5"
                >
                    <span
                        class="h-0.5 w-3 rounded-full"
                        :style="{ backgroundColor: COLOURS[s] }"
                    ></span>
                    <strong class="tabular-nums">{{ readable(value) }}</strong>
                    <span class="text-muted-foreground">{{ names[s] }}</span>
                </p>
            </div>
        </template>
    </div>
</template>
