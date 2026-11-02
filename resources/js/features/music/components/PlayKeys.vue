<script setup lang="ts">
import { ChevronLeft, ChevronRight } from '@lucide/vue';
import { useMediaQuery } from '@vueuse/core';
import { computed } from 'vue';
import { Button } from '@/components/ui/button';
import type { StudioPlan } from '../composables/useStudio';
import { DRUMS, isBlack, pitchName } from '../lib/song';

// What the chosen track is played on, on the screen: a piano of two octaves
// (one on a phone) that moves up and down, or a pad a drum. A key sounds the
// moment it is pressed -- several at once with several fingers -- and stops
// as it is let go. The computer's keys play the same: A to ; along the
// middle row, the black keys above, Z and X an octave down and up.
const props = defineProps<{ studio: StudioPlan }>();

const phone = useMediaQuery('(max-width: 639px)');
const drums = computed(() => props.studio.track.value?.kind === 'drums');

const keys = computed(() => {
    const first = (props.studio.octave.value + 1) * 12;
    const count = phone.value ? 13 : 25;

    return Array.from({ length: count }, (_, i) => first + i);
});
const whites = computed(() => keys.value.filter((p) => !isBlack(p)));

/** A black key's place, over the line between two white ones. */
const blackLeft = (p: number) => {
    const before = whites.value.filter((white) => white < p).length;

    return `calc(${(before / whites.value.length) * 100}% - ${100 / whites.value.length / 3}%)`;
};

const press = (event: PointerEvent, p: number) => {
    (event.currentTarget as HTMLElement).releasePointerCapture?.(
        event.pointerId,
    );
    void props.studio.down(p, 0.85);
};

const release = (p: number) => {
    if (props.studio.held.value.has(p)) {
        props.studio.up(p);
    }
};

const pads = [...DRUMS].reverse();
</script>

<template>
    <div class="select-none" data-test="music-keys">
        <!-- Drums: a pad each -->
        <div
            v-if="drums"
            class="grid grid-cols-5 gap-1.5 sm:grid-cols-10"
            data-test="music-pads"
        >
            <button
                v-for="pad in pads"
                :key="pad.p"
                type="button"
                class="flex h-14 touch-none flex-col items-center justify-center rounded-lg border bg-orange-500/10 text-xs font-medium transition-colors sm:h-16"
                :class="{
                    'bg-orange-500 text-white': studio.held.value.has(pad.p),
                }"
                :data-pitch="pad.p"
                data-test="music-pad"
                @pointerdown.prevent="press($event, pad.p)"
                @pointerup="release(pad.p)"
                @pointerleave="release(pad.p)"
                @pointercancel="release(pad.p)"
            >
                {{ pad.name }}
            </button>
        </div>

        <!-- Anything else: a piano -->
        <div v-else class="flex items-stretch gap-1.5">
            <Button
                variant="outline"
                size="icon"
                class="h-auto"
                aria-label="An octave down (Z)"
                :disabled="studio.octave.value <= 1"
                @click="studio.octave.value--"
            >
                <ChevronLeft />
            </Button>
            <div class="relative h-28 flex-1 sm:h-32" data-test="music-piano">
                <div class="flex h-full">
                    <button
                        v-for="p in whites"
                        :key="p"
                        type="button"
                        class="relative flex flex-1 touch-none items-end justify-center rounded-b-md border bg-white pb-1 text-[10px] text-neutral-500 dark:bg-neutral-100"
                        :class="{
                            'bg-primary/30! dark:bg-primary/60!':
                                studio.held.value.has(p),
                        }"
                        :aria-label="pitchName(p)"
                        :data-pitch="p"
                        data-test="music-key"
                        @pointerdown.prevent="press($event, p)"
                        @pointerup="release(p)"
                        @pointerleave="release(p)"
                        @pointercancel="release(p)"
                    >
                        {{ p % 12 === 0 ? pitchName(p) : '' }}
                    </button>
                </div>
                <button
                    v-for="p in keys.filter(isBlack)"
                    :key="p"
                    type="button"
                    class="absolute top-0 h-[60%] touch-none rounded-b-md bg-neutral-900"
                    :class="{ 'bg-primary!': studio.held.value.has(p) }"
                    :style="{
                        left: blackLeft(p),
                        width: `${(100 / whites.length) * 0.66}%`,
                    }"
                    :aria-label="pitchName(p)"
                    :data-pitch="p"
                    data-test="music-key"
                    @pointerdown.prevent="press($event, p)"
                    @pointerup="release(p)"
                    @pointerleave="release(p)"
                    @pointercancel="release(p)"
                />
            </div>
            <Button
                variant="outline"
                size="icon"
                class="h-auto"
                aria-label="An octave up (X)"
                :disabled="studio.octave.value >= 7"
                @click="studio.octave.value++"
            >
                <ChevronRight />
            </Button>
        </div>
    </div>
</template>
