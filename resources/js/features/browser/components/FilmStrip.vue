<script setup lang="ts">
import { GalleryHorizontal } from '@lucide/vue';
import { ref } from 'vue';
import type { FilmFrames } from '../types';

// A film read at a glance, folded until opened: a picture every few seconds,
// each with its time and the caption that was up then, so whether the
// captions match the screen is seen without playing it through. A click
// plays the film from there. The pictures are one strip in the Drive
// (Support/Browser/FilmFrames), each shown by where it is in it.

const props = defineProps<{ frames: FilmFrames }>();
const emit = defineEmits<{ seek: [seconds: number] }>();

const open = ref(false);

// Shown a little smaller than they were taken
const WIDE = 160;
const high = () =>
    Math.round((props.frames.height * WIDE) / props.frames.width);

const clock = (seconds: number) =>
    `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, '0')}`;
</script>

<template>
    <div class="space-y-2">
        <button
            type="button"
            class="text-muted-foreground hover:text-foreground inline-flex items-center gap-1.5 text-xs"
            :aria-expanded="open"
            data-test="film-frames-open"
            @click="open = !open"
        >
            <GalleryHorizontal class="size-3.5" />
            {{ open ? 'Hide the frames' : 'The film at a glance' }}
            <span class="tabular-nums">· {{ frames.shots.length }}</span>
        </button>

        <ol
            v-if="open"
            class="flex snap-x gap-2 overflow-x-auto pb-2"
            data-test="film-frames"
        >
            <li
                v-for="(shot, at) in frames.shots"
                :key="shot.at"
                class="shrink-0 snap-start"
                :style="{ width: `${WIDE}px` }"
            >
                <button
                    type="button"
                    class="block w-full space-y-1 text-left"
                    :aria-label="`Play from ${clock(shot.at)}`"
                    :data-test="`film-frame-${at}`"
                    @click="emit('seek', shot.at)"
                >
                    <span
                        class="hover:ring-primary block rounded border bg-no-repeat hover:ring-2"
                        :style="{
                            width: `${WIDE}px`,
                            height: `${high()}px`,
                            backgroundImage: `url(${frames.url})`,
                            backgroundSize: `${WIDE * frames.shots.length}px ${high()}px`,
                            backgroundPosition: `-${WIDE * at}px 0`,
                        }"
                    />
                    <span
                        class="text-muted-foreground block text-xs tabular-nums"
                        >{{ clock(shot.at) }}</span
                    >
                    <span
                        class="line-clamp-3 block text-xs"
                        :class="
                            shot.caption ? '' : 'text-muted-foreground italic'
                        "
                        data-test="film-frame-caption"
                        >{{ shot.caption ?? 'No caption' }}</span
                    >
                </button>
            </li>
        </ol>
    </div>
</template>
