<script setup lang="ts">
import { computed } from 'vue';
import {
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
    SelectValue,
} from '@/components/ui/select';
import type { Item } from '../model/items';
import { nameOf } from '../model/items';
import { slidesOf } from '../model/slides';

// Which slide the selection belongs to: a note beside a slide -- what to say
// over it -- that moves with the frame, stays beside it when the slides are
// arranged, and is not shown while presenting (model/slides). The same can
// be done by dragging the handle by a selected item onto a frame.
const props = defineProps<{
    selection: Item[];
    items: Item[];
}>();
const emit = defineEmits<{ belong: [frame: string | null] }>();

const NONE = 'none';

const slides = computed(() => slidesOf(props.items));

// Several picked that belong to different slides: none shown as chosen
const current = computed(() => {
    const first = props.selection[0]?.slide ?? NONE;

    return props.selection.every((item) => (item.slide ?? NONE) === first)
        ? first
        : '';
});
</script>

<template>
    <div class="inspector-section" data-test="slide-note">
        <p class="inspector-label">Belongs to slide</p>
        <Select
            :model-value="current"
            @update:model-value="
                emit('belong', $event === NONE ? null : String($event))
            "
        >
            <SelectTrigger
                size="sm"
                class="h-8 w-full px-2 text-xs"
                aria-label="Belongs to slide"
                data-test="slide-note-pick"
            >
                <SelectValue placeholder="Several" />
            </SelectTrigger>
            <SelectContent>
                <SelectItem :value="NONE" class="text-xs">No slide</SelectItem>
                <SelectItem
                    v-for="(slide, index) in slides"
                    :key="slide.id"
                    :value="slide.id"
                    class="text-xs"
                    :data-test="`slide-note-${slide.id}`"
                >
                    {{ index + 1 }}. {{ nameOf(slide) }}
                </SelectItem>
            </SelectContent>
        </Select>
    </div>
</template>
