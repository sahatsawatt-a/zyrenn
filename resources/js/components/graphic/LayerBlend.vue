<script setup lang="ts">
import RangeField from '@/components/common/RangeField.vue';
import { BLENDS } from '@/lib/graphic/layers';
import type { Blend, Layer } from '@/lib/graphic/layers';

// How a layer lies over what is under it: how see-through, and by which
// blend -- one above the other, or (`row`) side by side over the list.

defineProps<{ layer: Layer; row?: boolean }>();
const emit = defineEmits<{
    change: [patch: Partial<Layer>, whole: boolean];
    settle: [];
}>();

const percent = (value: number) => `${Math.round(value)}%`;
</script>

<template>
    <div :class="row ? 'grid grid-cols-2 items-center gap-2' : 'grid gap-3'">
        <label class="grid gap-1 text-xs">
            <span v-if="!row" class="text-muted-foreground">See-through</span>
            <RangeField
                :model-value="Math.round(layer.opacity * 100)"
                label="Opacity"
                :min="0"
                :max="100"
                :format="percent"
                data-test="layer-opacity"
                @update:model-value="
                    emit('change', { opacity: $event / 100 }, false)
                "
                @change="emit('settle')"
            />
        </label>
        <label class="grid gap-1 text-xs">
            <span v-if="!row" class="text-muted-foreground">Blend</span>
            <select
                class="border-input bg-background h-8 rounded-md border px-2 text-xs"
                :value="layer.blend"
                data-test="layer-blend"
                @change="
                    emit(
                        'change',
                        {
                            blend: ($event.target as HTMLSelectElement)
                                .value as Blend,
                        },
                        true,
                    )
                "
            >
                <option
                    v-for="blend in BLENDS"
                    :key="blend.id"
                    :value="blend.id"
                >
                    {{ blend.label }}
                </option>
            </select>
        </label>
    </div>
</template>
