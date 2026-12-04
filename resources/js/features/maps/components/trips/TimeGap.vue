<script setup lang="ts">
import { AlarmClock, Hourglass, TriangleAlert } from '@lucide/vue';
import { computed } from 'vue';
import type { Gap } from '@/features/maps/lib/gap';
import { gapWords } from '@/features/maps/lib/gap';

// When you'd get somewhere against the time you must be there: how early or
// late, and when to set off instead.

const props = defineProps<{ gap: Gap }>();

const words = computed(() => gapWords(props.gap));
const icon = computed(
    () =>
        ({ wait: Hourglass, ok: AlarmClock, late: TriangleAlert })[
            words.value.tone
        ],
);
const tones = {
    wait: 'border-amber-500/40 bg-amber-500/10 [--gap:var(--color-amber-700)] dark:[--gap:var(--color-amber-300)]',
    ok: 'border-emerald-500/40 bg-emerald-500/10 [--gap:var(--color-emerald-700)] dark:[--gap:var(--color-emerald-300)]',
    late: 'border-destructive/50 bg-destructive/10 [--gap:var(--destructive)]',
};
</script>

<template>
    <div
        class="mt-1 rounded-md border px-2 py-1.5 text-xs"
        :class="tones[words.tone]"
        data-test="gap"
        :data-tone="words.tone"
    >
        <div
            v-if="words.gap"
            class="flex items-center gap-1 text-sm font-semibold text-(--gap)"
            data-test="gap-by"
        >
            <component :is="icon" class="size-4 shrink-0" />{{ words.gap }}
        </div>
        <div class="text-muted-foreground flex flex-wrap gap-x-1.5">
            <span class="text-foreground" data-test="gap-due">{{
                words.due
            }}</span>
            <span v-if="words.there" data-test="gap-there"
                >· {{ words.there.toLowerCase() }}</span
            >
        </div>
        <div v-if="words.leave" class="font-medium" data-test="gap-leave">
            {{ words.leave }}
        </div>
    </div>
</template>
