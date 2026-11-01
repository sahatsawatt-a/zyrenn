<script setup lang="ts">
import { computed } from 'vue';
import RangeField from '@/components/common/RangeField.vue';
import type { DesignPlan } from '../composables/useDesign';

// Over a design's text: a slider for each size given a range, as before
// the builder.
const props = defineProps<{ plan: DesignPlan; editable: boolean }>();

const sliders = computed(() =>
    props.plan.worked.value.sizes.filter((size) => size.range),
);
</script>

<template>
    <section
        v-if="sliders.length"
        class="max-h-[30%] shrink-0 space-y-3 overflow-y-auto"
        data-test="design-sliders"
    >
        <div v-for="size in sliders" :key="size.name" class="space-y-1">
            <div class="text-muted-foreground text-xs">
                {{ size.name }}
            </div>
            <RangeField
                :model-value="size.value"
                :label="size.name"
                :min="size.range!.from"
                :max="size.range!.to"
                :step="size.range!.step"
                :disabled="!editable"
                :data-test="`size-${size.name}`"
                @update:model-value="plan.slide(size.name, $event)"
            />
        </div>
    </section>
</template>
