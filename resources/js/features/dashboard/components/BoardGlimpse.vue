<script setup lang="ts">
import { computed } from 'vue';
import { fitBoard } from '../preview';
import type { BoardPreview, Preview } from '../preview';

// A small picture of a board, as its list shows it.
const props = defineProps<{
    preview?: Preview;
    width: number;
    height: number;
}>();

const drawing = computed(() =>
    props.preview?.kind === 'board'
        ? fitBoard(props.preview as BoardPreview, props.width, props.height)
        : null,
);
</script>

<template>
    <svg
        v-if="drawing"
        class="size-full"
        :viewBox="`0 0 ${width} ${height}`"
        preserveAspectRatio="xMidYMid meet"
    >
        <rect
            v-for="(box, at) in drawing.boxes"
            :key="at"
            :x="box.x"
            :y="box.y"
            :width="box.width"
            :height="box.height"
            :rx="box.radius"
            :fill="box.look === 'shape' ? box.fill || 'none' : 'currentColor'"
            :fill-opacity="box.look === 'shape' ? 1 : 0.3"
            :stroke="box.stroke || 'currentColor'"
            :stroke-opacity="box.stroke ? 1 : 0.4"
            stroke-width="1"
        />
    </svg>
</template>
