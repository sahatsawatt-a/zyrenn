<script setup lang="ts" generic="T extends string">
import { useResizeObserver, useScroll } from '@vueuse/core';
import { computed, nextTick, onMounted, ref, watch } from 'vue';
import type { Component } from 'vue';
import Tip from '@/components/common/Tip.vue';

// A few ways of looking at one list, side by side, one of them on: the kinds
// of ticket, a list or a board, where a customer's chat stands.
export type Segment<T extends string> = {
    value: T;
    // Left out for one that is only a picture, which then needs a title
    label?: string;
    title?: string;
    icon?: Component;
    tone?: string;
    // How many it holds, said after its name
    count?: number;
    // Its name for a test: data-test
    test?: string;
};

const props = defineProps<{
    modelValue: T;
    options: Segment<T>[];
    label?: string;
}>();

const emit = defineEmits<{ 'update:modelValue': [value: T] }>();

// Wider than its room, it scrolls sideways: by a mouse wheel too, faded at
// an end with more past it, and the one on kept in sight
const list = ref<HTMLElement | null>(null);
const wide = ref(false);
const { x, arrivedState } = useScroll(list);
const more = computed(() => ({
    'more-before': wide.value && !arrivedState.left,
    'more-after': wide.value && !arrivedState.right,
}));

useResizeObserver(list, () => {
    wide.value =
        !!list.value && list.value.scrollWidth > list.value.clientWidth + 1;
});

const wheel = (event: WheelEvent) => {
    const el = list.value;

    if (
        !el ||
        !wide.value ||
        Math.abs(event.deltaX) >= Math.abs(event.deltaY)
    ) {
        return;
    }

    const room = el.scrollWidth - el.clientWidth;

    // At its end, the page goes on scrolling
    if (
        (event.deltaY < 0 && el.scrollLeft <= 0) ||
        (event.deltaY > 0 && el.scrollLeft >= room - 1)
    ) {
        return;
    }

    event.preventDefault();
    x.value = Math.min(room, Math.max(0, el.scrollLeft + event.deltaY));
};

const showOn = async () => {
    await nextTick();
    const el = list.value;
    const on = el?.querySelector<HTMLElement>('[aria-selected="true"]');

    if (!el || !on) {
        return;
    }

    const fade = 24;
    const left = on.offsetLeft - el.offsetLeft;

    if (left - fade < el.scrollLeft) {
        el.scrollLeft = Math.max(0, left - fade);
    } else if (left + on.offsetWidth + fade > el.scrollLeft + el.clientWidth) {
        el.scrollLeft = left + on.offsetWidth + fade - el.clientWidth;
    }
};

onMounted(showOn);
watch(() => [props.modelValue, props.options.length], showOn);
</script>

<template>
    <div
        ref="list"
        class="segment-tabs"
        :class="more"
        role="tablist"
        :aria-label="label"
        @wheel="wheel"
    >
        <Tip v-for="option in options" :key="option.value" :text="option.title">
            <button
                type="button"
                role="tab"
                :aria-label="option.label ? undefined : option.title"
                :aria-selected="modelValue === option.value"
                :class="{ 'is-on': modelValue === option.value }"
                :data-test="option.test"
                @click="emit('update:modelValue', option.value)"
            >
                <component
                    :is="option.icon"
                    v-if="option.icon"
                    :class="[option.label ? 'size-3.5' : 'size-4', option.tone]"
                />
                <template v-if="option.label">{{ option.label }}</template>
                <span
                    v-if="option.count !== undefined"
                    class="text-muted-foreground tabular-nums"
                    >{{ option.count }}</span
                >
            </button>
        </Tip>
    </div>
</template>

<style scoped>
.segment-tabs {
    display: inline-flex;
    /* Wider than a phone (the Lab's six), it scrolls sideways */
    max-width: 100%;
    overflow-x: auto;
    scrollbar-width: none;
    padding: 2px;
    gap: 2px;
    background-color: var(--muted);
    border-radius: var(--radius-md);
    --fade: 24px;
}
.segment-tabs.more-before {
    mask-image: linear-gradient(to right, transparent, #000 var(--fade));
}
.segment-tabs.more-after {
    mask-image: linear-gradient(to left, transparent, #000 var(--fade));
}
.segment-tabs.more-before.more-after {
    mask-image: linear-gradient(
        to right,
        transparent,
        #000 var(--fade),
        #000 calc(100% - var(--fade)),
        transparent
    );
}
.segment-tabs button {
    display: inline-flex;
    align-items: center;
    gap: 0.375rem;
    height: 2rem;
    padding: 0 0.625rem;
    font-size: 0.8125rem;
    font-weight: 500;
    white-space: nowrap;
    color: var(--muted-foreground);
    border-radius: calc(var(--radius-md) - 2px);
    cursor: pointer;
}
.segment-tabs button.is-on {
    color: var(--foreground);
    background-color: var(--background);
    box-shadow: 0 1px 2px rgb(15 23 42 / 0.12);
}
</style>
