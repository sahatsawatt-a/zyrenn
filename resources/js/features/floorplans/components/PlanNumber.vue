<script setup lang="ts">
// A number in the plan's panel, as one row: what it is, the number, and what
// it is counted in.
import NumberField from '@/components/common/NumberField.vue';

defineProps<{
    label: string;
    modelValue: number | null | undefined;
    unit: string;
    min?: number;
    max?: number;
    step?: number;
    placeholder?: string;
    nullable?: boolean;
    test?: string;
    disabled?: boolean;
}>();

const emit = defineEmits<{ 'update:modelValue': [value: number | null] }>();
</script>

<template>
    <label class="plan-row">
        <span class="plan-key">{{ label }}</span>
        <NumberField
            :model-value="modelValue"
            :label="label"
            :min="min"
            :max="max"
            :step="step ?? 1"
            :unit="unit"
            :placeholder="placeholder"
            :nullable="nullable"
            :disabled="disabled"
            compact
            class="min-w-0 flex-1"
            :data-test="test"
            @update:model-value="emit('update:modelValue', $event ?? null)"
        />
    </label>
</template>
