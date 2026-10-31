<script setup lang="ts">
import { useRafFn } from '@vueuse/core';
import { computed, shallowRef, watch } from 'vue';
import DesignPreview from '@/features/designs/components/DesignPreview.vue';
import type { Moving } from '@/features/designs/components/moving';
import type { Built } from '@/features/designs/engine/build';
import { buildDesign } from '@/features/designs/engine/build';
import { evaluateDesign } from '@/features/designs/lang/evaluate';
import { UNITS, parseDesign } from '@/features/designs/lang/parse';
import { MODEL_COPIES } from './models';
import type { Live, Motion, Tint } from './motion';
import { liveAt, moves, poseAt, shownAt } from './motion';

// A breadboard part in 3D, from its design's text (models.ts), on the stage
// a design is drawn on: turned and looked round to see what it is like in
// the hand. Built again when its text does -- a resistor given a new value.
//
// What moves in it (its record's `motion`) is built on its own and posed:
// shown working on a loop while `playing` -- a pot's knob turned, a bulb lit
// -- or as it is on a circuit, `live`: its knob where it is set, as bright
// as the bench says it shines. With its room's lights out, what shines is
// seen as in the dark; a bulb's light warm or white (`tint`).
const props = defineProps<{
    source: string;
    still?: boolean;
    motion?: Motion[];
    playing?: boolean;
    live?: Live;
    lightsOut?: boolean;
    tint?: Tint;
}>();

const built = shallowRef<Built | null>(null);
const parts = shallowRef<Built[]>([]);
const problem = shallowRef('');

watch(
    () => [props.source, props.motion] as const,
    async ([source, motion]) => {
        try {
            const read = parseDesign(source);
            const all = evaluateDesign(read, {}, MODEL_COPIES).parts;
            const units = UNITS[read.settings.units];
            const moving = (motion ?? []).map((each) =>
                all.filter((part) => moves(each, part.name)),
            );
            const still = all.filter(
                (part) => !moving.some((group) => group.includes(part)),
            );
            const [whole, ...movingBuilt] = await Promise.all([
                buildDesign(still, units),
                ...moving.map((group) => buildDesign(group, units)),
            ]);

            built.value = whole;
            parts.value = movingBuilt;
            problem.value = '';
        } catch (error) {
            problem.value = (error as Error).message || 'Couldn’t draw it.';
        }
    },
    { immediate: true },
);

// Seconds into it being shown working, and how far round a spinning piece
// has got
const t = shallowRef(0);
const spun = shallowRef<number[]>([]);
const spins = computed(() => (props.motion ?? []).some((each) => each.spin));
const alongOf = (motion: Motion) =>
    props.playing
        ? shownAt(motion, t.value)
        : props.live
          ? liveAt(motion, props.live)
          : motion.turn
            ? -motion.turn.from / (motion.turn.to - motion.turn.from)
            : 0;

const { pause, resume } = useRafFn(
    ({ delta }) => {
        const seconds = Math.min(delta, 100) / 1000;
        t.value += seconds;
        spun.value = (props.motion ?? []).map(
            (each, at) =>
                (spun.value[at] ?? 0) +
                (each.spin ? each.spin.rate * alongOf(each) * seconds : 0),
        );
    },
    { immediate: false },
);

// Only while there is something to move: shown working, or a part on a
// circuit that spins
watch(
    () => props.playing || (!!props.live && spins.value),
    (running) => {
        if (running) {
            t.value = 0;
            resume();
        } else {
            pause();
        }
    },
    { immediate: true },
);

// How far along each moving piece is, for a test to read as a person sees it
const along = computed(() =>
    (props.motion ?? []).map((each) => alongOf(each).toFixed(2)).join(' '),
);

const moving = computed<Moving[]>(() =>
    (props.motion ?? []).flatMap((each, at) =>
        parts.value[at]
            ? [
                  {
                      name: each.parts.join(','),
                      built: parts.value[at],
                      pose: poseAt(
                          each,
                          alongOf(each),
                          spun.value[at] ?? 0,
                          props.tint,
                      ),
                  },
              ]
            : [],
    ),
);
</script>

<template>
    <DesignPreview
        :built="built"
        :holes="false"
        :still="still"
        :moving="moving"
        :lights-out="lightsOut"
        :data-motion="along || undefined"
    >
        <p
            v-if="problem"
            class="text-muted-foreground absolute inset-0 flex items-center justify-center p-4 text-center text-xs"
        >
            {{ problem }}
        </p>
    </DesignPreview>
</template>
