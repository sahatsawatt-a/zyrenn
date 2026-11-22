<script setup lang="ts">
import { useElementSize } from '@vueuse/core';
import type Konva from 'konva';
import { computed, nextTick, ref, useTemplateRef, watch } from 'vue';
import { Group, Layer, Stage } from 'vue-konva';
import {
    attachmentsOf,
    connectorHops,
    hopsOnTop,
    connectorPoints,
} from '@/features/boards/model/connectors';
import { blending, cacheBlur } from '@/features/boards/drawing/blur';
import type { Deck, SlideDecor } from '@/features/boards/deck/deck';
import { provideDeck } from '@/features/boards/deck/deck';
import { boundsOf, boundsOfAll } from '@/features/boards/model/geometry';
import type { Item } from '@/features/boards/model/items';
import { hydrate, isConnector } from '@/features/boards/model/items';
import { groupKeys } from '@/features/boards/model/layers';
import { connectorRoutes } from '@/features/boards/model/routing';
import { inItsState } from '@/features/boards/model/shapes';
import { provideBoardTheme } from '@/features/boards/drawing/useBoardTheme';
import { useImageCache } from '@/features/boards/drawing/useImageCache';
import { useVideos } from '@/features/boards/drawing/useVideos';
import BoardFormulae from './BoardFormulae.vue';
import { planOrder, providePlan } from '@/features/floorplans/context';
import type { PlanSettings } from '@/features/floorplans/model';
import { settingsOf, storeyOf } from '@/features/floorplans/model';
import PlanUnder from '@/features/floorplans/PlanUnder.vue';
import BoardItem from './BoardItem.vue';

/** How much room a frame's title needs above it, in board units. */
const TITLE_ROOM = 34;

// A board shown somewhere that is not its own page: in a note, say. It draws
// with the same component the canvas does, so a board looks the same wherever
// it is read, and nothing here can be moved or edited -- though a video on it
// still plays when clicked.
const props = withDefaults(
    defineProps<{
        items: Item[];
        /** A frame's id to show on its own; everything, when left out. */
        frame?: string | null;
        padding?: number;
        /** The frame alone, edge to edge, with no room for its title: a slide. */
        bare?: boolean;
        /** Light whatever the page is: a picture or a PDF is on paper. */
        plain?: boolean;
        /** Its deck, for what is written on every slide, and its title. */
        deck?: Deck | null;
        title?: string;
        /** What each slide says, worked out already: a slide on its own. */
        decor?: Record<string, SlideDecor> | null;
        /** A floor plan's settings, and the storey of it shown (#140). */
        plan?: Partial<PlanSettings> | null;
        storey?: string | null;
    }>(),
    {
        frame: null,
        padding: 16,
        bare: false,
        plain: false,
        deck: null,
        title: '',
        decor: null,
        plan: null,
        storey: null,
    },
);

provideBoardTheme(() => drawn.value, { plain: props.plain });
provideDeck(
    () => drawn.value,
    () => props.deck,
    () => props.title,
    () => props.decor,
);

const wrapper = useTemplateRef<HTMLDivElement>('wrapper');
const { width, height } = useElementSize(wrapper);

// Items saved by an older board, or written by a client, may be missing fields
const drawn = computed(() => props.items.map((item) => hydrate(item)));

const byId = computed(
    () => new Map(drawn.value.map((item) => [item.id, item])),
);

// A floor plan on it is drawn a storey at a time, from its walls together
const planStorey = computed(
    () => props.storey ?? settingsOf(props.plan).storeys[0].id,
);

providePlan(
    () => drawn.value,
    () => props.plan,
    planStorey,
);

const shown = computed(() => {
    const visible = drawn.value.filter(
        (item) =>
            !item.hidden &&
            (storeyOf(item) === null || storeyOf(item) === planStorey.value),
    );

    if (!props.frame) {
        return visible;
    }

    // A connector has no box of its own, so what belongs to a frame is worked
    // out the same way the layers list works it out: by what each line joins.
    const homes = groupKeys(drawn.value);

    return visible.filter(
        (item) => item.id === props.frame || homes.get(item.id) === props.frame,
    );
});

/** The box to fit: one frame, or everything on the board. */
const extent = computed(() => {
    const frame = props.frame
        ? drawn.value.find((item) => item.id === props.frame)
        : null;

    if (!frame) {
        // A connector sits at the origin until its ends are read, and a board
        // fitted around that would be squeezed into a corner
        const box = boundsOfAll(
            shown.value.filter((item) => !isConnector(item)),
        );

        // Frames have their titles written above them: leave room for those
        return box && shown.value.some((item) => item.kind === 'frame')
            ? { ...box, y: box.y - TITLE_ROOM, height: box.height + TITLE_ROOM }
            : box;
    }

    // A frame's title is written above it, so leave room for it
    const box = boundsOf(frame);

    if (props.bare) {
        return box;
    }

    return { ...box, y: box.y - TITLE_ROOM, height: box.height + TITLE_ROOM };
});

const view = computed(() => {
    const box = extent.value;

    if (!box || !width.value || !height.value) {
        return { scale: 1, x: 0, y: 0 };
    }

    const room = props.padding * 2;
    const scale = Math.min(
        (width.value - room) / Math.max(box.width, 1),
        (height.value - room) / Math.max(box.height, 1),
    );

    return {
        scale,
        x: (width.value - box.width * scale) / 2 - box.x * scale,
        y: (height.value - box.height * scale) / 2 - box.y * scale,
    };
});

const { imageFor, decoded: imagesSeen } = useImageCache();

// The view as a camera, for the formulae laid over it
const camera = {
    scale: computed(() => view.value.scale),
    position: computed(() => ({ x: view.value.x, y: view.value.y })),
};

const layer = useTemplateRef<{ getNode: () => Konva.Layer }>('layer');

// Softened items drawn again whenever what is shown changes, as on the canvas
watch(
    () => [shown.value, imagesSeen.value],
    async () => {
        await nextTick();

        for (const item of shown.value) {
            if (item.blur) {
                cacheBlur(layer.value?.getNode().findOne(`#${item.id}`), item);
            }
        }
    },
    { deep: true, immediate: true },
);
const hovering = ref(false);
const videos = useVideos(shown, () => layer.value?.getNode());

// Only a video hears the pointer, so whatever the layer hears is one: a click
// plays it. Listened for on the layer, as the canvas does -- vue-konva can't
// take listeners on a group.
watch(
    () => layer.value?.getNode(),
    (node) => {
        node?.on('click tap', (event) => {
            const id = event.target.getParent()?.id();

            if (id) {
                videos.toggle(id);
            }
        });
        node?.on('mouseover', () => (hovering.value = true));
        node?.on('mouseout', () => (hovering.value = false));
    },
);
const empty = computed(() => shown.value.length === 0);
const attached = computed(() => attachmentsOf(drawn.value));
// Every line's route, worked out together, as on the canvas
const routes = computed(() =>
    connectorRoutes(drawn.value, byId.value, attached.value),
);
const path = (item: Item) =>
    routes.value.get(item.id)?.points ??
    connectorPoints(item, byId.value, attached.value);
// Where lines cross, which hops over which
const hops = computed(() => connectorHops(shown.value, path));
// ...drawn so the line that hops is over the one it hops
const painted = computed(() =>
    planOrder(hopsOnTop(shown.value, hops.value), planStorey.value),
);
</script>

<template>
    <div
        ref="wrapper"
        class="board-view"
        :class="{ 'cursor-pointer': hovering }"
        data-test="board-view"
    >
        <p v-if="empty" class="board-view-empty">Nothing on it yet</p>

        <Stage
            v-else
            :config="{
                width: width || 1,
                height: height || 1,
                scaleX: view.scale,
                scaleY: view.scale,
                x: view.x,
                y: view.y,
            }"
        >
            <Layer ref="layer">
                <PlanUnder />
                <Group
                    v-for="item in painted"
                    :key="item.id"
                    :config="{
                        id: item.id,
                        x: item.x,
                        y: item.y,
                        rotation: item.rotation,
                        opacity: item.opacity ?? 1,
                        ...blending(item),
                        width: item.width,
                        height: item.height,
                        listening: item.kind === 'video',
                    }"
                >
                    <!-- Afresh in another design, as on the canvas (BoardNode) -->
                    <BoardItem
                        :key="item.variant ?? ''"
                        :item="inItsState(item)"
                        :selected="false"
                        :editing="false"
                        :image="imageFor(item)"
                        :video="videos.videoFor(item)"
                        :playing="videos.isPlaying(item.id)"
                        :path="path(item)"
                        :label-at="routes.get(item.id)?.label"
                        :hops="hops.get(item.id)"
                    />
                </Group>
            </Layer>
        </Stage>

        <BoardFormulae v-if="!empty" :items="shown" :camera="camera" />
    </div>
</template>

<style scoped>
.board-view {
    position: relative;
    width: 100%;
    height: 100%;
    overflow: hidden;
    background-color: var(--background);
}

.board-view-empty {
    display: flex;
    height: 100%;
    align-items: center;
    justify-content: center;
    font-size: 0.8125rem;
    color: var(--muted-foreground);
}
</style>
