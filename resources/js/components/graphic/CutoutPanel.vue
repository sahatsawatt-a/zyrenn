<script setup lang="ts">
import { Eraser, Eye, ImageMinus, LoaderCircle } from '@lucide/vue';
import { Button } from '@/components/ui/button';
import type { PaintTool } from '@/lib/graphic/paint';
import type { useLayerWorkspace } from './useLayerWorkspace';

// A photo's background removed, above the layers: the button, what it waits
// for, and -- once part of the photo is hidden -- the two brushes that put
// right what it got wrong. Not shown on a machine without the model.

const props = defineProps<{
    workspace: ReturnType<typeof useLayerWorkspace>;
    /** The photo itself has part of it hidden. */
    photoMasked: boolean;
}>();

const { on, busy, waiting, remove, stop } = props.workspace.cutout;

/** A brush taken up for the photo's own mask, whatever layer was chosen. */
const touchUp = (id: PaintTool) => {
    props.workspace.chosen.value = null;
    props.workspace.takeUp({ kind: 'paint', id });
};
</script>

<template>
    <section v-if="on" class="flex flex-col gap-2" data-test="cutout-panel">
        <div class="flex items-center gap-1">
            <Button
                variant="outline"
                size="sm"
                class="flex-1 text-xs"
                :disabled="busy"
                data-test="cutout-remove"
                @click="remove"
            >
                <LoaderCircle v-if="busy" class="size-3.5 animate-spin" />
                <ImageMinus v-else class="size-3.5" />
                {{ busy ? 'Removing background…' : 'Remove background' }}
            </Button>
            <Button
                v-if="busy"
                variant="ghost"
                size="sm"
                class="text-xs"
                data-test="cutout-stop"
                @click="stop"
                >Stop</Button
            >
        </div>
        <p
            v-if="waiting"
            class="text-muted-foreground text-xs"
            role="status"
            data-test="cutout-waiting"
        >
            {{ waiting }}. Waiting for it…
        </p>
        <div v-if="photoMasked" class="grid grid-cols-2 gap-1">
            <Button
                variant="outline"
                size="sm"
                class="text-xs"
                data-test="cutout-show"
                @click="touchUp('restore')"
            >
                <Eye class="size-3.5" /> Show again
            </Button>
            <Button
                variant="outline"
                size="sm"
                class="text-xs"
                data-test="cutout-hide"
                @click="touchUp('eraser')"
            >
                <Eraser class="size-3.5" /> Hide more
            </Button>
        </div>
    </section>
</template>
