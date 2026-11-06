<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import FoldSection from '@/components/common/FoldSection.vue';
import RangeField from '@/components/common/RangeField.vue';
import Tip from '@/components/common/Tip.vue';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
    SelectValue,
} from '@/components/ui/select';
import { PACE, PACES, speedAt, walkKeys } from '@/features/animation/gait';
import type { Tracks } from '@/features/animation/timeline';

// The Animation tab's "Walk" (#141): a walk made to order -- how quick, how
// much the arms swing, which way, how gently it sets off and stops -- from
// one time to another. It changes nothing itself: "Make the walk" sends the
// keys up for the page to put on the timeline.

const props = withDefaults(
    defineProps<{
        /** The playhead, in seconds: the walk starts here until a time is typed. */
        at: number;
        /** Where the person stands now, in the timeline's x: it sets off from here. */
        x: number;
        /** How long the timeline is, in seconds: the walk ends by then. */
        length: number;
        fps?: number;
    }>(),
    { fps: 24 },
);

const emit = defineEmits<{
    /**
     * The walk's keys -- legL/R, kneeL/R, ankleL/R, armL/R, elbowL/R, "x",
     * "y" (the hips' rise and fall, cm) and "turn" (facing the way it goes)
     * -- and the x it ends at.
     */
    walk: [tracks: Tracks, x: number];
}>();

const SPAN = 1.5;
const onFrame = (time: number) => Math.round(time * props.fps) / props.fps;

const pace = ref(Math.round(PACE));
const arms = ref(100);
const toward = ref<'1' | '-1'>('1');
const ease = ref(0.5);
const from = ref(0);
const to = ref(0);
// Once a time is typed, the playhead no longer moves them
const typed = ref(false);

watch(
    () => props.at,
    (at) => {
        if (!typed.value) {
            from.value = onFrame(Math.min(at, props.length));
            to.value = Math.min(props.length, from.value + SPAN);
        }
    },
    { immediate: true },
);

const time = (value: string | number) =>
    Math.min(props.length, Math.max(0, Number(value) || 0));
const setFrom = (value: string | number) => {
    typed.value = true;
    from.value = time(value);
};
const setTo = (value: string | number) => {
    typed.value = true;
    to.value = time(value);
};

// At least a step's time to walk in
const fits = computed(() => to.value - from.value >= 0.5);

const make = () => {
    const start = onFrame(from.value);
    const { tracks, x } = walkKeys({
        from: start,
        to: Math.max(start, onFrame(to.value)),
        x: props.x,
        toward: toward.value === '1' ? 1 : -1,
        pace: pace.value,
        arms: arms.value / 100,
        ease: ease.value,
        face: true,
    });

    emit('walk', tracks, x);
};
</script>

<template>
    <FoldSection title="Walk" data-test="lab-anim-walk">
        <div class="grid gap-2 py-1 text-xs">
            <div class="grid gap-1">
                <Tip
                    text="Steps a minute; the stride lengthens with it, as people's does"
                >
                    <span class="w-fit">Pace</span>
                </Tip>
                <RangeField
                    v-model="pace"
                    label="Pace, steps a minute"
                    :min="PACES.slowest"
                    :max="PACES.fastest"
                    :format="
                        (steps) =>
                            `${steps}/min · ${speedAt(steps).toFixed(1)} m/s`
                    "
                    data-test="lab-anim-walk-pace"
                />
            </div>
            <div class="grid gap-1">
                <span>Arm swing</span>
                <RangeField
                    v-model="arms"
                    label="Arm swing"
                    :step="5"
                    unit="%"
                    data-test="lab-anim-walk-arms"
                />
            </div>
            <div class="grid gap-1">
                <Tip
                    text="How long it takes to set off from standing, and to stop"
                >
                    <span class="w-fit">Into it and out of it</span>
                </Tip>
                <RangeField
                    v-model="ease"
                    label="Into it and out of it, seconds"
                    :min="0"
                    :max="1"
                    :step="0.05"
                    :format="(seconds) => `${seconds.toFixed(2)} s`"
                    data-test="lab-anim-walk-ease"
                />
            </div>
            <div class="grid grid-cols-3 items-end gap-2">
                <label class="grid gap-1">
                    <span>Way</span>
                    <Select v-model="toward">
                        <SelectTrigger
                            class="w-full"
                            aria-label="Which way it walks"
                            data-test="lab-anim-walk-way"
                        >
                            <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                            <SelectItem value="1">Right</SelectItem>
                            <SelectItem value="-1">Left</SelectItem>
                        </SelectContent>
                    </Select>
                </label>
                <label class="grid gap-1">
                    <span>From, s</span>
                    <Input
                        :model-value="from"
                        type="number"
                        min="0"
                        :max="length"
                        step="0.05"
                        data-test="lab-anim-walk-from"
                        @update:model-value="setFrom"
                    />
                </label>
                <label class="grid gap-1">
                    <span>To, s</span>
                    <Input
                        :model-value="to"
                        type="number"
                        min="0"
                        :max="length"
                        step="0.05"
                        data-test="lab-anim-walk-to"
                        @update:model-value="setTo"
                    />
                </label>
            </div>
            <Button
                size="sm"
                class="justify-self-start"
                :disabled="!fits"
                data-test="lab-anim-walk-make"
                @click="make"
            >
                Make the walk
            </Button>
            <p v-if="!fits" class="text-muted-foreground">
                Give it at least half a second.
            </p>
        </div>
    </FoldSection>
</template>
