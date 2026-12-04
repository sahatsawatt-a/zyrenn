<script setup lang="ts">
import { useElementSize } from '@vueuse/core';
import { computed, ref, watch } from 'vue';

// Words that may go on: the first lines of them, and the rest when pressed
// for. Short ones are only themselves.

const props = withDefaults(defineProps<{ text: string; lines?: number }>(), {
    lines: 3,
});

const words = ref<HTMLElement | null>(null);
const open = ref(false);
const { width } = useElementSize(words);
const cut = ref(false);

// As wide as it is now, whether they all fit
watch(
    [width, () => props.text, words],
    () => {
        if (!open.value && words.value) {
            cut.value = words.value.scrollHeight > words.value.clientHeight + 1;
        }
    },
    { flush: 'post' },
);

const style = computed(() =>
    open.value
        ? undefined
        : {
              display: '-webkit-box',
              WebkitBoxOrient: 'vertical' as const,
              WebkitLineClamp: props.lines,
              overflow: 'hidden',
          },
);
</script>

<template>
    <div>
        <p ref="words" class="whitespace-pre-line" :style="style">{{ text }}</p>
        <button
            v-if="cut"
            type="button"
            class="text-foreground py-1 font-medium not-italic underline-offset-2 hover:underline"
            :aria-expanded="open"
            data-test="long-text"
            @click="open = !open"
        >
            {{ open ? 'Less' : 'More' }}
        </button>
    </div>
</template>
