<script setup lang="ts">
import RangeField from '@/components/common/RangeField.vue';
import { Aperture, Contrast, Droplet, Sun, Thermometer } from '@lucide/vue';
import type { Component } from 'vue';
import type { Histogram, Light, LightKey, PhotoEdit, Size } from '@/lib/photo';
import { UNEDITED } from '@/lib/photo';
import PhotoExpertPanel from './PhotoExpertPanel.vue';
import PhotoLooks from './PhotoLooks.vue';

// The photo editor's Adjust tab: a look to start from, a slider for each of
// its light and colour, and the expert controls folded away under them.

defineProps<{
    image: HTMLImageElement | null;
    size: Size;
    histogram: Histogram | null;
}>();
const edit = defineModel<PhotoEdit>('edit', { required: true });
const expertOpen = defineModel<boolean>('expertOpen', { default: false });
/** A change to keep as a step to undo. */
const emit = defineEmits<{ settle: [] }>();

const sliders: {
    key: LightKey;
    label: string;
    icon: Component;
    min: number;
    max: number;
}[] = [
    { key: 'brightness', label: 'Brightness', icon: Sun, min: 0, max: 200 },
    { key: 'contrast', label: 'Contrast', icon: Contrast, min: 0, max: 200 },
    { key: 'saturation', label: 'Saturation', icon: Droplet, min: 0, max: 200 },
    { key: 'warmth', label: 'Warmth', icon: Thermometer, min: -100, max: 100 },
    { key: 'vignette', label: 'Vignette', icon: Aperture, min: 0, max: 100 },
];

/** A slider's setting as it reads: 0 for as the picture was taken. */
const reading = (key: LightKey) => {
    const away = edit.value[key] - UNEDITED[key];

    return `${away > 0 ? '+' : ''}${away}`;
};

const setLight = (key: LightKey, value: number) => {
    edit.value = { ...edit.value, [key]: value };
};

const pickLook = (light: Light) => {
    edit.value = { ...edit.value, ...light };
    emit('settle');
};
</script>

<template>
    <div class="flex flex-col gap-5" :data-test="`photo-panel-adjust`">
        <section v-if="image">
            <h3 class="mb-2 text-xs font-medium">Looks</h3>
            <PhotoLooks
                :image="image"
                :size="size"
                :edit="edit"
                @pick="pickLook"
            />
        </section>

        <section class="space-y-3">
            <h3 class="text-xs font-medium">Light & colour</h3>
            <label v-for="slider in sliders" :key="slider.key" class="block">
                <span
                    class="text-muted-foreground mb-1 flex items-center gap-1.5 text-xs"
                >
                    <component :is="slider.icon" class="size-3.5" />
                    {{ slider.label }}
                    <span class="ml-auto tabular-nums">
                        {{ reading(slider.key) }}
                    </span>
                </span>
                <RangeField
                    :model-value="edit[slider.key]"
                    :label="slider.label"
                    :min="slider.min"
                    :max="slider.max"
                    :format="false"
                    class="w-full"
                    :data-test="`light-${slider.key}`"
                    @update:model-value="setLight(slider.key, $event)"
                    @change="emit('settle')"
                    @dblclick="
                        setLight(slider.key, UNEDITED[slider.key]);
                        emit('settle');
                    "
                />
            </label>
        </section>

        <PhotoExpertPanel
            v-model:edit="edit"
            v-model:open="expertOpen"
            :histogram="histogram"
            @settle="emit('settle')"
        />
    </div>
</template>
