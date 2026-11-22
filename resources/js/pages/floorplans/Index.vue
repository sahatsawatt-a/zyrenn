<script setup lang="ts">
import { Head, Link } from '@inertiajs/vue3';
import { LayoutPanelTop, Plus } from '@lucide/vue';
import { onMounted, ref } from 'vue';
import EmptyState from '@/components/common/EmptyState.vue';
import PageHeader from '@/components/common/PageHeader.vue';
import { Button } from '@/components/ui/button';
import { useSpaceChanges } from '@/composables/useSpaceChanges';
import BoardGlimpse from '@/features/dashboard/components/BoardGlimpse.vue';
import type { Preview } from '@/features/dashboard/preview';
import NewHouseDialog from '@/features/floorplans/components/NewHouseDialog.vue';
import { canChange } from '@/lib/projects';
import { formatRelativeTime } from '@/lib/utils';
import { show } from '@/routes/floorplans';

// Houses drawn to scale (#140), newest first, each opened on its plan; a new
// one empty, from a sample or from a file.
type Plan = {
    ref_id: string;
    title: string;
    storeys: number;
    rooms: number;
    walls: number;
    updated_at: string;
    edited_by: string | null;
};

defineProps<{
    plans: Plan[];
    previews: Record<string, Preview>;
}>();

useSpaceChanges(['boards'], ['plans', 'previews']);

const editable = canChange();
const making = ref(false);

// Opened from New elsewhere: asked straight away
onMounted(() => {
    if (editable && new URLSearchParams(window.location.search).has('new')) {
        making.value = true;
    }
});
</script>

<template>
    <Head title="Floor plans" />

    <div class="flex flex-col gap-4 p-4 sm:p-6">
        <PageHeader
            :icon="LayoutPanelTop"
            title="Floor plans"
            description="Houses drawn to scale: walls, doors, windows, rooms and furniture, storey by storey, and the house in 3D."
        >
            <Button
                v-if="editable"
                data-test="floorplan-new"
                @click="making = true"
            >
                <Plus />
                New floor plan
            </Button>
        </PageHeader>

        <div
            v-if="plans.length"
            class="grid grid-cols-[repeat(auto-fill,minmax(15rem,1fr))] gap-3"
            data-test="floorplans"
        >
            <Link
                v-for="plan in plans"
                :key="plan.ref_id"
                :href="show(plan.ref_id)"
                class="bg-card hover:border-primary/40 flex min-w-0 flex-col overflow-hidden rounded-xl border transition-colors"
                data-test="floorplan-card"
            >
                <div
                    class="bg-muted text-muted-foreground h-[140px] shrink-0 overflow-hidden"
                    aria-hidden="true"
                >
                    <BoardGlimpse
                        :preview="previews[`board:${plan.ref_id}`]"
                        :width="280"
                        :height="140"
                    />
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
        </div>

        <EmptyState v-else :icon="LayoutPanelTop" title="No floor plans yet">
            <p class="text-muted-foreground text-sm">
                Draw a house's walls, doors and rooms to scale, or start from a
                sample, and walk through it in 3D.
            </p>
        </EmptyState>

        <NewHouseDialog v-model:open="making" />
    </div>
</template>
