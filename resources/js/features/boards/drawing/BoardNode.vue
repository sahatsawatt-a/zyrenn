<script setup lang="ts">
import type { PartReading } from '@/features/circuits/simulate';
import type Konva from 'konva';
import { computed, inject, nextTick, ref, watch } from 'vue';
import { Group } from 'vue-konva';
import { ERASING } from '@/features/boards/model/erase';
import { useBuildHidden } from '@/features/boards/deck/useBuild';
import { blending, cacheBlur } from '@/features/boards/drawing/blur';
import type { Item } from '@/features/boards/model/items';
import { isConnector } from '@/features/boards/model/items';
import { inItsState } from '@/features/boards/model/shapes';
import type { Hops } from '@/lib/lineHops';
import BoardItem from './BoardItem.vue';
import { drawnByPlan } from '@/features/floorplans/model';

// One thing on the canvas, in a component of its own so that it is drawn again
// only when it changes: moving the camera, or dragging something else, leaves
// it be. Everything handed in is either the item itself or something that
// stays the same from one draw of the board to the next -- a connector's path
// above all is worked out here, where what it hangs off is followed.
const props = defineProps<{
    item: Item;
    selected: boolean;
    editing: boolean;
    // Whether anything can be picked up just now; a connector never is
    canDrag: boolean;
    image?: HTMLImageElement;
    video?: HTMLVideoElement;
    playing?: boolean;
    // In a logic circuit: whether this wire, input or lamp is high just now
    level?: 0 | 1 | null;
    // On a display: which of its segments are lit
    lit?: string[];
    // What was worked out for it, when that is asked to be shown
    worked?: string;
    // A part on a breadboard, run: how it glows, turns, conducts
    reading?: PartReading;
    pathOf: (item: Item) => number[];
    // Where a connector's label goes, clear of the items about it
    labelOf?: (item: Item) => { x: number; y: number } | null;
    // Where it hops over the lines it crosses
    hops?: Hops;
    snap: (item: Item) => (position: { x: number; y: number }) => {
        x: number;
        y: number;
    };
}>();

const path = computed(() => props.pathOf(props.item));
// Kept off the slide by its animations while presenting: not yet come in, or gone
const buildHidden = useBuildHidden();
// Passed over by the eraser: faded, until it is let go and they are gone
const erasing = inject(ERASING, ref(new Set<string>()));
const dragBound = computed(() => props.snap(props.item));

const config = computed(() => ({
    id: props.item.id,
    x: props.item.x,
    y: props.item.y,
    rotation: props.item.rotation,
    opacity: erasing.value.has(props.item.id) ? 0.2 : (props.item.opacity ?? 1),
    visible: !buildHidden.value.has(props.item.id),
    ...blending(props.item),
    width: props.item.width,
    height: props.item.height,
    // Locked: still drawn, but the pointer goes straight through it. A floor
    // plan's room name, drawn over the furniture, too until its room is
    // picked (a click on the floor picks it): it never takes a click meant
    // for the bed under it, and is dragged once picked (#188)
    listening:
        !props.item.locked && (props.item.kind !== 'room' || props.selected),
    // A connector is wherever its ends are: dragging its body would slide the
    // line off the shapes it is pinned to
    // ...and a wall, a door or a window is moved by its plan
    // (features/floorplans/usePlanEditing), its joins and its wall followed
    draggable:
        props.canDrag &&
        !isConnector(props.item) &&
        !drawnByPlan(props.item.kind),
    dragBoundFunc: dragBound.value,
}));

// A softened item is drawn again whenever anything about it changes
const group = ref<{ getNode: () => Konva.Node } | null>(null);

watch(
    () => [props.item, props.selected, props.image, props.video, props.playing],
    async () => {
        await nextTick();
        cacheBlur(group.value?.getNode(), props.item);
    },
    { deep: true, immediate: true },
);
</script>

<template>
    <Group ref="group" :config="config">
        <!-- Drawn afresh in another design, or by hand: the canvas puts a
             part that comes and goes on top of the rest, wherever it is
             written here, so a badge's disc would cover its icon and a
             sketched fill its label -->
        <BoardItem
            :key="`${item.variant ?? ''}|${item.sketch ? 1 : 0}`"
            :item="inItsState(item)"
            :selected="selected"
            :editing="editing"
            :image="image"
            :video="video"
            :playing="playing"
            :level="level"
            :lit="lit"
            :worked="worked"
            :reading="reading"
            :path="path"
            :hops="hops"
            :label-at="labelOf?.(item)"
        />
    </Group>
</template>
