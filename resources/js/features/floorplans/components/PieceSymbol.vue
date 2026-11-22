<script setup lang="ts">
// A piece of the catalogue as the plan draws it (#140), small: its look's
// lines in its own proportions, so a parking lot, a bed and a fence are told
// apart before they are put down.
import { computed } from 'vue';
import { lookOf, pieceOf } from '../furniture';

const props = defineProps<{ id: string }>();

const SIZE = 40;

const drawn = computed(() => {
    const piece = pieceOf(props.id);

    if (!piece) {
        return null;
    }

    // Long thin pieces (a fence) shown long, not as a sliver
    const width = piece.width;
    const depth = Math.max(piece.depth, piece.width / 6);
    const scale = SIZE / Math.max(width, depth);
    const w = width * scale;
    const h = depth * scale;

    return {
        w,
        h,
        zone: props.id === 'zone',
        looks: lookOf(piece.id, piece.width, piece.depth),
    };
});
</script>

<template>
    <svg
        v-if="drawn"
        class="piece-symbol"
        :viewBox="`-1 -1 ${drawn.w + 2} ${drawn.h + 2}`"
        :width="drawn.w + 2"
        :height="drawn.h + 2"
        aria-hidden="true"
    >
        <rect
            v-if="drawn.zone"
            :width="drawn.w"
            :height="drawn.h"
            fill="rgba(99,102,241,0.08)"
            stroke="#6366f1"
            stroke-dasharray="4 3"
        />
        <template v-for="(look, index) in drawn.looks" :key="index">
            <rect
                v-if="'r' in look"
                :x="look.r[0] * drawn.w"
                :y="look.r[1] * drawn.h"
                :width="look.r[2] * drawn.w"
                :height="look.r[3] * drawn.h"
                :rx="Math.min(look.round ?? 0, 4)"
                :fill="look.fill ? 'currentColor' : 'none'"
            />
            <line
                v-else-if="'l' in look"
                :x1="look.l[0] * drawn.w"
                :y1="look.l[1] * drawn.h"
                :x2="look.l[2] * drawn.w"
                :y2="look.l[3] * drawn.h"
            />
            <ellipse
                v-else-if="'o' in look"
                :cx="(look.o[0] + look.o[2] / 2) * drawn.w"
                :cy="(look.o[1] + look.o[3] / 2) * drawn.h"
                :rx="(look.o[2] * drawn.w) / 2"
                :ry="(look.o[3] * drawn.h) / 2"
                fill="none"
            />
        </template>
    </svg>
</template>

<style scoped>
.piece-symbol {
    flex: none;
    color: var(--muted-foreground);
    stroke: currentColor;
    stroke-width: 1;
    stroke-linecap: round;
    vector-effect: non-scaling-stroke;
}

.piece-symbol :deep(*) {
    vector-effect: non-scaling-stroke;
}
</style>
