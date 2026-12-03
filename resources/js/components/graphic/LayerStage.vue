<script setup lang="ts">
import Tip from '@/components/common/Tip.vue';
import type { Layers } from '@/lib/graphic/layers';
import GraphicStage from './GraphicStage.vue';
import type { useLayerWorkspace } from './useLayerWorkspace';

// A picture's layers on the stage, with the tools over it: moving layers,
// choosing part of it, painting -- in columns side by side where it is
// short. The photo editor's Layers tool and the design editor's pages.

const props = defineProps<{
    workspace: ReturnType<typeof useLayerWorkspace>;
    base: HTMLCanvasElement;
    layers: Layers;
    zoom: number;
    /** The tools are elsewhere: down the editor's side. */
    bare?: boolean;
}>();
const emit = defineEmits<{
    'update:layers': [layers: Layers];
    settle: [];
    fit: [scale: number];
}>();

const {
    chosen,
    selection,
    paint,
    handTools,
    holding,
    takeUp,
    keyName,
    testId,
} = props.workspace;

/** The stage, for painting to show its strokes on as they are made. */
const keep = (made: unknown) => {
    props.workspace.stage.value = made as InstanceType<typeof GraphicStage>;
};
</script>

<template>
    <!-- Beside the page where there is room; over it, in columns, where it is short and narrow -->
    <div class="relative flex size-full">
        <div
            v-if="!bare"
            class="pointer-events-none absolute top-2 bottom-2 left-2 z-20 @4xl:pointer-events-auto @4xl:static @4xl:shrink-0 @4xl:py-2 @4xl:pl-2"
        >
            <div
                class="bg-background/95 pointer-events-auto grid max-h-full auto-cols-max grid-flow-col grid-rows-[repeat(auto-fit,1.875rem)] gap-0.5 rounded-lg border p-1 shadow-sm"
                role="toolbar"
                aria-label="Tools"
                data-test="select-tools"
            >
                <Tip
                    v-for="each in handTools"
                    :key="testId(each.hand)"
                    :text="
                        each.key
                            ? `${each.label} (${keyName(each)})`
                            : each.label
                    "
                    side="right"
                >
                    <button
                        type="button"
                        class="rounded-md p-1.5"
                        :class="[
                            holding(each.hand)
                                ? 'bg-primary text-primary-foreground'
                                : 'text-muted-foreground hover:bg-accent hover:text-foreground',
                            each.group &&
                                'shadow-[0_-3px_0_-2px_var(--border)]',
                        ]"
                        :aria-label="each.label"
                        :aria-pressed="holding(each.hand)"
                        :data-test="testId(each.hand)"
                        @click="takeUp(each.hand)"
                    >
                        <component :is="each.icon" class="size-4" />
                    </button>
                </Tip>
            </div>
        </div>
        <div class="relative min-w-0 flex-1">
            <GraphicStage
                :ref="keep"
                v-model:chosen="chosen"
                :base="base"
                :layers="layers"
                :zoom="zoom"
                :select-tool="selection.tool.value"
                :selection="selection.mask.value"
                :paint-tool="paint.tool.value"
                :brush-radius="paint.radius.value"
                :paint-marker="
                    paint.tool.value === 'clone' ? paint.marker.value : null
                "
                @update:layers="emit('update:layers', $event)"
                @settle="emit('settle')"
                @fit="emit('fit', $event)"
                @drawn="selection.take"
                @stroke="paint.onStroke"
            />
        </div>
    </div>
</template>
