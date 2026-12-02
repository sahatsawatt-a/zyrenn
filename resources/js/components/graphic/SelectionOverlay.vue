<script setup lang="ts">
import { onBeforeUnmount, ref, watch } from 'vue';
import { edgesOf } from '@/lib/graphic/selection';
import type {
    Combine,
    Drawn,
    Mask,
    Point,
    SelectTool,
} from '@/lib/graphic/selection';

// What is chosen of the photo, shown over it by marching ants, and the
// selection tools at work on it: a box or an ellipse dragged, a lasso drawn,
// a polygon clicked point by point (closed by clicking its first point, or
// by a double-click), a click for the magic wand or a colour. What was made
// is said in the selection's own pixels (`work`), for the editor to put
// with what was chosen: Shift adds to it, Alt takes from it, both keep
// only where they meet.

const props = defineProps<{
    /** Its size on screen. */
    width: number;
    height: number;
    /** The selection's own size. */
    work: { width: number; height: number };
    /** The tool in hand; none lets the layers be chosen and moved. */
    tool: SelectTool | null;
    selection: Mask | null;
}>();
const emit = defineEmits<{
    drawn: [drawn: Drawn, how: Combine | null];
}>();

const canvas = ref<HTMLCanvasElement>();

/** A point under the pointer, in the selection's pixels. */
const workPoint = (event: PointerEvent | MouseEvent): Point => {
    const box = canvas.value!.getBoundingClientRect();

    return {
        x: ((event.clientX - box.left) / box.width) * props.work.width,
        y: ((event.clientY - box.top) / box.height) * props.work.height,
    };
};

const howOf = (event: PointerEvent | MouseEvent): Combine | null =>
    event.shiftKey && event.altKey
        ? 'intersect'
        : event.shiftKey
          ? 'add'
          : event.altKey
            ? 'subtract'
            : null;

// ---- making a shape

const drawing = ref<{
    from: Point;
    points: Point[];
    how: Combine | null;
} | null>(null);
/** A polygon's points so far, and where the pointer is now. */
const polygon = ref<Point[]>([]);
const pointer = ref<Point | null>(null);

const down = (event: PointerEvent) => {
    if (!props.tool) {
        return;
    }

    event.preventDefault();
    const at = workPoint(event);

    if (props.tool === 'wand' || props.tool === 'colour') {
        emit('drawn', { kind: props.tool, at }, howOf(event));

        return;
    }

    if (props.tool === 'polygon') {
        const first = polygon.value[0];
        const near =
            first &&
            Math.hypot(first.x - at.x, first.y - at.y) <
                (10 * props.work.width) / props.width;

        if (near && polygon.value.length >= 3) {
            closePolygon(howOf(event));
        } else {
            polygon.value = [...polygon.value, at];
        }

        return;
    }

    (event.currentTarget as Element).setPointerCapture(event.pointerId);
    drawing.value = { from: at, points: [at], how: howOf(event) };
};

const move = (event: PointerEvent) => {
    pointer.value = workPoint(event);

    if (drawing.value && props.tool === 'lasso') {
        drawing.value.points.push(pointer.value);
    }

    paint();
};

const up = (event: PointerEvent) => {
    const was = drawing.value;
    drawing.value = null;

    if (!was || !props.tool) {
        return;
    }

    const to = workPoint(event);

    if (props.tool === 'box' || props.tool === 'ellipse') {
        // A click with no drag chooses nothing new: it lets go of what was chosen
        emit(
            'drawn',
            { kind: props.tool, from: was.from, to },
            was.how ?? howOf(event),
        );
    } else if (props.tool === 'lasso' && was.points.length > 2) {
        emit(
            'drawn',
            { kind: 'lasso', points: was.points },
            was.how ?? howOf(event),
        );
    }

    paint();
};

const closePolygon = (how: Combine | null) => {
    if (polygon.value.length >= 3) {
        emit('drawn', { kind: 'polygon', points: polygon.value }, how);
    }

    polygon.value = [];
    paint();
};

watch(
    () => props.tool,
    () => {
        polygon.value = [];
        drawing.value = null;
        paint();
    },
);

// ---- drawing it: the shape being made, and the ants round what is chosen

/** The ants' places on screen, worked out once a selection changes. */
let ants: Float32Array = new Float32Array(0);
let phase = 0;

watch(
    () => [props.selection, props.width, props.height] as const,
    () => {
        const mask = props.selection;

        if (!mask) {
            ants = new Float32Array(0);
            paint();

            return;
        }

        const edges = edgesOf(mask);
        const sx = props.width / mask.width;
        const sy = props.height / mask.height;
        const seen = new Set<number>();
        const places: number[] = [];

        // One dot a screen pixel, however many of the mask's fall in it
        for (const at of edges) {
            const x = Math.floor(((at % mask.width) + 0.5) * sx);
            const y = Math.floor((Math.floor(at / mask.width) + 0.5) * sy);
            const key = y * 100000 + x;

            if (!seen.has(key)) {
                seen.add(key);
                places.push(x, y);
            }
        }

        ants = Float32Array.from(places);
        paint();
    },
    { immediate: true },
);

const toScreen = (point: Point) => ({
    x: (point.x / props.work.width) * props.width,
    y: (point.y / props.work.height) * props.height,
});

function paint() {
    const element = canvas.value;

    if (!element) {
        return;
    }

    const context = element.getContext('2d')!;
    context.clearRect(0, 0, element.width, element.height);

    // The marching ants: black and white by turns, moving along
    for (const [colour, odd] of [
        ['#000000', 0],
        ['#ffffff', 1],
    ] as const) {
        context.fillStyle = colour;

        for (let n = 0; n < ants.length; n += 2) {
            if ((Math.floor((ants[n] + ants[n + 1]) / 4) + phase) % 2 === odd) {
                context.fillRect(ants[n], ants[n + 1], 1, 1);
            }
        }
    }

    // What is being drawn
    context.setLineDash([5, 4]);
    context.lineWidth = 1;
    context.strokeStyle = '#7c3aed';
    const made = drawing.value;

    if (
        made &&
        pointer.value &&
        (props.tool === 'box' || props.tool === 'ellipse')
    ) {
        const a = toScreen(made.from);
        const b = toScreen(pointer.value);
        context.beginPath();

        if (props.tool === 'box') {
            context.rect(a.x, a.y, b.x - a.x, b.y - a.y);
        } else {
            context.ellipse(
                (a.x + b.x) / 2,
                (a.y + b.y) / 2,
                Math.abs(b.x - a.x) / 2,
                Math.abs(b.y - a.y) / 2,
                0,
                0,
                Math.PI * 2,
            );
        }

        context.stroke();
    }

    const line = made && props.tool === 'lasso' ? made.points : polygon.value;

    if (line.length) {
        context.beginPath();
        line.map(toScreen).forEach((point, n) =>
            n
                ? context.lineTo(point.x, point.y)
                : context.moveTo(point.x, point.y),
        );

        if (props.tool === 'polygon' && pointer.value) {
            const now = toScreen(pointer.value);
            context.lineTo(now.x, now.y);
        }

        context.stroke();
    }
}

// The ants march a step about ten times a second while there is a selection
const timer = window.setInterval(() => {
    if (ants.length) {
        phase = (phase + 1) % 2;
        paint();
    }
}, 120);
onBeforeUnmount(() => window.clearInterval(timer));

watch(
    () => [props.width, props.height],
    () => requestAnimationFrame(paint),
);

defineExpose({ closePolygon });
</script>

<template>
    <canvas
        ref="canvas"
        :width="Math.max(1, Math.round(width))"
        :height="Math.max(1, Math.round(height))"
        class="absolute inset-0 touch-none"
        :class="tool ? 'cursor-crosshair' : 'pointer-events-none'"
        :style="{ width: `${width}px`, height: `${height}px` }"
        data-test="selection-overlay"
        @pointerdown="down"
        @pointermove="move"
        @pointerup="up"
        @dblclick="tool === 'polygon' && closePolygon(null)"
        @contextmenu.prevent
    />
</template>
