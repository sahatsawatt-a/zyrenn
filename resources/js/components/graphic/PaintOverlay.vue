<script setup lang="ts">
import { onBeforeUnmount, ref, watch } from 'vue';
import type { PaintKeys, PaintPoint, PaintTool } from '@/lib/graphic/paint';
import type { Point } from '@/lib/graphic/selection';

// The paint tools at work over the photo: the pen, the finger or the mouse
// said in the photo's working pixels (`work`), how hard a pen presses with
// it, and whether Alt or Shift is held -- for the editor to paint with. The
// brush's size is drawn round the pointer, a gradient's line while it is
// dragged, and where the clone stamp copies from.

const props = defineProps<{
    width: number;
    height: number;
    work: { width: number; height: number };
    tool: PaintTool;
    /** The brush's radius, in the working pixels. */
    radius: number;
    /** Where the clone stamp copies from, or none. */
    marker: Point | null;
}>();
const emit = defineEmits<{
    stroke: [
        phase: 'down' | 'move' | 'up',
        points: PaintPoint[],
        keys: PaintKeys,
    ];
}>();

const canvas = ref<HTMLCanvasElement>();
const pointer = ref<Point | null>(null);
const pressing = ref<{ id: number; from: Point } | null>(null);

const workPoint = (event: PointerEvent): PaintPoint => {
    const box = canvas.value!.getBoundingClientRect();

    return {
        x: ((event.clientX - box.left) / box.width) * props.work.width,
        y: ((event.clientY - box.top) / box.height) * props.work.height,
        pressure:
            event.pointerType === 'pen' ? Math.max(0.05, event.pressure) : 1,
    };
};
const keysOf = (event: PointerEvent): PaintKeys => ({
    alt: event.altKey,
    shift: event.shiftKey,
});

const down = (event: PointerEvent) => {
    if (event.button !== 0 && event.pointerType === 'mouse') {
        return;
    }

    event.preventDefault();
    (event.currentTarget as Element).setPointerCapture(event.pointerId);
    const at = workPoint(event);
    pressing.value = { id: event.pointerId, from: at };
    pointer.value = at;
    emit('stroke', 'down', [at], keysOf(event));
    paint();
};

const move = (event: PointerEvent) => {
    pointer.value = workPoint(event);

    if (pressing.value?.id === event.pointerId) {
        // Every point the pen passed through, not only the last of a frame
        const passed = event.getCoalescedEvents?.() ?? [];
        emit(
            'stroke',
            'move',
            (passed.length ? passed : [event]).map(workPoint),
            keysOf(event),
        );
    }

    paint();
};

const up = (event: PointerEvent) => {
    if (pressing.value?.id !== event.pointerId) {
        return;
    }

    pressing.value = null;
    emit('stroke', 'up', [workPoint(event)], keysOf(event));
    paint();
};

const leave = () => {
    if (!pressing.value) {
        pointer.value = null;
        paint();
    }
};

const toScreen = (point: Point) => ({
    x: (point.x / props.work.width) * props.width,
    y: (point.y / props.work.height) * props.height,
});

/** Tools used by a click, shown by a cross rather than the brush's size. */
const pointed = () =>
    props.tool === 'eyedropper' ||
    props.tool === 'bucket' ||
    props.tool === 'gradient';

const cross = (context: CanvasRenderingContext2D, at: Point, size: number) => {
    context.beginPath();
    context.moveTo(at.x - size, at.y);
    context.lineTo(at.x + size, at.y);
    context.moveTo(at.x, at.y - size);
    context.lineTo(at.x, at.y + size);
    context.stroke();
};

/** A line drawn twice, dark under light, to be seen on any photo. */
const twice = (context: CanvasRenderingContext2D, draw: () => void) => {
    context.lineWidth = 3;
    context.strokeStyle = 'rgba(0,0,0,0.55)';
    draw();
    context.lineWidth = 1;
    context.strokeStyle = '#ffffff';
    draw();
};

function paint() {
    const element = canvas.value;

    if (!element) {
        return;
    }

    const context = element.getContext('2d')!;
    context.clearRect(0, 0, element.width, element.height);

    if (props.marker) {
        const at = toScreen(props.marker);
        twice(context, () => {
            context.beginPath();
            context.arc(at.x, at.y, 5, 0, Math.PI * 2);
            context.stroke();
            cross(context, at, 9);
        });
    }

    if (props.tool === 'gradient' && pressing.value && pointer.value) {
        const a = toScreen(pressing.value.from);
        const b = toScreen(pointer.value);
        twice(context, () => {
            context.beginPath();
            context.moveTo(a.x, a.y);
            context.lineTo(b.x, b.y);
            context.stroke();
        });
    }

    if (!pointer.value) {
        return;
    }

    const at = toScreen(pointer.value);

    if (pointed()) {
        twice(context, () => cross(context, at, 8));

        return;
    }

    const radius = Math.max(
        1.5,
        (props.radius / props.work.width) * props.width,
    );
    twice(context, () => {
        context.beginPath();
        context.arc(at.x, at.y, radius, 0, Math.PI * 2);
        context.stroke();
    });
}

watch(
    () => [props.marker, props.radius, props.tool, props.width, props.height],
    () => requestAnimationFrame(paint),
);

onBeforeUnmount(() => {
    pointer.value = null;
});
</script>

<template>
    <canvas
        ref="canvas"
        :width="Math.max(1, Math.round(width))"
        :height="Math.max(1, Math.round(height))"
        class="absolute inset-0 cursor-none touch-none"
        :style="{ width: `${width}px`, height: `${height}px` }"
        data-test="paint-overlay"
        :data-tool="tool"
        @pointerdown="down"
        @pointermove="move"
        @pointerup="up"
        @pointercancel="up"
        @pointerleave="leave"
        @contextmenu.prevent
    />
</template>
