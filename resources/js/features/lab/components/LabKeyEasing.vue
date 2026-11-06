<script setup lang="ts">
import { computed } from 'vue';
import Tip from '@/components/common/Tip.vue';
import { Button } from '@/components/ui/button';
import { EASINGS, easeCurve, easeOf } from '@/features/animation/easing';
import type { Easing } from '@/features/animation/easing';
import type { Tracks } from '@/features/animation/timeline';

// How the chosen key eases to the next one (#141): its ease now, and a button
// for each of the others, with a picture of its curve. The curves are drawn by
// timeline.ts's own valueAt between two keys (easeCurve), so each picture is
// the motion it gives -- "smooth" as it goes between two keys alone; with keys
// either side it curves through them. Setting it is the parent's: this only
// says which was picked (withEase in easing.ts makes the new tracks).

const props = defineProps<{
    /** Every track's keys, as the timeline holds them. */
    tracks: Tracks;
    /** The key picked on the timeline: its track and time; null for none. */
    chosen: { track: string; at: number } | null;
}>();

const emit = defineEmits<{
    /** An ease picked for the chosen key (never the one it has already). */
    ease: [{ track: string; at: number; ease: Easing }];
}>();

// The chosen key's ease, "smooth" when it has none; null with no such key
const current = computed(() =>
    props.chosen
        ? easeOf(props.tracks, props.chosen.track, props.chosen.at)
        : null,
);

// A track's last key eases into nothing until another follows it
const last = computed(() => {
    if (!props.chosen) {
        return false;
    }

    const { track, at } = props.chosen;
    const keys = props.tracks[track] ?? [];
    // The key's own time: the nearest to `at`, as easeOf finds it
    const time = keys.reduce(
        (best, key) =>
            Math.abs(key.at - at) < Math.abs(best - at) ? key.at : best,
        Infinity,
    );

    return keys.every((key) => key.at <= time);
});

// Each curve as a path in a 20 x 20 box, 2 in from each side, rising upward
const PATHS = Object.fromEntries(
    EASINGS.map(({ ease }) => [
        ease,
        easeCurve(ease)
            .map(
                ([t, v], i) =>
                    `${i ? 'L' : 'M'}${(2 + 16 * t).toFixed(2)} ${(18 - 16 * v).toFixed(2)}`,
            )
            .join(' '),
    ]),
) as Record<Easing, string>;

const seconds = (at: number) => `${Math.round(at * 100) / 100}s`;

function pick(ease: Easing) {
    if (props.chosen && ease !== current.value) {
        emit('ease', { ...props.chosen, ease });
    }
}
</script>

<template>
    <div class="grid gap-2" data-test="lab-anim-ease">
        <p
            v-if="!chosen || !current"
            class="text-muted-foreground text-xs"
            data-test="lab-anim-ease-hint"
        >
            Choose a key on the timeline
        </p>

        <template v-else>
            <p class="text-xs font-medium">
                Ease to the next key
                <span class="text-muted-foreground font-normal">
                    · from {{ seconds(chosen.at) }}
                </span>
            </p>

            <div
                class="grid grid-cols-3 gap-1.5"
                role="group"
                aria-label="Easing"
            >
                <Tip
                    v-for="option in EASINGS"
                    :key="option.ease"
                    :text="option.tip"
                >
                    <Button
                        size="sm"
                        :variant="
                            current === option.ease ? 'default' : 'outline'
                        "
                        class="px-2 text-xs"
                        :aria-pressed="current === option.ease"
                        :data-test="`lab-anim-ease-${option.ease}`"
                        @click="pick(option.ease)"
                    >
                        <svg
                            viewBox="0 0 20 20"
                            class="size-5"
                            fill="none"
                            stroke="currentColor"
                            stroke-width="1.75"
                            stroke-linecap="round"
                            stroke-linejoin="round"
                            aria-hidden="true"
                        >
                            <path :d="PATHS[option.ease]" />
                        </svg>
                        {{ option.label }}
                    </Button>
                </Tip>
            </div>

            <p v-if="last" class="text-muted-foreground text-xs">
                The track's last key: its ease shows once another follows.
            </p>
        </template>
    </div>
</template>
