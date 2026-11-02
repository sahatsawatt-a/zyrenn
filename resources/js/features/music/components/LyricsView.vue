<script setup lang="ts">
import { useRafFn } from '@vueuse/core';
import { computed, ref } from 'vue';
import type { StudioPlan } from '../composables/useStudio';
import type { Lyric } from '../lib/song';

// The words being sung, karaoke-style: the line now, large, and the one
// after it under it -- following what is heard, from wherever Play starts,
// while playing and recording alike. Only the line's number changes as the
// song plays, not each frame.
const props = defineProps<{ lyrics: Lyric[]; studio: StudioPlan }>();

const placed = computed(() =>
    props.lyrics.filter(
        (line): line is Lyric & { t: number } => line.t !== null,
    ),
);
const at = ref(-1);

useRafFn(() => {
    const beat = props.studio.now();
    let now = -1;

    for (
        let i = 0;
        i < placed.value.length && placed.value[i].t <= beat + 0.05;
        i++
    ) {
        now = i;
    }

    if (now !== at.value) {
        at.value = now;
    }
});

const line = computed(() => placed.value[at.value]?.text ?? '');
const part = computed(() => placed.value[at.value]?.part ?? '');
const next = computed(() => placed.value[at.value + 1]?.text ?? '');
</script>

<template>
    <div
        v-if="placed.length"
        class="bg-muted/40 rounded-xl px-4 py-3 text-center"
        aria-live="polite"
        data-test="music-lyrics"
    >
        <p
            v-if="part"
            class="text-muted-foreground text-xs font-semibold"
            data-test="music-lyrics-part"
        >
            {{ part }}
        </p>
        <p
            class="min-h-8 text-xl font-semibold sm:text-2xl"
            data-test="music-lyrics-now"
        >
            {{ line || '…' }}
        </p>
        <p
            class="text-muted-foreground min-h-5 text-sm"
            data-test="music-lyrics-next"
        >
            {{ next }}
        </p>
    </div>
</template>
