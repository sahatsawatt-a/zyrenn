<script setup lang="ts">
import { computed, ref } from 'vue';
import type { CurveChannel, CurvePoint, Levels, PhotoEdit } from '@/lib/photo';
import {
    CURVE_CHANNELS,
    isStraightCurve,
    PLAIN_LEVELS,
    STRAIGHT_CURVE,
    withExpert,
} from '@/lib/photo';
import PhotoCurveEditor from './PhotoCurveEditor.vue';
import PhotoExpertSlider from './PhotoExpertSlider.vue';

// Curves, one for all the channels and one each for red, green and blue, and
// levels: both in the stored values, after the tone.

const edit = defineModel<PhotoEdit>('edit', { required: true });
const emit = defineEmits<{ settle: [] }>();

const channel = ref<CurveChannel>('rgb');
const names: Record<CurveChannel, string> = {
    rgb: 'RGB',
    r: 'Red',
    g: 'Green',
    b: 'Blue',
};

const points = computed(
    () => edit.value.expert?.curves?.[channel.value] ?? STRAIGHT_CURVE,
);

const setPoints = (list: CurvePoint[]) => {
    edit.value = withExpert(edit.value, {
        curves: { ...edit.value.expert?.curves, [channel.value]: list },
    });
};

const resetCurve = () => {
    setPoints(STRAIGHT_CURVE);
    emit('settle');
};

const levels = computed<Levels>(() => ({
    ...PLAIN_LEVELS,
    ...edit.value.expert?.levels,
}));

const setLevel = (key: keyof Levels, value: number) => {
    const now = levels.value;
    // The ends can't pass each other
    const held = {
        inBlack: Math.min(value, now.inWhite - 1),
        inWhite: Math.max(value, now.inBlack + 1),
        outBlack: Math.min(value, now.outWhite),
        outWhite: Math.max(value, now.outBlack),
        gamma: value,
    }[key];

    edit.value = withExpert(edit.value, {
        levels: { ...now, [key]: held },
    });
};

// Gamma's slider goes in doublings, so 1 sits in the middle: 0.125 to 8
const gammaSlid = computed(() =>
    Math.round(Math.log2(levels.value.gamma) * 100),
);
const setGamma = (slid: number) =>
    setLevel('gamma', Math.round(2 ** (slid / 100) * 100) / 100);

const levelSliders: { key: keyof Levels; label: string; plain: number }[] = [
    { key: 'inBlack', label: 'Input black', plain: 0 },
    { key: 'inWhite', label: 'Input white', plain: 255 },
    { key: 'outBlack', label: 'Output black', plain: 0 },
    { key: 'outWhite', label: 'Output white', plain: 255 },
];
</script>

<template>
    <div class="flex flex-col gap-4" data-test="photo-curves">
        <section class="space-y-2">
            <div
                class="flex items-center gap-1"
                role="group"
                aria-label="Channel"
            >
                <button
                    v-for="each in CURVE_CHANNELS"
                    :key="each"
                    type="button"
                    class="rounded px-2 py-1 text-xs"
                    :class="
                        channel === each
                            ? 'bg-accent font-medium'
                            : 'text-muted-foreground hover:text-foreground'
                    "
                    :aria-pressed="channel === each"
                    :data-test="`curve-channel-${each}`"
                    @click="channel = each"
                >
                    {{ names[each] }}
                </button>
            </div>
            <PhotoCurveEditor
                :points="points"
                :channel="channel"
                @change="setPoints"
                @settle="emit('settle')"
            />
            <div class="flex items-start gap-2">
                <p class="text-muted-foreground text-[11px]">
                    Click to add a point. Drag it out, or tap it twice, to take
                    it away.
                </p>
                <button
                    v-if="!isStraightCurve(points)"
                    type="button"
                    class="text-muted-foreground hover:text-foreground ml-auto shrink-0 text-xs underline"
                    data-test="curve-reset"
                    @click="resetCurve"
                >
                    Reset
                </button>
            </div>
        </section>

        <section class="space-y-2.5">
            <h4 class="text-xs font-medium">Levels</h4>
            <PhotoExpertSlider
                v-for="slider in levelSliders"
                :key="slider.key"
                :label="slider.label"
                :value="levels[slider.key]"
                :min="0"
                :max="255"
                :plain="slider.plain"
                :reading="String(levels[slider.key])"
                :data-test="`level-${slider.key}`"
                @change="setLevel(slider.key, $event)"
                @settle="emit('settle')"
            />
            <PhotoExpertSlider
                label="Gamma"
                :value="gammaSlid"
                :min="-300"
                :max="300"
                :reading="levels.gamma.toFixed(2)"
                data-test="level-gamma"
                @change="setGamma"
                @settle="emit('settle')"
            />
        </section>
    </div>
</template>
