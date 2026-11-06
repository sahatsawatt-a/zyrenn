<script setup lang="ts">
import {
    AlignCenterHorizontal,
    AlignCenterVertical,
    AlignEndHorizontal,
    AlignEndVertical,
    AlignHorizontalSpaceAround,
    AlignStartHorizontal,
    AlignStartVertical,
    AlignVerticalSpaceAround,
} from '@lucide/vue';
import Tip from '@/components/common/Tip.vue';
import type { Alignment, Spacing } from '../model/alignment';

// Lining up what is selected, for two things or more; spacing it, for three.
defineProps<{ count: number }>();

const emit = defineEmits<{ align: [how: Alignment]; space: [how: Spacing] }>();

const ALIGNS = [
    { how: 'left', label: 'Align left edges', icon: AlignStartVertical },
    {
        how: 'middle-across',
        label: 'Align middles, across',
        icon: AlignCenterVertical,
    },
    { how: 'right', label: 'Align right edges', icon: AlignEndVertical },
    { how: 'top', label: 'Align top edges', icon: AlignStartHorizontal },
    {
        how: 'middle-down',
        label: 'Align middles, down',
        icon: AlignCenterHorizontal,
    },
    { how: 'bottom', label: 'Align bottom edges', icon: AlignEndHorizontal },
] as const;

const SPACES = [
    {
        how: 'across',
        label: 'Same gap across',
        icon: AlignHorizontalSpaceAround,
    },
    { how: 'down', label: 'Same gap down', icon: AlignVerticalSpaceAround },
] as const;
</script>

<template>
    <div class="inspector-actions" data-test="align-actions">
        <Tip v-for="one in ALIGNS" :key="one.how" :text="one.label">
            <button
                type="button"
                :aria-label="one.label"
                :data-test="`line-up-${one.how}`"
                @click="emit('align', one.how)"
            >
                <component :is="one.icon" class="size-4" />
            </button>
        </Tip>
        <template v-if="count > 2">
            <Tip v-for="one in SPACES" :key="one.how" :text="one.label">
                <button
                    type="button"
                    :aria-label="one.label"
                    :data-test="`space-${one.how}`"
                    @click="emit('space', one.how)"
                >
                    <component :is="one.icon" class="size-4" />
                </button>
            </Tip>
        </template>
    </div>
</template>
