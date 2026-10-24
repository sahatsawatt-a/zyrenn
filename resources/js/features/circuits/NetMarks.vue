<script setup lang="ts">
import { computed, inject, ref } from 'vue';
import { Circle } from 'vue-konva';
import type { LitNet } from './netHover';
import { ZOOM } from './zoom';

// The net the pointer is on, on the board: a ring on every hole and leg it
// joins, over everything, so where a wire goes is seen at once.
defineProps<{ net: LitNet }>();

const SKY = '#0284c7';
const zoom = inject(ZOOM, ref(1));
const grown = computed(() => Math.min(4, Math.max(1, 1 / (zoom.value || 1))));
</script>

<template>
    <Circle
        v-for="(pin, at) in net.pins"
        :key="at"
        :config="{
            x: pin.x,
            y: pin.y,
            // Never over the next hole, a pitch away
            radius: Math.min(9, 6 * grown),
            stroke: SKY,
            strokeWidth: Math.min(3.5, 2 * grown),
            fill: 'rgba(2, 132, 199, 0.18)',
            listening: false,
        }"
    />
</template>
