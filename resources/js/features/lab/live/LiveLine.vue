<script setup lang="ts">
import { computed, ref } from 'vue';
import type { Colour, Point } from '@/features/lab/live/resistor';
import { SWATCH } from '@/features/lab/live/said';

// The line drawn on the Live tab's picture along a resistor, end to end: its
// ends dragged, or a new one drawn anywhere else; round it, the part of the
// picture it looks at, and on it each band found in the colour it was read.

export type Line = { a: Point; b: Point };

const props = defineProps<{
    /** The picture's own size, in pixels. */
    size: { width: number; height: number };
    /** Each band: how far along the line it is (0 to 1), and the colour it was read as. */
    marks: { along: number; colour: Colour | null }[];
}>();
// As fractions of the picture
const line = defineModel<Line>({ required: true });
const emit = defineEmits<{
    /** A new line was drawn, not just tapped. */
    drawn: [];
}>();

const overlay = ref<SVGSVGElement | null>(null);

const inPixels = (p: Point): Point => ({
    x: p.x * props.size.width,
    y: p.y * props.size.height,
});

// Where on the picture a finger or the mouse is, as a fraction of it
const at = (event: PointerEvent): Point => {
    const box = overlay.value!.getBoundingClientRect();

    return {
        x: Math.min(1, Math.max(0, (event.clientX - box.left) / box.width)),
        y: Math.min(1, Math.max(0, (event.clientY - box.top) / box.height)),
    };
};

const ENDS = ['a', 'b'] as const;
let dragging: 'a' | 'b' | null = null;
let before: Line | null = null;
// The line as last drawn: the model's own value only follows once the page
// has taken it
let drawn: Line | null = null;

const draw = (next: Line) => {
    drawn = next;
    line.value = next;
};

const down = (event: PointerEvent, end?: 'a' | 'b') => {
    overlay.value?.setPointerCapture(event.pointerId);
    before = line.value;
    drawn = line.value;

    if (end) {
        dragging = end;

        return;
    }

    // Anywhere else starts a new line there
    const here = at(event);

    draw({ a: here, b: here });
    dragging = 'b';
};

const move = (event: PointerEvent) => {
    if (dragging) {
        draw({ ...(drawn ?? line.value), [dragging]: at(event) });
    }
};

const up = () => {
    const { a, b } = drawn ?? line.value;

    // A tap is not a line: the one before stays
    if (before && Math.hypot(b.x - a.x, b.y - a.y) < 0.03) {
        line.value = before;
    } else {
        emit('drawn');
    }

    dragging = null;
    before = null;
    drawn = null;
};

// Drawn round the line: the part of the picture it looks at
const span = computed(() => {
    const [a, b] = [inPixels(line.value.a), inPixels(line.value.b)];
    const length = Math.hypot(b.x - a.x, b.y - a.y) || 1;
    const [px, py] = [
        (-(b.y - a.y) / length) * (length / 12),
        ((b.x - a.x) / length) * (length / 12),
    ];

    return {
        a,
        b,
        handle: Math.max(props.size.width, props.size.height) * 0.014,
        stroke: Math.max(props.size.width, props.size.height) * 0.003,
        area: [
            [a.x + px, a.y + py],
            [b.x + px, b.y + py],
            [b.x - px, b.y - py],
            [a.x - px, a.y - py],
        ]
            .map((p) => p.join(','))
            .join(' '),
    };
});

// Where along the line each band was found
const dots = computed(() => {
    const { a, b } = span.value;

    return props.marks.map(({ along, colour }) => ({
        x: a.x + (b.x - a.x) * along,
        y: a.y + (b.y - a.y) * along,
        colour,
    }));
});
</script>

<template>
    <svg
        ref="overlay"
        class="absolute inset-0 size-full cursor-crosshair touch-none"
        :viewBox="`0 0 ${size.width} ${size.height}`"
        data-test="live-line"
        @pointerdown="down($event)"
        @pointermove="move"
        @pointerup="up"
        @pointercancel="up"
    >
        <polygon
            :points="span.area"
            fill="white"
            fill-opacity="0.08"
            stroke="white"
            stroke-opacity="0.5"
            :stroke-width="span.stroke / 2"
            stroke-dasharray="6 6"
        />
        <line
            :x1="span.a.x"
            :y1="span.a.y"
            :x2="span.b.x"
            :y2="span.b.y"
            stroke="black"
            stroke-opacity="0.6"
            :stroke-width="span.stroke * 2"
        />
        <line
            :x1="span.a.x"
            :y1="span.a.y"
            :x2="span.b.x"
            :y2="span.b.y"
            stroke="white"
            :stroke-width="span.stroke"
        />
        <circle
            v-for="(mark, i) in dots"
            :key="i"
            :cx="mark.x"
            :cy="mark.y"
            :r="span.handle * 0.55"
            :fill="mark.colour ? SWATCH[mark.colour] : 'transparent'"
            stroke="white"
            :stroke-width="span.stroke"
        />
        <circle
            v-for="end in ENDS"
            :key="end"
            :cx="span[end].x"
            :cy="span[end].y"
            :r="span.handle"
            fill="white"
            fill-opacity="0.85"
            stroke="black"
            :stroke-width="span.stroke"
            class="cursor-grab"
            @pointerdown.stop="down($event, end)"
        />
    </svg>
</template>
