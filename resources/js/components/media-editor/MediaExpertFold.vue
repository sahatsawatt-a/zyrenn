<script setup lang="ts">
import { useLocalStorage } from '@vueuse/core';
import FoldSection from '@/components/common/FoldSection.vue';

// What only someone who knows video wants, folded away until opened: closed
// for whoever never opens it, and each fold stays as it was left, here on.

const props = defineProps<{
    // Which fold, to remember it by
    name: string;
    title: string;
    hint?: string;
}>();

const open = useLocalStorage(`media-editor.expert.${props.name}`, false);
</script>

<template>
    <FoldSection
        v-model:open="open"
        :title="title"
        :hint="hint"
        boxed
        :data-test="`video-expert-${name}`"
    >
        <slot />
    </FoldSection>
</template>
