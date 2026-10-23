<script setup lang="ts">
import { VIEW_LABELS } from '@/components/model/views';
import type { ViewName } from '@/components/model/views';

// A design seen from several sides at once, each named: front, back, the
// sides, top and bottom straight on, and as first seen in 3D. Pictures the
// preview drew (DesignPreview.views); a click on one looks from there.
defineProps<{
    names: ViewName[];
    pictures: Record<string, string>;
}>();

const emit = defineEmits<{ pick: [name: ViewName] }>();
</script>

<template>
    <div
        class="grid h-full grid-cols-2 content-start gap-2 overflow-y-auto p-2"
        :class="names.length > 4 ? 'md:grid-cols-3' : 'md:content-center'"
        data-test="design-views"
    >
        <button
            v-for="name in names"
            :key="name"
            type="button"
            class="group bg-background relative overflow-hidden rounded-lg border text-left"
            :aria-label="`Look from the ${VIEW_LABELS[name].toLowerCase()}`"
            :data-test="`design-view-${name}`"
            @click="emit('pick', name)"
        >
            <img
                v-if="pictures[name]"
                :src="pictures[name]"
                :alt="`From the ${VIEW_LABELS[name].toLowerCase()}`"
                class="aspect-square w-full object-contain"
            />
            <span v-else class="bg-muted block aspect-square w-full" />
            <span
                class="absolute top-1.5 left-1.5 rounded-full bg-black/55 px-2 py-0.5 text-[11px] font-medium text-white"
                >{{ VIEW_LABELS[name] }}</span
            >
        </button>
    </div>
</template>
