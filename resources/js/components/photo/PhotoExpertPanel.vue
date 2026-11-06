<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue';
import FoldSection from '@/components/common/FoldSection.vue';
import type { Histogram, PhotoEdit, ToneKey } from '@/lib/photo';
import { withExpert } from '@/lib/photo';
import PhotoCurvesPanel from './PhotoCurvesPanel.vue';
import PhotoDetailPanel from './PhotoDetailPanel.vue';
import PhotoExpertSlider from './PhotoExpertSlider.vue';
import PhotoHistogram from './PhotoHistogram.vue';
import PhotoHslPanel from './PhotoHslPanel.vue';

// The Adjust tab's expert controls, folded away until opened: a histogram of
// the picture as edited, and tone, curves, colour by hue and detail, one at a
// time.

defineProps<{ histogram: Histogram | null }>();
const edit = defineModel<PhotoEdit>('edit', { required: true });
const open = defineModel<boolean>('open', { default: false });
const emit = defineEmits<{ settle: [] }>();

// Opened at the foot of a short panel, its controls would stay out of sight
const OPENING_MS = 260;
const fold = ref<{ $el?: HTMLElement } | null>(null);

watch(open, async (opened) => {
    if (opened) {
        await nextTick();
        // Once it has grown: until then there is nothing to scroll to
        setTimeout(
            () => fold.value?.$el?.scrollIntoView?.({ block: 'start' }),
            OPENING_MS,
        );
    }
});

type Part = 'tone' | 'curves' | 'hsl' | 'detail';

const part = ref<Part>('tone');
const parts: { id: Part; label: string }[] = [
    { id: 'tone', label: 'Tone' },
    { id: 'curves', label: 'Curves' },
    { id: 'hsl', label: 'HSL' },
    { id: 'detail', label: 'Detail' },
];

const toneSliders: { key: Exclude<ToneKey, 'exposure'>; label: string }[] = [
    { key: 'highlights', label: 'Highlights' },
    { key: 'shadows', label: 'Shadows' },
    { key: 'whites', label: 'Whites' },
    { key: 'blacks', label: 'Blacks' },
    { key: 'temperature', label: 'Temperature' },
    { key: 'tint', label: 'Tint' },
];

const setTone = (key: ToneKey, value: number) => {
    edit.value = withExpert(edit.value, { [key]: value });
};

const exposure = computed(() => edit.value.expert?.exposure ?? 0);

/** Something in here changes the picture, even folded away. */
const inUse = computed(() => {
    // How the file is written is the save bar's
    const { format, quality, ...rest } = edit.value.expert ?? {};

    return Object.keys(rest).length > 0;
});
</script>

<template>
    <FoldSection
        ref="fold"
        v-model:open="open"
        title="Expert"
        :hint="inUse ? 'In use' : undefined"
        class="scroll-mt-[min(42dvh,360px)] md:scroll-mt-0"
        data-test="photo-expert"
    >
        <div class="flex flex-col gap-4 pt-1">
            <PhotoHistogram :histogram="histogram" />
            <div
                class="bg-muted grid grid-cols-4 gap-1 rounded-lg p-1"
                role="tablist"
                aria-label="Expert controls"
            >
                <button
                    v-for="each in parts"
                    :key="each.id"
                    type="button"
                    role="tab"
                    class="rounded-md py-1.5 text-xs"
                    :class="
                        part === each.id
                            ? 'bg-background font-medium shadow-sm'
                            : 'text-muted-foreground hover:text-foreground'
                    "
                    :aria-selected="part === each.id"
                    :data-test="`expert-part-${each.id}`"
                    @click="part = each.id"
                >
                    {{ each.label }}
                </button>
            </div>

            <section
                v-if="part === 'tone'"
                class="space-y-2.5"
                data-test="photo-tone"
            >
                <PhotoExpertSlider
                    label="Exposure"
                    :value="exposure"
                    :min="-5"
                    :max="5"
                    :step="0.05"
                    :reading="`${exposure > 0 ? '+' : ''}${exposure.toFixed(2)} stops`"
                    data-test="tone-exposure"
                    @change="setTone('exposure', $event)"
                    @settle="emit('settle')"
                />
                <PhotoExpertSlider
                    v-for="slider in toneSliders"
                    :key="slider.key"
                    :label="slider.label"
                    :value="edit.expert?.[slider.key] ?? 0"
                    :min="-100"
                    :max="100"
                    :data-test="`tone-${slider.key}`"
                    @change="setTone(slider.key, $event)"
                    @settle="emit('settle')"
                />
            </section>
            <PhotoCurvesPanel
                v-else-if="part === 'curves'"
                v-model:edit="edit"
                @settle="emit('settle')"
            />
            <PhotoHslPanel
                v-else-if="part === 'hsl'"
                v-model:edit="edit"
                @settle="emit('settle')"
            />
            <PhotoDetailPanel
                v-else
                v-model:edit="edit"
                @settle="emit('settle')"
            />
        </div>
    </FoldSection>
</template>
