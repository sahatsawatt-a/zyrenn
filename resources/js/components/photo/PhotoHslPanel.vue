<script setup lang="ts">
import { computed, ref } from 'vue';
import type { HueBand, HueShift, PhotoEdit } from '@/lib/photo';
import { HUE_BANDS, withExpert } from '@/lib/photo';
import Tip from '@/components/common/Tip.vue';
import PhotoExpertSlider from './PhotoExpertSlider.vue';

// Colour by hue: pick one of eight, then its hue, saturation and luminance.
// One at a time, rather than twenty-four sliders down a phone.

const edit = defineModel<PhotoEdit>('edit', { required: true });
const emit = defineEmits<{ settle: [] }>();

const band = ref<HueBand>('red');
const chosen = computed(() => HUE_BANDS.find(({ id }) => id === band.value)!);
const shift = computed(() => edit.value.expert?.hsl?.[band.value] ?? {});

const set = (key: keyof HueShift, value: number) => {
    edit.value = withExpert(edit.value, {
        hsl: {
            ...edit.value.expert?.hsl,
            [band.value]: { ...shift.value, [key]: value },
        },
    });
};

const sliders: { key: keyof HueShift; label: string }[] = [
    { key: 'hue', label: 'Hue' },
    { key: 'saturation', label: 'Saturation' },
    { key: 'luminance', label: 'Luminance' },
];
</script>

<template>
    <div class="space-y-3" data-test="photo-hsl">
        <div class="grid grid-cols-8 gap-1" role="group" aria-label="Colour">
            <Tip v-for="each in HUE_BANDS" :key="each.id" :text="each.label">
                <button
                    type="button"
                    class="ring-offset-background relative flex aspect-square w-full items-center justify-center rounded-full ring-offset-1"
                    :class="band === each.id && 'ring-foreground ring-2'"
                    :style="{ background: `hsl(${each.centre} 85% 50%)` }"
                    :aria-label="each.label"
                    :aria-pressed="band === each.id"
                    :data-test="`hsl-band-${each.id}`"
                    @click="band = each.id"
                >
                    <!-- This one has been changed -->
                    <span
                        v-if="edit.expert?.hsl?.[each.id]"
                        class="size-1.5 rounded-full bg-white shadow-sm"
                    />
                </button>
            </Tip>
        </div>
        <h4 class="text-xs font-medium">{{ chosen.label }}</h4>
        <PhotoExpertSlider
            v-for="slider in sliders"
            :key="slider.key"
            :label="slider.label"
            :value="shift[slider.key] ?? 0"
            :min="-100"
            :max="100"
            :data-test="`hsl-${slider.key}`"
            @change="set(slider.key, $event)"
            @settle="emit('settle')"
        />
    </div>
</template>
