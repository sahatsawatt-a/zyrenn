<script setup lang="ts">
import { ChevronDown } from '@lucide/vue';
import { ref } from 'vue';
import { when } from '../lib/exercises';
import type { Mine } from '../lib/exercises';

// One's own tries at an exercise, under it, behind a click: each one's
// score, whether it passed or was practice or regraded, and when.
defineProps<{ mine: Mine }>();

const triesOpen = ref(false);
</script>

<template>
    <div class="exercise-tries">
        <button
            type="button"
            class="text-muted-foreground hover:text-foreground flex items-center gap-1 text-xs"
            :aria-expanded="triesOpen"
            data-test="exercise-tries"
            @click="triesOpen = !triesOpen"
        >
            <ChevronDown
                class="size-3.5 transition-transform"
                :class="{ '-rotate-90': !triesOpen }"
            />
            Your tries ({{ mine.attempts.length }})
        </button>
        <ul v-if="triesOpen" class="mt-1 grid gap-0.5 text-xs">
            <li
                v-for="one in mine.attempts"
                :key="one.id ?? 0"
                class="flex gap-2"
            >
                <span class="tabular-nums">{{ one.percent }}%</span>
                <span
                    v-if="one.practice"
                    class="text-muted-foreground"
                    data-test="exercise-try-practice"
                    >practice</span
                >
                <span v-else-if="one.passed" class="text-success">passed</span>
                <span
                    v-if="one.regraded_at"
                    class="text-muted-foreground"
                    data-test="exercise-try-regraded"
                    >regraded</span
                >
                <span class="text-muted-foreground ml-auto">{{
                    when(one.finished_at)
                }}</span>
            </li>
        </ul>
    </div>
</template>

<style scoped>
.exercise-tries {
    padding: 0.5rem 1rem 0.75rem;
    background-color: var(--muted);
}
</style>
