<script setup lang="ts" generic="T extends string">
// A choice in the plan's panel, as one row: what it is, and the app's own
// select beside it.
import {
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
    SelectValue,
} from '@/components/ui/select';

defineProps<{
    label: string;
    modelValue: T | undefined;
    options: { value: T; label: string }[];
    test?: string;
    disabled?: boolean;
}>();

const emit = defineEmits<{ 'update:modelValue': [value: T] }>();
</script>

<template>
    <label class="plan-row">
        <span class="plan-key">{{ label }}</span>
        <Select
            :model-value="modelValue"
            :disabled="disabled"
            @update:model-value="emit('update:modelValue', $event as T)"
        >
            <SelectTrigger
                size="sm"
                class="h-8 min-w-0 flex-1 px-2 text-xs"
                :aria-label="label"
                :data-test="test"
                :data-value="modelValue"
            >
                <SelectValue />
            </SelectTrigger>
            <SelectContent>
                <SelectItem
                    v-for="option in options"
                    :key="option.value"
                    :value="option.value"
                >
                    {{ option.label }}
                </SelectItem>
            </SelectContent>
        </Select>
    </label>
</template>
