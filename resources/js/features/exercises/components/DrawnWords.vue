<script setup lang="ts">
import type { JSONContent } from '@tiptap/vue-3';
import DocView from '@/features/chat/components/DocView.vue';

// Under a box of words: how they will look (useDrawnWords)
defineProps<{ doc?: JSONContent }>();
</script>

<template>
    <div
        v-if="doc"
        class="bg-muted min-w-0 overflow-x-auto rounded-md px-3 py-2 text-sm wrap-break-word"
    >
        <DocView :doc="doc" full />
    </div>
</template>
