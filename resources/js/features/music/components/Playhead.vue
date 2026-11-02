<script setup lang="ts">
import { useRafFn } from '@vueuse/core';
import { useTemplateRef } from 'vue';
import type { StudioPlan } from '../composables/useStudio';

// Where the song is, drawn over what shows it: a line, or with `step` a
// column as wide as a step that jumps from one to the next. It moves itself
// each frame -- one element's transform -- so the notes and steps under it
// are never drawn again as the song plays.
const props = withDefaults(
    defineProps<{
        studio: StudioPlan;
        /** A beat's width. */
        px: number;
        /** Where beat 0 is, from the left (CSS). */
        from?: string;
        /** A column a step wide, in beats, in place of a line. */
        step?: number;
    }>(),
    { from: '0px', step: 0 },
);

const mark = useTemplateRef<HTMLElement>('mark');

useRafFn(() => {
    if (
        !mark.value ||
        (!props.studio.playing.value && props.studio.paused.value === null)
    ) {
        return;
    }

    const beat = props.studio.now();
    const at = props.step ? Math.floor(beat / props.step) * props.step : beat;
    mark.value.style.transform = `translateX(${at * props.px}px)`;
});
</script>

<template>
    <div
        v-show="studio.playing.value || studio.paused.value !== null"
        ref="mark"
        class="pointer-events-none absolute inset-y-0 z-[5]"
        :class="step ? 'bg-primary/15' : 'bg-primary w-px'"
        :style="{ left: from, width: step ? `${step * px}px` : undefined }"
        data-test="music-playhead"
    />
</template>
