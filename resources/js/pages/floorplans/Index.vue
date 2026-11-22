<script setup lang="ts">
import { Head } from '@inertiajs/vue3';
import { LayoutPanelTop, Plus } from '@lucide/vue';
import EmptyState from '@/components/common/EmptyState.vue';
import PageHeader from '@/components/common/PageHeader.vue';
import { Button } from '@/components/ui/button';
import type { Preview } from '@/features/dashboard/preview';
import NewHouseDialog from '@/features/floorplans/components/NewHouseDialog.vue';
import PlanCard from '@/features/floorplans/components/PlanCard.vue';
import { useListedPlans } from '@/features/floorplans/listed';
import type { ListedPlan } from '@/features/floorplans/listed';
import { show } from '@/routes/floorplans';

// Houses drawn to scale (#140), newest first, each opened on its plan; a new
// one empty, from a sample or from a file.
defineProps<{
    plans: ListedPlan[];
    previews: Record<string, Preview>;
}>();

const { editable, making } = useListedPlans();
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
            <PlanCard
                v-for="plan in plans"
                :key="plan.ref_id"
                :plan="plan"
                :preview="previews[`board:${plan.ref_id}`]"
                :href="show(plan.ref_id)"
                data-test="floorplan-card"
            />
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
