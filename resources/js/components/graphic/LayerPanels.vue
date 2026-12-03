<script setup lang="ts">
import type { Layers } from '@/lib/graphic/layers';
import CutoutPanel from './CutoutPanel.vue';
import EffectsShelf from './EffectsShelf.vue';
import LayersPanel from './LayersPanel.vue';
import PaintPanel from './PaintPanel.vue';
import SelectionPanel from './SelectionPanel.vue';
import type { useLayerWorkspace } from './useLayerWorkspace';

// What the tool in hand does and the layers themselves, beside the stage:
// a photo's background removed (where this machine can), the paint tool's settings, what is chosen of the picture, the effects
// shelf, and the layers list with the chosen one's settings.

const props = withDefaults(
    defineProps<{
        workspace: ReturnType<typeof useLayerWorkspace>;
        base: HTMLCanvasElement | null;
        layers: Layers;
        /** What the picture under the layers is called in the list. */
        baseName?: string;
        /** It can be developed by the photo editor's tools. */
        developable?: boolean;
    }>(),
    { baseName: 'Photo', developable: true },
);
const emit = defineEmits<{ settle: []; develop: [] }>();

const { chosen, selection, paint, layerItems, photoFilters, addEffect } =
    props.workspace;

/** The layers list, to upload a pasted picture through. */
const keep = (made: unknown) => {
    props.workspace.panel.value = made as InstanceType<typeof LayersPanel>;
};
</script>

<template>
    <div>
        <CutoutPanel
            v-if="developable"
            :workspace="workspace"
            :photo-masked="!!layers.photoMask"
            class="mb-5 border-b pb-5"
        />
        <PaintPanel
            v-if="paint.tool.value"
            :paint="paint"
            class="mb-5 border-b pb-5"
        />
        <SelectionPanel
            :selection="selection"
            :photo-masked="!!layers.photoMask"
            class="mb-5 border-b pb-5"
        />
        <EffectsShelf
            :base="base"
            class="mb-4 border-b pb-3"
            @add="addEffect"
        />
        <LayersPanel
            :ref="keep"
            v-model:items="layerItems"
            v-model:chosen="chosen"
            v-model:photo-filters="photoFilters"
            :size="layers.size"
            :base-name="baseName"
            :developable="developable"
            @settle="emit('settle')"
            @develop="emit('develop')"
        />
    </div>
</template>
