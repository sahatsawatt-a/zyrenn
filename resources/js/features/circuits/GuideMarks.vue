<script setup lang="ts">
import { computed, inject, ref } from 'vue';
import { Circle, Rect } from 'vue-konva';
import { pinsOf, symbolOf } from '@/features/boards/circuit/symbols';
import { boundsOf } from '@/features/boards/model/geometry';
import { isConnector } from '@/features/boards/model/items';
import type { Item } from '@/features/boards/model/items';
import type { GuideStep } from './guide';
import { ZOOM } from './zoom';

// Where the wiring guide's step is, on the board: a blue ring on each hole
// it names, and a dashed box round the parts and wires it is about. Over
// everything, as what is wrong is.
const props = defineProps<{ items: Item[]; step: GuideStep }>();

const BLUE = '#2563eb';
const zoom = inject(ZOOM, ref(1));
const grown = computed(() => Math.min(4, Math.max(1, 1 / (zoom.value || 1))));

const holes = computed(() =>
    props.items
        .filter((item) => symbolOf(item.symbol)?.role === 'breadboard')
        .flatMap((board) =>
            pinsOf(board).filter((pin) => props.step.holes.includes(pin.name)),
        ),
);

const boxes = computed(() =>
    props.items
        // Parts: a wire's box isn't where it is drawn, and its ends' holes
        // say where it goes
        .filter(
            (item) => props.step.items.includes(item.id) && !isConnector(item),
        )
        .map((item) => boundsOf(item)),
);
</script>

<template>
    <Rect
        v-for="(box, at) in boxes"
        :key="`box${at}`"
        :config="{
            x: box.x - 6,
            y: box.y - 6,
            width: box.width + 12,
            height: box.height + 12,
            stroke: BLUE,
            strokeWidth: 2 * grown,
            dash: [8 * grown, 5 * grown],
            cornerRadius: 6,
            listening: false,
        }"
    />
    <Circle
        v-for="hole in holes"
        :key="hole.name"
        :config="{
            x: hole.x,
            y: hole.y,
            radius: 9 * grown,
            stroke: BLUE,
            strokeWidth: 3 * grown,
            fill: 'rgba(37, 99, 235, 0.15)',
            listening: false,
        }"
    />
</template>
