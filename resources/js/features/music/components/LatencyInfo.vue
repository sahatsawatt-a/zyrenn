<script setup lang="ts">
import { Gauge } from '@lucide/vue';
import { computed } from 'vue';
import { Button } from '@/components/ui/button';
import {
    Popover,
    PopoverContent,
    PopoverTrigger,
} from '@/components/ui/popover';
import type { StudioPlan } from '../composables/useStudio';
import { soundMode } from '../engine/audioContext';
import type { SoundMode } from '../engine/audioContext';

// How long this device takes from a key to the sound, as its audio says: the
// buffer the sound is worked in and the way out to the speakers. Opened, what
// makes it shorter.
const props = defineProps<{ studio: StudioPlan }>();
const emit = defineEmits<{ mode: [mode: SoundMode] }>();

const mode = soundMode();

const ms = computed(() => {
    const { base, output } = props.studio.latency.value;

    return Math.round((base + output) * 1000);
});

// Under 20 ms feels at once; past 40 it is heard
const tone = computed(() =>
    !props.studio.awake.value
        ? 'text-muted-foreground'
        : ms.value <= 20
          ? 'text-emerald-600 dark:text-emerald-400'
          : ms.value <= 40
            ? 'text-amber-600 dark:text-amber-400'
            : 'text-destructive',
);
</script>

<template>
    <Popover>
        <PopoverTrigger as-child>
            <Button
                variant="ghost"
                size="sm"
                class="tabular-nums"
                :class="tone"
                aria-label="Delay from key to sound"
                data-test="music-latency"
            >
                <Gauge />
                {{ studio.awake.value ? `${ms} ms` : '– ms' }}
            </Button>
        </PopoverTrigger>
        <PopoverContent align="end" class="w-80 text-sm">
            <p class="font-medium">From a key to the sound</p>
            <p
                v-if="!studio.awake.value"
                class="text-muted-foreground mt-1 text-xs"
            >
                Play something first: the browser says once its sound is on.
            </p>
            <dl
                v-else
                class="mt-2 grid grid-cols-[1fr_auto] gap-x-4 gap-y-1 text-xs tabular-nums"
            >
                <dt class="text-muted-foreground">Sound buffer</dt>
                <dd>{{ Math.round(studio.latency.value.base * 1000) }} ms</dd>
                <dt class="text-muted-foreground">Out to the speakers</dt>
                <dd>{{ Math.round(studio.latency.value.output * 1000) }} ms</dd>
                <dt class="text-muted-foreground">Sample rate</dt>
                <dd>{{ (studio.latency.value.rate / 1000).toFixed(1) }} kHz</dd>
            </dl>
            <p
                v-if="studio.awake.value && studio.latency.value.output > 0.12"
                class="mt-3 rounded-md bg-amber-500/10 p-2 text-xs text-amber-700 dark:text-amber-300"
                data-test="music-latency-slow"
            >
                The sound takes
                {{ Math.round(studio.latency.value.output * 1000) }} ms to reach
                you: a Bluetooth headset, or the computer's sound set to a large
                buffer. Songs still play smoothly, and the place shown follows
                what you hear; to play keys live, use a wired output.
            </p>
            <div class="mt-3 grid gap-1.5" data-test="music-sound-mode">
                <p class="text-xs font-medium">Sound</p>
                <button
                    v-for="one in [
                        {
                            value: 'smooth',
                            title: 'Smooth',
                            about: 'Steady playback, even when the computer is busy.',
                        },
                        {
                            value: 'quick',
                            title: 'Quick keys',
                            about: 'The least delay, for playing live; may crackle when busy.',
                        },
                    ] as const"
                    :key="one.value"
                    type="button"
                    class="hover:bg-accent rounded-md border px-2 py-1.5 text-left text-xs"
                    :class="{
                        'border-primary bg-accent/60': mode === one.value,
                    }"
                    :aria-pressed="mode === one.value"
                    :data-mode="one.value"
                    @click="mode !== one.value && emit('mode', one.value)"
                >
                    <span class="block font-medium">{{ one.title }}</span>
                    <span class="text-muted-foreground">{{ one.about }}</span>
                </button>
            </div>
            <p class="text-muted-foreground mt-3 text-xs">
                Notes you record are placed where you heard the song, so they
                land on the beat whatever this says. To make it shorter: wired
                headphones (Bluetooth adds 100 ms or more), a USB audio
                interface, the laptop plugged in. Your keyboard and the
                computer's keys add almost nothing.
            </p>
        </PopoverContent>
    </Popover>
</template>
