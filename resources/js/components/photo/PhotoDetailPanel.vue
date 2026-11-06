<script setup lang="ts">
import { computed } from 'vue';
import type { NoiseReduction, PhotoEdit, Sharpen } from '@/lib/photo';
import { PLAIN_NOISE, PLAIN_SHARPEN, withExpert } from '@/lib/photo';
import PhotoExpertSlider from './PhotoExpertSlider.vue';

// Sharpening and noise reduction. These look at a pixel's neighbours and take
// a moment, so the picture shows them once the slider has been still briefly.

const edit = defineModel<PhotoEdit>('edit', { required: true });
const emit = defineEmits<{ settle: [] }>();

const sharpen = computed<Sharpen>(() => ({
    ...PLAIN_SHARPEN,
    ...edit.value.expert?.sharpen,
}));
const noise = computed<NoiseReduction>(() => ({
    ...PLAIN_NOISE,
    ...edit.value.expert?.noise,
}));

const setSharpen = (key: keyof Sharpen, value: number) => {
    edit.value = withExpert(edit.value, {
        sharpen: { ...sharpen.value, [key]: value },
    });
};

const setNoise = (key: keyof NoiseReduction, value: number) => {
    edit.value = withExpert(edit.value, {
        noise: { ...noise.value, [key]: value },
    });
};
</script>

<template>
    <div class="flex flex-col gap-4" data-test="photo-detail">
        <section class="space-y-2.5">
            <h4 class="text-xs font-medium">Sharpen</h4>
            <PhotoExpertSlider
                label="Amount"
                :value="sharpen.amount"
                :min="0"
                :max="300"
                :step="5"
                :reading="`${sharpen.amount}%`"
                data-test="sharpen-amount"
                @change="setSharpen('amount', $event)"
                @settle="emit('settle')"
            />
            <PhotoExpertSlider
                label="Radius"
                :value="sharpen.radius"
                :min="0.3"
                :max="5"
                :step="0.1"
                :plain="PLAIN_SHARPEN.radius"
                :reading="`${sharpen.radius.toFixed(1)} px`"
                data-test="sharpen-radius"
                @change="setSharpen('radius', $event)"
                @settle="emit('settle')"
            />
            <PhotoExpertSlider
                label="Threshold"
                :value="sharpen.threshold"
                :min="0"
                :max="64"
                :reading="String(sharpen.threshold)"
                data-test="sharpen-threshold"
                @change="setSharpen('threshold', $event)"
                @settle="emit('settle')"
            />
        </section>
        <section class="space-y-2.5">
            <h4 class="text-xs font-medium">Reduce noise</h4>
            <PhotoExpertSlider
                label="Luminance"
                :value="noise.luminance"
                :min="0"
                :max="100"
                :reading="String(noise.luminance)"
                data-test="noise-luminance"
                @change="setNoise('luminance', $event)"
                @settle="emit('settle')"
            />
            <PhotoExpertSlider
                label="Colour"
                :value="noise.colour"
                :min="0"
                :max="100"
                :reading="String(noise.colour)"
                data-test="noise-colour"
                @change="setNoise('colour', $event)"
                @settle="emit('settle')"
            />
        </section>
    </div>
</template>
