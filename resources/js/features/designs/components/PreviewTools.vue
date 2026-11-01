<script setup lang="ts">
import { Grid2x2, LayoutGrid, Rotate3d } from '@lucide/vue';
import SegmentTabs from '@/components/common/SegmentTabs.vue';
import { VIEW_LABELS, VIEW_SETS } from '@/components/model/views';
import type { ViewName } from '@/components/model/views';
import type { Look } from '../composables/usePreviewViews';

// In a design's Preview, over the part in place of the tools: how to look at
// it -- turned by hand, or from several sides at once -- and, turning it,
// which side to look from.
defineProps<{ phone: boolean }>();
const look = defineModel<Look>('look', { required: true });
const emit = defineEmits<{ from: [name: ViewName] }>();
</script>

<template>
    <div
        class="absolute top-2 left-2 z-20 flex max-w-[calc(100%-9rem)] flex-wrap items-center gap-1.5"
        data-test="preview-tools"
    >
        <SegmentTabs
            v-model="look"
            label="Look"
            class="bg-background/80 backdrop-blur"
            :options="[
                {
                    value: 'turn',
                    label: phone ? '' : 'Turn it',
                    title: 'One view to turn yourself',
                    icon: Rotate3d,
                    test: 'look-turn',
                },
                {
                    value: 'four',
                    label: phone ? '' : '4 views',
                    title: 'Front, right, top and 3D at once',
                    icon: Grid2x2,
                    test: 'look-four',
                },
                {
                    value: 'six',
                    label: phone ? '' : 'All sides',
                    title: 'Every side, and 3D, at once',
                    icon: LayoutGrid,
                    test: 'look-six',
                },
            ]"
        />
        <div
            v-if="look === 'turn'"
            class="bg-background/80 flex flex-wrap items-center gap-0.5 rounded-md border p-0.5 backdrop-blur"
            role="group"
            aria-label="Look from"
        >
            <button
                v-for="name in VIEW_SETS.six"
                :key="name"
                type="button"
                class="hover:bg-accent h-9 rounded px-2.5 text-sm md:h-7 md:px-2 md:text-xs"
                :data-test="`look-from-${name}`"
                @click="emit('from', name)"
            >
                {{ VIEW_LABELS[name] }}
            </button>
        </div>
    </div>
</template>
