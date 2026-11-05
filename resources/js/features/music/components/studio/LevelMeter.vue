<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, watch } from 'vue';

// How loud something is right now, as a bar. Moves itself, outside Vue, so a
// console of them costs a page nothing while the song plays; still when it isn't.

const props = defineProps<{
    read: () => number;
    playing: boolean;
    vertical?: boolean;
}>();

const bar = ref<HTMLElement | null>(null);
let frame = 0;
let shown = 0;

const draw = () => {
    const loudness = props.playing ? props.read() : 0;
    // Up at once, down gently, as a meter falls
    shown = Math.max(loudness, shown * 0.9);
    const reach = Math.min(
        1,
        Math.max(0, (20 * Math.log10(shown + 1e-5) + 48) / 54),
    );

    if (bar.value) {
        bar.value.style.transform = props.vertical
            ? `scaleY(${reach})`
            : `scaleX(${reach})`;
        bar.value.dataset.hot = shown >= 0.9 ? 'true' : 'false';
    }

    frame = props.playing || shown > 0.001 ? requestAnimationFrame(draw) : 0;
};

const start = () => {
    frame ||= requestAnimationFrame(draw);
};

onMounted(start);
watch(() => props.playing, start);
onBeforeUnmount(() => cancelAnimationFrame(frame));
</script>

<template>
    <div
        class="bg-muted relative overflow-hidden rounded-sm"
        :class="vertical ? 'h-full w-2' : 'h-1.5 w-full'"
        aria-hidden="true"
    >
        <div
            ref="bar"
            data-test="music-meter"
            class="bg-primary data-[hot=true]:bg-destructive absolute inset-0"
            :class="vertical ? 'origin-bottom' : 'origin-left'"
            style="transform: scale(0)"
        />
    </div>
</template>
