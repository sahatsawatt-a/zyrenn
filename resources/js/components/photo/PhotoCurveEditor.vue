<script setup lang="ts">
import { computed, ref } from 'vue';
import type { CurveChannel, CurvePoint } from '@/lib/photo';
import { CURVE_MOST_POINTS, curveThrough } from '@/lib/photo';

// One curve, drawn by the function that goes into the pixels. Clicking off a
// point adds one and can drag it at once; a point is taken away by dragging it
// out of the box or tapping it twice. Mouse and finger work alike, with a
// wider reach for a finger; the arrow keys move a focused point and Delete
// takes it away.

const props = defineProps<{ points: CurvePoint[]; channel: CurveChannel }>();
const emit = defineEmits<{ change: [points: CurvePoint[]]; settle: [] }>();

/** How close two points may come, across. */
const GAP = 0.01;
/** How far out of the box, as a share of it, a point is dragged to go. */
const OFF = 0.12;
/** Two taps this close, in milliseconds, are one double tap. */
const TWICE = 350;

const box = ref<SVGSVGElement>();
/** The points as they are in a drag, which the edit can't hold: a point dragged off comes back if brought back. */
const dragged = ref<{ list: CurvePoint[]; index: number; off: boolean } | null>(
    null,
);

const shown = computed(() => {
    const now = dragged.value;

    if (!now) {
        return props.points;
    }

    return now.off
        ? now.list.filter((_, index) => index !== now.index)
        : now.list;
});

const line = computed(() => {
    const through = curveThrough(shown.value);

    return Array.from({ length: 101 }, (_, x) => {
        const y = 100 - 100 * through(x / 100);

        return `${x ? 'L' : 'M'}${x} ${y.toFixed(2)}`;
    }).join(' ');
});

const stroke = computed(
    () =>
        ({
            rgb: 'currentColor',
            r: 'rgb(239 68 68)',
            g: 'rgb(34 197 94)',
            b: 'rgb(59 130 246)',
        })[props.channel],
);

const within = (value: number, least = 0, most = 1) =>
    Math.min(most, Math.max(least, value));

const tidy = (value: number) => Math.round(value * 10000) / 10000;

/** Where a point can go, between its neighbours. */
const placed = (list: CurvePoint[], index: number, x: number, y: number) => ({
    x: tidy(
        within(
            x,
            index > 0 ? list[index - 1].x + GAP : 0,
            index < list.length - 1 ? list[index + 1].x - GAP : 1,
        ),
    ),
    y: tidy(within(y)),
});

let lastTap = { index: -1, at: 0 };

const where = (event: PointerEvent) => {
    const rect = box.value!.getBoundingClientRect();

    return {
        x: (event.clientX - rect.left) / rect.width,
        y: 1 - (event.clientY - rect.top) / rect.height,
        size: rect.width,
    };
};

const take = (index: number) => {
    if (props.points.length > 2) {
        emit(
            'change',
            props.points.filter((_, each) => each !== index),
        );
        emit('settle');
    }
};

const down = (event: PointerEvent) => {
    const { x, y, size } = where(event);
    const reach = event.pointerType === 'touch' ? 24 : 12;
    let index = -1;
    let nearest = Infinity;

    props.points.forEach((point, each) => {
        const away = Math.hypot(point.x - x, point.y - y) * size;

        if (away < reach && away < nearest) {
            nearest = away;
            index = each;
        }
    });

    let list = props.points.map((point) => ({ ...point }));

    if (index >= 0) {
        const now = event.timeStamp;

        if (lastTap.index === index && now - lastTap.at < TWICE) {
            lastTap = { index: -1, at: 0 };
            take(index);

            return;
        }

        lastTap = { index, at: now };
    } else {
        if (list.length >= CURVE_MOST_POINTS) {
            return;
        }

        index = list.findIndex((point) => point.x > x);
        index = index < 0 ? list.length : index;

        // No room between two points this close
        if (
            (index > 0 && x - list[index - 1].x < GAP) ||
            (index < list.length && list[index].x - x < GAP)
        ) {
            return;
        }

        list = [
            ...list.slice(0, index),
            { x: tidy(within(x)), y: tidy(within(y)) },
            ...list.slice(index),
        ];
        lastTap = { index, at: event.timeStamp };
        emit('change', list);
    }

    box.value!.setPointerCapture(event.pointerId);
    dragged.value = { list, index, off: false };
};

const move = (event: PointerEvent) => {
    const now = dragged.value;

    if (!now) {
        return;
    }

    const { x, y } = where(event);
    const off =
        now.list.length > 2 &&
        (x < -OFF || x > 1 + OFF || y < -OFF || y > 1 + OFF);

    if (!off) {
        now.list = now.list.map((point, each) =>
            each === now.index ? placed(now.list, each, x, y) : point,
        );
    }

    now.off = off;
    // Copies: the edit keeps what it is given, and this list goes on changing
    emit(
        'change',
        shown.value.map((point) => ({ x: point.x, y: point.y })),
    );
};

const up = () => {
    if (dragged.value) {
        dragged.value = null;
        emit('settle');
    }
};

const nudge = (event: KeyboardEvent, index: number) => {
    const by = event.shiftKey ? 0.05 : 0.01;
    const step = {
        ArrowLeft: [-by, 0],
        ArrowRight: [by, 0],
        ArrowUp: [0, by],
        ArrowDown: [0, -by],
    }[event.key];

    if (step) {
        event.preventDefault();
        const point = props.points[index];
        emit(
            'change',
            props.points.map((each, at) =>
                at === index
                    ? placed(
                          props.points,
                          at,
                          point.x + step[0],
                          point.y + step[1],
                      )
                    : each,
            ),
        );
    } else if (event.key === 'Delete' || event.key === 'Backspace') {
        event.preventDefault();
        take(index);
    }
};
</script>

<template>
    <div class="mx-auto w-full max-w-60">
        <svg
            ref="box"
            viewBox="0 0 100 100"
            class="bg-muted text-foreground block aspect-square w-full cursor-crosshair touch-none overflow-visible rounded-md select-none"
            role="group"
            aria-label="Curve. Click to add a point and drag it. Drag a point out, or tap it twice, to take it away; arrow keys move a focused point."
            data-test="curve-box"
            @pointerdown="down"
            @pointermove="move"
            @pointerup="up"
            @pointercancel="up"
            @lostpointercapture="up"
        >
            <path
                d="M25 0V100M50 0V100M75 0V100M0 25H100M0 50H100M0 75H100"
                stroke="var(--border)"
                fill="none"
                vector-effect="non-scaling-stroke"
            />
            <path
                d="M0 100L100 0"
                stroke="var(--border)"
                stroke-dasharray="3 3"
                fill="none"
                vector-effect="non-scaling-stroke"
            />
            <path
                :d="line"
                :stroke="stroke"
                stroke-width="2"
                fill="none"
                vector-effect="non-scaling-stroke"
                data-test="curve-line"
            />
            <circle
                v-for="(point, index) in shown"
                :key="index"
                :cx="point.x * 100"
                :cy="100 - point.y * 100"
                r="3"
                class="curve-point"
                :stroke="stroke"
                tabindex="0"
                role="group"
                :aria-label="`Point ${index + 1}: ${Math.round(point.x * 255)} in, ${Math.round(point.y * 255)} out`"
                :data-test="`curve-point-${index}`"
                @keydown="nudge($event, index)"
                @keyup="emit('settle')"
            />
        </svg>
    </div>
</template>

<style scoped>
.curve-point {
    fill: var(--background);
    stroke-width: 1.5;
    outline: none;
}
.curve-point:focus-visible {
    fill: var(--primary);
}
</style>
