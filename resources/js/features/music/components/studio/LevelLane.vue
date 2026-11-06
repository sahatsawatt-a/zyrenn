<script setup lang="ts">
import { X } from '@lucide/vue';
import { computed, ref } from 'vue';
import { Button } from '@/components/ui/button';
import type { AutoLane, LevelPoint, SongContent, Track } from '../../lib/song';

// A track's loudness drawn over the song. Press to put a point, drag it, and
// pick one to take it away. No dragging is needed to use it: a tap puts a point
// where it should be, so it works as well on a phone.

const props = withDefaults(
    defineProps<{
        track: Track;
        content: SongContent;
        editable: boolean;
        // What is drawn: its loudness unless told otherwise
        lane?: AutoLane | null;
        top?: number;
        bottom?: number;
        // Values to round to, and how one is said
        step?: number;
        say?: (value: number) => string;
    }>(),
    {
        lane: null,
        top: 6,
        bottom: -24,
        step: 1,
        say: (value: number) => `${value > 0 ? '+' : ''}${value} dB`,
    },
);

const LOUDEST = computed(() => props.top);
const QUIETEST = computed(() => props.bottom);

const drawn = (): LevelPoint[] =>
    (props.lane ? props.track.auto?.[props.lane] : props.track.levels) ?? [];

const setDrawn = (points: LevelPoint[]) => {
    if (props.lane) {
        props.track.auto = { ...props.track.auto, [props.lane]: points };
    } else {
        props.track.levels = points;
    }
};

const svg = ref<SVGSVGElement | null>(null);
const picked = ref<number | null>(null);
let dragging: { bar: number } | null = null;

const points = computed(() => [...drawn()].sort((a, b) => a.bar - b.bar));

const x = (bar: number) => ((bar - 1) / Math.max(1, props.content.bars)) * 100;
const y = (db: number) =>
    ((LOUDEST.value - Math.max(QUIETEST.value, Math.min(LOUDEST.value, db))) /
        (LOUDEST.value - QUIETEST.value)) *
    100;

const line = computed(() => {
    if (!points.value.length) {
        return `0,${y(0)} 100,${y(0)}`;
    }

    const first = points.value[0];
    const last = points.value[points.value.length - 1];

    return [
        `0,${y(first.db)}`,
        ...points.value.map((point) => `${x(point.bar)},${y(point.db)}`),
        `100,${y(last.db)}`,
    ].join(' ');
});

const where = (event: PointerEvent) => {
    const box = svg.value!.getBoundingClientRect();
    const across = Math.max(
        0,
        Math.min(1, (event.clientX - box.left) / box.width),
    );
    const down = Math.max(
        0,
        Math.min(1, (event.clientY - box.top) / box.height),
    );

    return {
        bar: Math.max(
            1,
            Math.min(
                props.content.bars + 1,
                Math.round(across * props.content.bars) + 1,
            ),
        ),
        db:
            Math.round(
                (LOUDEST.value - down * (LOUDEST.value - QUIETEST.value)) /
                    props.step,
            ) * props.step,
    };
};

/** One point a bar: the one there moved, or a new one. */
const put = (bar: number, db: number, from = bar) => {
    setDrawn(
        [
            ...drawn().filter(
                (point) => point.bar !== from && point.bar !== bar,
            ),
            { bar, db },
        ].sort((a, b) => a.bar - b.bar),
    );
    picked.value = bar;
};

/** How close a press must be to a point to take it, in pixels: a fingertip. */
const REACH = 16;

/** The point a press lands on, by what is seen rather than by bars. */
const pointAt = (event: PointerEvent) => {
    const box = svg.value!.getBoundingClientRect();
    let nearest: { bar: number; off: number } | null = null;

    for (const point of points.value) {
        const off = Math.hypot(
            (x(point.bar) / 100) * box.width - (event.clientX - box.left),
            (y(point.db) / 100) * box.height - (event.clientY - box.top),
        );

        if (off <= REACH && (!nearest || off < nearest.off)) {
            nearest = { bar: point.bar, off };
        }
    }

    return nearest?.bar ?? null;
};

const down = (event: PointerEvent) => {
    if (!props.editable) {
        return;
    }

    svg.value!.setPointerCapture(event.pointerId);
    const near = pointAt(event);

    if (near !== null) {
        dragging = { bar: near };
        picked.value = near;

        return;
    }

    const { bar, db } = where(event);
    put(bar, db);
    dragging = { bar };
};

const move = (event: PointerEvent) => {
    if (!dragging) {
        return;
    }

    const { bar, db } = where(event);
    const from = dragging.bar;
    // Stopped by the points either side, never going over one and losing it
    const others = points.value.filter((point) => point.bar !== from);
    const before = others.filter((point) => point.bar < from).at(-1);
    const after = others.find((point) => point.bar > from);
    const kept = Math.max(
        before ? before.bar + 1 : 1,
        Math.min(after ? after.bar - 1 : props.content.bars + 1, bar),
    );
    put(kept, db, from);
    dragging = { bar: kept };
};

const up = () => {
    dragging = null;
};

const remove = () => {
    setDrawn(drawn().filter((point) => point.bar !== picked.value));
    picked.value = null;
};

// Gone by undo, or a track changed: nothing is picked any more
const pickedPoint = computed(
    () => points.value.find((one) => one.bar === picked.value) ?? null,
);

const said = computed(() => {
    const point = pickedPoint.value;

    return point
        ? `Bar ${point.bar}: ${props.say(point.db)}`
        : points.value.length
          ? `${points.value.length} point${points.value.length > 1 ? 's' : ''}`
          : 'Tap to draw it louder or softer over the song';
});
</script>

<template>
    <div class="grid gap-1">
        <svg
            ref="svg"
            viewBox="0 0 100 100"
            preserveAspectRatio="none"
            class="bg-muted/50 h-20 w-full touch-none rounded border"
            data-test="music-level-lane"
            @pointerdown="down"
            @pointermove="move"
            @pointerup="up"
            @pointercancel="up"
        >
            <line
                v-for="section in content.sections"
                :key="section.bar"
                :x1="x(section.bar)"
                :x2="x(section.bar)"
                y1="0"
                y2="100"
                class="stroke-border"
                vector-effect="non-scaling-stroke"
            />
            <line
                x1="0"
                x2="100"
                :y1="y(0)"
                :y2="y(0)"
                class="stroke-border"
                stroke-dasharray="3 3"
                vector-effect="non-scaling-stroke"
            />
            <polyline
                :points="line"
                fill="none"
                class="stroke-primary"
                stroke-width="2"
                vector-effect="non-scaling-stroke"
            />
        </svg>
        <div class="pointer-events-none relative h-0" aria-hidden="true">
            <span
                v-for="point in points"
                :key="point.bar"
                class="border-primary absolute -top-[calc(5rem+0.25rem)] size-3 -translate-x-1/2 -translate-y-1/2 rounded-full border-2"
                :class="point.bar === picked ? 'bg-primary' : 'bg-background'"
                :style="{
                    left: `${x(point.bar)}%`,
                    marginTop: `${(y(point.db) / 100) * 5}rem`,
                }"
            />
        </div>
        <div class="flex min-h-7 items-center justify-between gap-2">
            <span
                class="text-muted-foreground text-xs"
                data-test="music-level-said"
            >
                {{ said }}
            </span>
            <Button
                v-if="editable && pickedPoint"
                variant="ghost"
                size="sm"
                data-test="music-level-remove"
                @click="remove"
            >
                <X />
                Remove
            </Button>
        </div>
    </div>
</template>
