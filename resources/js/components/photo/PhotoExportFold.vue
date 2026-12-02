<script setup lang="ts">
import { useDebounceFn } from '@vueuse/core';
import { computed, ref, watch } from 'vue';
import FoldSection from '@/components/common/FoldSection.vue';
import { Input } from '@/components/ui/input';
import {
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
} from '@/components/ui/select';
import type { ExportFormat, PhotoEdit, Size } from '@/lib/photo';
import {
    canWrite,
    estimateFileSize,
    outputSize,
    cutTo,
    outputType,
    PLAIN_QUALITY,
    saveScale,
    withExpert,
} from '@/lib/photo';
import { formatBytes } from '@/lib/utils';
import PhotoExpertSlider from './PhotoExpertSlider.vue';

// How the file is written, folded away in the save bar: its type and quality,
// an exact longest side, and about how large it will come out.

const props = defineProps<{
    image: HTMLImageElement | null;
    size: Size;
    mime: string | null;
}>();
const edit = defineModel<PhotoEdit>('edit', { required: true });
const emit = defineEmits<{ settle: [] }>();

const open = ref(false);

const TYPE_NAMES: Record<string, string> = {
    'image/jpeg': 'JPEG',
    'image/png': 'PNG',
    'image/webp': 'WebP',
};

/** The longest side a canvas can have. */
const MOST_SIDE = 32767;

const format = computed({
    get: () => edit.value.expert?.format ?? 'original',
    set: (value: ExportFormat) => {
        edit.value = withExpert(edit.value, { format: value });
        emit('settle');
    },
});

const cutOut = computed(() => edit.value.shape !== 'rect');

const asked = computed(() =>
    outputType(props.mime, cutTo(edit.value), format.value),
);
const originalType = computed(() => outputType(props.mime, cutTo(edit.value)));

const options = computed<
    { value: ExportFormat; label: string; disabled?: boolean }[]
>(() => [
    {
        value: 'original',
        label: `As the original (${TYPE_NAMES[originalType.value]})`,
    },
    { value: 'jpeg', label: 'JPEG', disabled: cutOut.value },
    { value: 'png', label: 'PNG' },
    { value: 'webp', label: 'WebP' },
]);

const formatName = computed(
    () =>
        options.value.find((option) => option.value === format.value)?.label ??
        '',
);

/** Why it won't be saved as asked, if it won't. */
const forced = computed(() => {
    if (format.value === 'jpeg' && cutOut.value) {
        return 'A JPEG can’t be see-through, so this shape is saved as a PNG.';
    }

    return open.value && !canWrite(asked.value)
        ? `This browser can’t write ${TYPE_NAMES[asked.value]}, so it is saved as a PNG.`
        : '';
});

const hasQuality = computed(() => asked.value !== 'image/png' && !forced.value);
const quality = computed(() => edit.value.expert?.quality ?? PLAIN_QUALITY);

const setQuality = (value: number) => {
    edit.value = withExpert(edit.value, { quality: value });
};

// ---- an exact longest side ----

const side = ref('');

watch(
    () => edit.value.maxSide,
    (now) => {
        side.value = now ? String(now) : '';
    },
    { immediate: true },
);

const setSide = () => {
    const typed = Math.round(Number(side.value));
    const value =
        Number.isFinite(typed) && typed > 0 ? Math.min(MOST_SIDE, typed) : 0;

    side.value = value ? String(value) : '';

    if (value !== edit.value.maxSide) {
        edit.value = { ...edit.value, maxSide: value };
        emit('settle');
    }
};

const out = computed(() =>
    outputSize(
        props.size,
        edit.value,
        saveScale(props.size, edit.value, props.mime),
    ),
);

/** The side asked for is more than the picture has: it is never made larger. */
const tooLarge = computed(
    () =>
        edit.value.maxSide > 0 &&
        Math.max(out.value.width, out.value.height) < edit.value.maxSide,
);

// ---- about how large ----

const bytes = ref<number | null>(null);
let asking = 0;

const estimate = useDebounceFn(async () => {
    if (!open.value || !props.image) {
        return;
    }

    const mine = ++asking;

    try {
        const size = await estimateFileSize(
            props.image,
            props.size,
            edit.value,
            props.mime,
        );

        if (mine === asking) {
            bytes.value = size;
        }
    } catch {
        // Another site's picture can't be read: the size goes unsaid
        bytes.value = null;
    }
}, 400);

watch(
    () => (open.value ? JSON.stringify(edit.value) : ''),
    () => estimate(),
);

/** Said on the fold's line when closed: what isn't as it would be. */
const hint = computed(() => {
    const chosen = edit.value.expert;

    return chosen?.format || chosen?.quality !== undefined
        ? `${TYPE_NAMES[asked.value]}${hasQuality.value ? ` ${quality.value}` : ''}`
        : undefined;
});
</script>

<template>
    <FoldSection
        v-model:open="open"
        title="Expert export"
        :hint="hint"
        class="min-w-0"
        data-test="photo-export"
    >
        <div
            class="flex max-h-[30dvh] flex-col gap-3 overflow-y-auto pt-1 pr-1 pb-1"
        >
            <div class="block">
                <span class="text-muted-foreground mb-1 block text-xs"
                    >Format</span
                >
                <Select v-model="format">
                    <SelectTrigger
                        class="w-full"
                        aria-label="Format"
                        data-test="export-format"
                    >
                        <span class="truncate">{{ formatName }}</span>
                    </SelectTrigger>
                    <SelectContent>
                        <SelectItem
                            v-for="option in options"
                            :key="option.value"
                            :value="option.value"
                            :disabled="option.disabled"
                            :data-test="`export-format-${option.value}`"
                        >
                            {{ option.label }}
                        </SelectItem>
                    </SelectContent>
                </Select>
                <p
                    v-if="forced"
                    class="text-muted-foreground mt-1 text-xs"
                    data-test="export-forced"
                >
                    {{ forced }}
                </p>
            </div>

            <PhotoExpertSlider
                v-if="hasQuality"
                label="Quality"
                :value="quality"
                :min="1"
                :max="100"
                :plain="PLAIN_QUALITY"
                :reading="String(quality)"
                data-test="export-quality"
                @change="setQuality"
                @settle="emit('settle')"
            />

            <label class="block">
                <span class="text-muted-foreground mb-1 block text-xs"
                    >Exact longest side, in pixels</span
                >
                <Input
                    v-model="side"
                    type="number"
                    inputmode="numeric"
                    min="1"
                    :max="MOST_SIDE"
                    step="1"
                    placeholder="As it is"
                    data-test="export-side"
                    @change="setSide"
                    @keydown.enter.prevent="setSide"
                />
            </label>

            <p
                class="text-muted-foreground text-xs tabular-nums"
                data-test="export-result"
            >
                {{ out.width }} × {{ out.height }}
                <template v-if="tooLarge">(never made larger)</template>
                <template v-if="bytes !== null">
                    · about {{ formatBytes(bytes) }}
                </template>
            </p>
        </div>
    </FoldSection>
</template>
