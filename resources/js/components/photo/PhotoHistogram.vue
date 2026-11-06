<script setup lang="ts">
import { useElementSize } from '@vueuse/core';
import { computed, ref, watch } from 'vue';
import type { Histogram } from '@/lib/photo';

// How the edited picture's pixels are spread from black to white, red, green
// and blue over each other. Drawn on its own dark ground in light and dark
// modes alike, as the channels only add up to white on a dark one.

const props = defineProps<{ histogram: Histogram | null }>();

const HEIGHT = 72;
const CHANNELS = [
    { key: 'r', label: 'Red', colour: 'rgb(255 64 64)' },
    { key: 'g', label: 'Green', colour: 'rgb(64 220 64)' },
    { key: 'b', label: 'Blue', colour: 'rgb(80 110 255)' },
] as const;

const wrap = ref<HTMLElement>();
const canvas = ref<HTMLCanvasElement>();
const { width } = useElementSize(wrap);

const draw = () => {
    const { histogram } = props;

    if (!canvas.value || width.value < 2) {
        return;
    }

    const ratio = window.devicePixelRatio || 1;
    canvas.value.width = Math.round(width.value * ratio);
    canvas.value.height = Math.round(HEIGHT * ratio);
    const context = canvas.value.getContext('2d')!;
    const across = canvas.value.width;
    const high = canvas.value.height;
    context.fillStyle = '#18181b';
    context.fillRect(0, 0, across, high);

    if (!histogram?.total) {
        return;
    }

    // Scaled to what is between the ends: a picture with much pure black or
    // white would flatten the rest; those two run off the top instead
    const tallest = Math.max(
        1,
        ...CHANNELS.flatMap(({ key }) =>
            Array.from(histogram[key].subarray(1, 255)),
        ),
    );

    context.globalCompositeOperation = 'lighter';

    for (const { key, colour } of CHANNELS) {
        context.fillStyle = colour;
        context.beginPath();
        context.moveTo(0, high);

        histogram[key].forEach((count, level) => {
            context.lineTo(
                ((level + 0.5) / 256) * across,
                high - Math.min(1, count / tallest) * (high - 1),
            );
        });

        context.lineTo(across, high);
        context.closePath();
        context.fill();
    }

    context.globalCompositeOperation = 'source-over';
};

watch([() => props.histogram, width], draw, { flush: 'post' });

/** The same thing in words: how much is dark, middling and light. */
const inWords = computed(() => {
    const { histogram } = props;

    if (!histogram?.total) {
        return 'Histogram of the picture';
    }

    const share = (from: number, to: number) => {
        let sum = 0;

        for (let level = from; level < to; level++) {
            sum += histogram.r[level] + histogram.g[level] + histogram.b[level];
        }

        return Math.round((sum / (histogram.total * 3)) * 100);
    };

    return `Histogram of the picture: ${share(0, 85)}% dark, ${share(85, 170)}% middle, ${share(170, 256)}% light`;
});
</script>

<template>
    <div ref="wrap" data-test="photo-histogram">
        <canvas
            ref="canvas"
            class="block w-full rounded-md"
            :style="{ height: `${HEIGHT}px` }"
            role="img"
            :aria-label="inWords"
        />
        <div class="text-muted-foreground mt-1 flex gap-2.5 text-[11px]">
            <span
                v-for="channel in CHANNELS"
                :key="channel.key"
                class="flex items-center gap-1"
            >
                <span
                    class="size-2 rounded-full"
                    :style="{ background: channel.colour }"
                />
                {{ channel.label }}
            </span>
        </div>
    </div>
</template>
