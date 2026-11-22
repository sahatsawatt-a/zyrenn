<script setup lang="ts">
// A catalogue piece as it looks in 3D, small (houses/pieceThumbs), with its
// plan symbol in the corner: what it is, and how the plan will draw it.
// Until its picture is drawn -- or where 3D can't be drawn -- the symbol alone.
// The drawing (and three.js with it) loads with the first picture asked for,
// not with the plan.
import { onMounted, ref, watch } from 'vue';
import { thumbKept } from '@/features/houses/thumbsKept';
import PieceSymbol from './PieceSymbol.vue';

const props = defineProps<{ id: string }>();

const url = ref<string | null>(thumbKept(props.id));

const load = (id: string) => {
    url.value = thumbKept(id);

    if (!url.value) {
        void import('@/features/houses/pieceThumbs')
            .then(({ pieceThumb }) => pieceThumb(id))
            .then((made) => {
                if (props.id === id) {
                    url.value = made;
                }
            })
            // Not loaded (offline): the symbol alone, as with no WebGL
            .catch(() => undefined);
    }
};

onMounted(() => load(props.id));
watch(() => props.id, load);
</script>

<template>
    <span class="piece-thumb" :class="{ 'has-picture': url }">
        <img
            v-if="url"
            :src="url"
            alt=""
            class="piece-thumb-picture"
            data-test="piece-thumb"
        />
        <span class="piece-thumb-symbol">
            <PieceSymbol :id="id" />
        </span>
    </span>
</template>

<style scoped>
.piece-thumb {
    position: relative;
    display: flex;
    align-items: center;
    justify-content: center;
    width: 100%;
    height: 100%;
}

.piece-thumb-picture {
    width: 100%;
    height: 100%;
    object-fit: contain;
}

/* With its picture, the plan's symbol goes small into the corner */
.piece-thumb.has-picture .piece-thumb-symbol {
    position: absolute;
    right: 0;
    bottom: 0;
    transform: scale(0.5);
    transform-origin: bottom right;
    padding: 2px;
    border-radius: 4px;
    background-color: color-mix(in srgb, var(--background) 85%, transparent);
}
</style>
