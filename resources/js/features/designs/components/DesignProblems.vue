<script setup lang="ts">
import { AlertTriangle } from '@lucide/vue';
import type { DesignPlan } from '../composables/useDesign';

// What is wrong with a design's text, each a way to its line, and why it
// would not build: under the builder, and under the text.
defineOptions({ inheritAttrs: false });
defineProps<{ plan: DesignPlan }>();
const emit = defineEmits<{ go: [line: number] }>();
</script>

<template>
    <ul
        v-if="plan.problems.value.length"
        v-bind="$attrs"
        class="space-y-0.5 text-xs"
        data-test="design-problems"
    >
        <li v-for="(problem, at) in plan.problems.value" :key="at">
            <button
                type="button"
                class="text-destructive flex w-full items-start gap-1.5 text-left hover:underline"
                @click="emit('go', problem.line)"
            >
                <AlertTriangle class="mt-0.5 size-3 shrink-0" />
                <span>Line {{ problem.line }}: {{ problem.message }}</span>
            </button>
        </li>
    </ul>
    <p v-if="plan.buildFailed.value" class="text-destructive text-xs">
        {{ plan.buildFailed.value }}
    </p>
</template>
