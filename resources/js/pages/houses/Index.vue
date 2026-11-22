<script setup lang="ts">
import { Head } from '@inertiajs/vue3';
import { House, Plus } from '@lucide/vue';
import EmptyState from '@/components/common/EmptyState.vue';
import PageHeader from '@/components/common/PageHeader.vue';
import { Button } from '@/components/ui/button';
import type { Preview } from '@/features/dashboard/preview';
import NewHouseDialog from '@/features/floorplans/components/NewHouseDialog.vue';
import PlanCard from '@/features/floorplans/components/PlanCard.vue';
import { useListedPlans } from '@/features/floorplans/listed';
import type { ListedPlan } from '@/features/floorplans/listed';
import { show } from '@/routes/houses';

// Houses in 3D (#140), made from their floor plans: the same plans as Floor
// plans lists, each opened on its 3D; a new one empty, from a sample or a file.
defineProps<{
    plans: ListedPlan[];
    previews: Record<string, Preview>;
}>();

const { editable, making } = useListedPlans();
</script>

<template>
    <Head title="Houses" />

    <div class="flex flex-col gap-4 p-4 sm:p-6">
        <PageHeader
            :icon="House"
            title="Houses"
            description="Houses in 3D, made from their floor plans: look round them, walk through them at eye height, in the sun or with the lights on."
        >
            <Button
                v-if="editable"
                data-test="house-new"
                @click="making = true"
            >
                <Plus />
                New house
            </Button>
        </PageHeader>

        <div
            v-if="plans.length"
            class="grid grid-cols-[repeat(auto-fill,minmax(15rem,1fr))] gap-3"
            data-test="houses"
        >
            <PlanCard
                v-for="plan in plans"
                :key="plan.ref_id"
                :plan="plan"
                :preview="previews[`board:${plan.ref_id}`]"
                :href="show(plan.ref_id)"
                data-test="house-card"
            />
        </div>

        <EmptyState v-else :icon="House" title="No houses yet">
            <p class="text-muted-foreground text-sm">
                Draw a house's walls, doors and rooms to scale, or start from a
                sample, and walk through it in 3D.
            </p>
        </EmptyState>

        <NewHouseDialog v-model:open="making" house />
    </div>
</template>
