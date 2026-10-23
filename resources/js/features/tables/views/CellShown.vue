<script setup lang="ts">
import { computed } from 'vue';
import { chipClass } from '@/features/tables/composables/tones';
import { shown } from '@/features/tables/views/views';
import type { ColumnMeta } from '@/types';

// A cell as it reads, not as it is edited: a choice as its coloured chip, a
// link that goes, anything else in words dressed by its column's kind.
const props = defineProps<{ column: ColumnMeta; value: unknown }>();

const choices = computed(() => {
    if (
        props.column.type !== 'select' &&
        props.column.type !== 'multi_select'
    ) {
        return null;
    }

    const picked = Array.isArray(props.value)
        ? props.value
        : props.value
          ? [props.value]
          : [];

    return picked.map((value) => ({
        value: String(value),
        color: props.column.options?.find((option) => option.value === value)
            ?.color,
    }));
});

const link = computed(() =>
    props.column.type === 'url' &&
    typeof props.value === 'string' &&
    /^https?:\/\//.test(props.value)
        ? props.value
        : null,
);
</script>

<template>
    <span v-if="choices" class="inline-flex flex-wrap gap-1">
        <span
            v-for="choice in choices"
            :key="choice.value"
            class="rounded-md px-1.5 py-0.5 text-xs font-medium"
            :class="chipClass(choice.color)"
            >{{ choice.value }}</span
        >
    </span>
    <a
        v-else-if="link"
        :href="link"
        target="_blank"
        rel="noopener"
        class="text-primary underline-offset-2 hover:underline"
        >{{ link.replace(/^https?:\/\//, '') }}</a
    >
    <span v-else>{{ shown(value, column) }}</span>
</template>
