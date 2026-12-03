<script setup lang="ts">
import { computed } from 'vue';
import {
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
} from '@/components/ui/select';
import type { PhotoEdit, Size } from '@/lib/photo';
import { outputSize, SAVE_SIZES, saveScale } from '@/lib/photo';
import PhotoExportFold from './PhotoExportFold.vue';

// What the edited photo is saved as: how large, and how the file is written,
// folded away above it.

const props = defineProps<{
    image: HTMLImageElement | null;
    size: Size;
    mime: string | null;
}>();
const edit = defineModel<PhotoEdit>('edit', { required: true });
const emit = defineEmits<{ settle: [] }>();

/** The size to save at, as the select holds it. */
const saveSize = computed({
    get: () => String(edit.value.maxSide),
    set: (value: string) => {
        edit.value = { ...edit.value, maxSide: Number(value) };
        emit('settle');
    },
});

const sizeName = computed(
    () =>
        SAVE_SIZES.find((option) => option.value === edit.value.maxSide)
            ?.label ?? 'Exact size',
);

/** How large each size comes out, in pixels, for this picture as edited. */
const sizeLabel = (maxSide: number) => {
    const sized = { ...edit.value, maxSide };
    const out = outputSize(
        props.size,
        sized,
        saveScale(props.size, sized, props.mime),
    );

    return `${out.width} × ${out.height}`;
};
</script>

<template>
    <div class="flex min-w-0 flex-col gap-1">
        <PhotoExportFold
            v-model:edit="edit"
            :image="image"
            :size="size"
            :mime="mime"
            @settle="emit('settle')"
        />
        <Select v-model="saveSize">
            <SelectTrigger
                class="w-full"
                aria-label="Size to save at"
                data-test="save-size"
            >
                <!-- Its own words: the size follows the picture as it changes -->
                <span class="truncate">
                    {{ sizeName }}
                    <span class="text-muted-foreground">{{
                        sizeLabel(edit.maxSide)
                    }}</span>
                </span>
            </SelectTrigger>
            <SelectContent>
                <SelectItem
                    v-for="option in SAVE_SIZES"
                    :key="option.value"
                    :value="String(option.value)"
                    :data-test="`save-size-${option.value}`"
                >
                    {{ option.label }}
                    <span class="text-muted-foreground text-xs">
                        {{ sizeLabel(option.value) }}
                    </span>
                </SelectItem>
            </SelectContent>
        </Select>
    </div>
</template>
