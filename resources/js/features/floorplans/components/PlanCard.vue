<script setup lang="ts">
// A plan on the list pages (Floor plans, Houses): its glimpse, title, rooms
// and storeys, and when and by whom it was last changed.
import type { LinkComponentBaseProps } from '@inertiajs/core';
import { Link } from '@inertiajs/vue3';
import BoardGlimpse from '@/features/dashboard/components/BoardGlimpse.vue';
import type { Preview } from '@/features/dashboard/preview';
import { formatRelativeTime } from '@/lib/utils';
import type { ListedPlan } from '../listed';

defineProps<{
    plan: ListedPlan;
    preview?: Preview;
    href: LinkComponentBaseProps['href'];
}>();
</script>

<template>
    <Link
        :href="href"
        class="bg-card hover:border-primary/40 flex min-w-0 flex-col overflow-hidden rounded-xl border transition-colors"
    >
        <div
            class="bg-muted text-muted-foreground h-[140px] shrink-0 overflow-hidden"
            aria-hidden="true"
        >
            <BoardGlimpse :preview="preview" :width="280" :height="140" />
        </div>
        <div class="grid gap-0.5 px-3 py-2.5">
            <p class="truncate text-sm font-medium">
                {{ plan.title || 'Untitled house' }}
            </p>
            <p class="text-muted-foreground truncate text-xs">
                {{ plan.rooms }}
                {{ plan.rooms === 1 ? 'room' : 'rooms' }}
                <template v-if="plan.storeys > 1">
                    · {{ plan.storeys }} storeys</template
                >
                · {{ formatRelativeTime(plan.updated_at) }}
                <template v-if="plan.edited_by">
                    · {{ plan.edited_by }}</template
                >
            </p>
        </div>
    </Link>
</template>
