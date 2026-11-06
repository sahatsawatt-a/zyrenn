<script setup lang="ts">
import { computed } from 'vue';
import RangeField from '@/components/common/RangeField.vue';

// One expert slider, laid out as the simple ones are: its name and reading
// above it, a double-click putting it back.

defineOptions({ inheritAttrs: false });

const props = withDefaults(
    defineProps<{
        label: string;
        value: number;
        min: number;
        max: number;
        step?: number;
        /** Where it rests, and where a double-click puts it. */
        plain?: number;
        /** How it reads; away from where it rests, with its sign, if not said. */
        reading?: string;
    }>(),
    { step: 1, plain: 0, reading: undefined },
);
const emit = defineEmits<{ change: [value: number]; settle: [] }>();

const said = computed(() => {
    if (props.reading !== undefined) {
        return props.reading;
    }

    const away = props.value - props.plain;

    return `${away > 0 ? '+' : ''}${away}`;
});
</script>

<template>
    <label class="block">
        <span
            class="text-muted-foreground mb-1 flex items-center gap-1.5 text-xs"
        >
            {{ label }}
            <span class="ml-auto tabular-nums">{{ said }}</span>
        </span>
        <RangeField
            v-bind="$attrs"
            :model-value="value"
            :label="label"
            :min="min"
            :max="max"
            :step="step"
            :format="false"
            class="w-full"
            @update:model-value="emit('change', $event)"
            @change="emit('settle')"
            @dblclick="
                emit('change', plain);
                emit('settle');
            "
        />
    </label>
</template>
