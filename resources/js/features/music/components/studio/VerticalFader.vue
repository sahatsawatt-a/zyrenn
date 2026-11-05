<script setup lang="ts">
import { computed, ref } from 'vue';

// A fader that stands up, for a console: dragged anywhere along it, by a finger
// too, or moved by the arrow keys. Across a phone, RangeField is used instead.

const props = withDefaults(
    defineProps<{
        modelValue: number;
        label: string;
        min?: number;
        max?: number;
        step?: number;
        disabled?: boolean;
    }>(),
    { min: -40, max: 6, step: 0.5 },
);

const emit = defineEmits<{ 'update:modelValue': [value: number] }>();

const rail = ref<HTMLElement | null>(null);
const place = computed(
    () =>
        ((Math.max(props.min, Math.min(props.max, props.modelValue)) -
            props.min) /
            (props.max - props.min)) *
        100,
);

const set = (value: number) => {
    const stepped = Math.round(value / props.step) * props.step;
    emit(
        'update:modelValue',
        Math.round(Math.max(props.min, Math.min(props.max, stepped)) * 10) / 10,
    );
};

const fromPointer = (event: PointerEvent) => {
    const box = rail.value!.getBoundingClientRect();
    set(
        props.min +
            (1 - (event.clientY - box.top) / box.height) *
                (props.max - props.min),
    );
};

const down = (event: PointerEvent) => {
    if (props.disabled) {
        return;
    }

    (event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
    fromPointer(event);
};

const move = (event: PointerEvent) => {
    if (
        !props.disabled &&
        (event.currentTarget as HTMLElement).hasPointerCapture(event.pointerId)
    ) {
        fromPointer(event);
    }
};

const key = (event: KeyboardEvent) => {
    const by = {
        ArrowUp: props.step,
        ArrowRight: props.step,
        ArrowDown: -props.step,
        ArrowLeft: -props.step,
        PageUp: 3,
        PageDown: -3,
    }[event.key];

    if (by !== undefined && !props.disabled) {
        event.preventDefault();
        set(props.modelValue + by);
    }
};
</script>

<template>
    <div
        ref="rail"
        role="slider"
        :tabindex="disabled ? -1 : 0"
        :aria-label="label"
        :aria-valuemin="min"
        :aria-valuemax="max"
        :aria-valuenow="modelValue"
        :aria-valuetext="`${modelValue} dB`"
        :aria-disabled="disabled"
        class="focus-visible:ring-ring relative h-full w-6 cursor-ns-resize touch-none rounded outline-none select-none focus-visible:ring-2"
        data-test="music-fader"
        @pointerdown="down"
        @pointermove="move"
        @keydown="key"
    >
        <div
            class="bg-muted absolute inset-y-0 left-1/2 w-1 -translate-x-1/2 rounded"
        />
        <div
            class="bg-background border-primary absolute left-0 h-3 w-6 -translate-y-1/2 rounded-sm border-2 shadow-sm"
            :style="{ top: `${100 - place}%` }"
        />
    </div>
</template>
