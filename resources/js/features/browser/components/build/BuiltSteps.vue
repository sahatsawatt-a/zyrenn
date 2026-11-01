<script setup lang="ts">
import { KIND_ICONS, KIND_TONE } from '../../icons';
import { say } from '../../say';
import type { Step } from '../../steps';

// The steps a check built by clicking has so far, the last marked.

defineProps<{ steps: Step[] }>();
</script>

<template>
    <ol
        class="flex max-h-24 flex-wrap gap-1.5 overflow-y-auto text-xs"
        data-test="build-steps"
    >
        <li
            v-for="(step, at) in steps"
            :key="at"
            class="flex items-center gap-1.5 rounded-full border py-0.5 pr-2.5 pl-1"
            :class="{
                'border-primary/40 bg-primary/5': at === steps.length - 1,
            }"
            data-test="build-step"
        >
            <span
                class="flex size-5 items-center justify-center rounded-full"
                :class="KIND_TONE[step.do]"
            >
                <component :is="KIND_ICONS[step.do]" class="size-3" />
            </span>
            <span class="text-muted-foreground tabular-nums">{{ at + 1 }}</span>
            {{ say(step) }}
        </li>
    </ol>
</template>
