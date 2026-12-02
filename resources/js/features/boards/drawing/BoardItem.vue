<script setup lang="ts">
import type { PartReading } from '@/features/circuits/simulate';
import { computed } from 'vue';
import { Ellipse, Group, Line, Path, Rect, Star } from 'vue-konva';
import type { Hops } from '@/lib/lineHops';
import { polygonPoints } from '../model/geometry';
import { pressed } from '../model/ink';
import type { Item } from '../model/items';
import { POLYGONS, hasText, isConnector, isPath } from '../model/items';
import { hasHeader, headerSide } from '../model/rows';
import { isSketched } from '../model/sketch';
import { fontReady } from './fonts';
import { SELECTED, useItemLook } from './itemLook';
import ConnectorShape from './kinds/ConnectorShape.vue';
import FrameShape from './kinds/FrameShape.vue';
import InkShape from './kinds/InkShape.vue';
import ItemLabel from './kinds/ItemLabel.vue';
import LibraryShape from './kinds/LibraryShape.vue';
import PictureShape from './kinds/PictureShape.vue';
import SketchShape from './kinds/SketchShape.vue';
import SymbolShape from './kinds/SymbolShape.vue';
import VideoShape from './kinds/VideoShape.vue';
import { fittedHeight } from './labels';
import { paint, strokePaint } from './paint';
import { figureOf } from './sketch';
import { useCad } from '@/features/cad/context';
import PlanShape from '@/features/floorplans/PlanShape.vue';
import { isPlanKind } from '@/features/floorplans/model';

// How one thing on the board is drawn. The canvas decides where it sits and
// what may be done to it; this decides what it looks like. A kind with much
// to it is drawn by a component of its own (drawing/kinds/); the plain
// shapes are drawn here, and every item's words over whatever it is.
const props = defineProps<{
    item: Item;
    selected: boolean;
    // Whether its label is being typed into, and so drawn by the editor
    editing: boolean;
    // A picture's bitmap, once it has decoded
    image?: HTMLImageElement;
    // A video's player, once it has a frame to show, and whether it plays
    video?: HTMLVideoElement;
    playing?: boolean;
    // In a logic circuit: whether this wire, input or lamp is high just now
    level?: 0 | 1 | null;
    // On a display: which of its segments are lit
    lit?: string[];
    // What its circuit was worked out to: under a part, what flows through
    // it and is across it; beside a wire, the voltage it is at
    worked?: string;
    // A part on a breadboard, run: how it glows, turns, conducts
    reading?: PartReading;
    // A connector's path, worked out from what it is pinned to
    path: number[];
    // Where it hops over the lines it crosses, by the run of its path
    hops?: Hops;
    // Where a connector's label goes, clear of the items about it
    labelAt?: { x: number; y: number } | null;
}>();

// On a CAD board (#97) boxes have square corners
const cad = useCad();
const { shown, edge } = useItemLook(props);

// A sticky is drawn as tall as its words, should it be kept shorter -- one
// written before its paper grew to hold them, or sent too short -- so none
// are left out on the board. (Once its font has come, to be measured in.)
const paper = computed(() => {
    const item = props.item;

    if (item.kind !== 'sticky' || !fontReady(item.fontFamily)) {
        return item;
    }

    const height = fittedHeight(item);

    return height === item.height ? item : { ...item, height };
});

/**
 * How much a path is stretched from its own box to the item's, on average:
 * its line is drawn that much thinner, so the line keeps its width.
 */
const pathStretch = computed(() => {
    const item = props.item;

    if (item.kind !== 'path') {
        return 1;
    }

    const across = item.width / Math.max(1, item.viewWidth ?? item.width);
    const down = item.height / Math.max(1, item.viewHeight ?? item.height);

    return Math.max(1e-3, Math.sqrt(Math.abs(across * down)));
});

// Leaning sideways (#208): drawn upright inside a group sheared about its
// middle, so the item's own box -- what is dragged, resized and picked --
// stays as it is. A line between items and a slide don't lean.
const lean = computed(() => {
    const item = props.item;
    const slant = Math.max(-60, Math.min(60, item.slant ?? 0));

    if (!slant || isConnector(item) || item.kind === 'frame') {
        return null;
    }

    const shear = Math.tan((slant * Math.PI) / 180);

    return {
        config: { skewX: -shear, x: (shear * item.height) / 2 },
        upright: { ...item, slant: 0 },
    };
});

// Drawn as by hand: the plain shapes here, the library's in LibraryShape,
// a frame's edge in FrameShape and a connector's line in ConnectorShape
const sketched = computed(() =>
    isSketched(props.item) &&
    !isPath(props.item.kind) &&
    props.item.kind !== 'frame' &&
    props.item.kind !== 'arrow'
        ? figureOf(paper.value)
        : null,
);
</script>

<template>
    <Group v-if="lean" :config="lean.config">
        <BoardItem v-bind="props" :item="lean.upright" />
    </Group>

    <!-- A floor plan's piece: a wall, a door, a room... (features/floorplans) -->
    <PlanShape
        v-else-if="isPlanKind(item.kind)"
        :item="item"
        :selected="selected"
        :editing="editing"
    />

    <FrameShape
        v-else-if="item.kind === 'frame'"
        :item="item"
        :selected="selected"
        :editing="editing"
        :image="image"
    />

    <SketchShape
        v-else-if="sketched"
        :item="item"
        :selected="selected"
        :figure="sketched"
        :stroke="
            item.kind === 'sticky' && !selected ? 'transparent' : undefined
        "
        :line-width="item.kind === 'sticky' ? (selected ? 2 : 0) : undefined"
    />

    <Rect
        v-else-if="item.kind === 'sticky'"
        :config="{
            width: item.width,
            height: paper.height,
            ...paint(item, item.width, paper.height),
            cornerRadius: item.radius ?? 4,
            shadowColor: 'black',
            shadowOpacity: 0.12,
            shadowBlur: 8,
            shadowOffsetY: 3,
            shadowForStrokeEnabled: false,
            stroke: selected ? SELECTED : undefined,
            strokeWidth: selected ? 2 : 0,
        }"
    />

    <Rect
        v-else-if="item.kind === 'rect'"
        :config="{
            width: item.width,
            height: item.height,
            ...paint(item, item.width, item.height),
            ...edge,
            // A CAD board's boxes are square-cornered unless given a radius
            cornerRadius: item.radius ?? (cad ? 0 : 8),
        }"
    />

    <PictureShape
        v-else-if="item.kind === 'image'"
        :item="item"
        :selected="selected"
        :image="image"
    />

    <VideoShape
        v-else-if="item.kind === 'video'"
        :item="item"
        :selected="selected"
        :image="image"
        :video="video"
        :playing="playing"
    />

    <Rect
        v-else-if="item.kind === 'math'"
        :config="{
            width: item.width,
            height: item.height,
            fill: item.fill,
            ...edge,
            cornerRadius: 6,
        }"
    />

    <SymbolShape
        v-else-if="item.kind === 'symbol'"
        :item="item"
        :selected="selected"
        :editing="editing"
        :level="level"
        :lit="lit"
        :worked="worked"
        :reading="reading"
    />

    <LibraryShape
        v-else-if="isPath(item.kind)"
        :item="item"
        :selected="selected"
        :editing="editing"
    />

    <Rect
        v-else-if="item.kind === 'pill'"
        :config="{
            width: item.width,
            height: item.height,
            ...paint(item, item.width, item.height),
            ...edge,
            cornerRadius: Math.min(item.width, item.height) / 2,
        }"
    />

    <Line
        v-else-if="POLYGONS.includes(item.kind)"
        :config="{
            points: polygonPoints(item),
            closed: true,
            ...paint(item, item.width, item.height),
            ...edge,
            lineJoin: 'round',
        }"
    />

    <Star
        v-else-if="item.kind === 'star'"
        :config="{
            x: item.width / 2,
            y: item.height / 2,
            numPoints: 5,
            innerRadius: Math.min(item.width, item.height) / 4,
            outerRadius: Math.min(item.width, item.height) / 2,
            ...paint(
                item,
                item.width,
                item.height,
                -item.width / 2,
                -item.height / 2,
            ),
            ...edge,
        }"
    />

    <Ellipse
        v-else-if="item.kind === 'ellipse'"
        :config="{
            x: item.width / 2,
            y: item.height / 2,
            radiusX: item.width / 2,
            radiusY: item.height / 2,
            ...paint(
                item,
                item.width,
                item.height,
                -item.width / 2,
                -item.height / 2,
            ),
            ...edge,
        }"
    />

    <!-- A vector path: its points scaled from their own box to the item's,
         its line kept the width it was given whatever the scale -->
    <Path
        v-else-if="item.kind === 'path'"
        :config="{
            data: item.d ?? '',
            scaleX: item.width / Math.max(1, item.viewWidth ?? item.width),
            scaleY: item.height / Math.max(1, item.viewHeight ?? item.height),
            ...paint(
                item,
                Math.max(1, item.viewWidth ?? item.width),
                Math.max(1, item.viewHeight ?? item.height),
            ),
            ...edge,
            ...(selected
                ? {}
                : strokePaint(
                      { ...item, stroke: shown(item.stroke) },
                      Math.max(1, item.viewWidth ?? item.width),
                      Math.max(1, item.viewHeight ?? item.height),
                  )),
            // Its line as wide as it was given, in board units: grown and
            // shrunk with the zoom as every other shape's line is, but not
            // with the path's own stretching from its box to the item's.
            // (A CAD sheet's cut lines stay a hairline on screen.)
            ...(cad
                ? {}
                : {
                      strokeWidth: edge.strokeWidth / pathStretch,
                      strokeScaleEnabled: true,
                  }),
            lineCap: 'round',
            lineJoin: 'round',
            hitStrokeWidth:
                Math.max(12, item.lineWidth) / (cad ? 1 : pathStretch),
        }"
    />
    <!-- Pressed by a stylus: as heavy as it was pressed, point by point -->
    <InkShape
        v-else-if="item.kind === 'draw' && pressed(item)"
        :item="item"
        :selected="selected"
        :shown="shown"
    />
    <Line
        v-else-if="item.kind === 'draw'"
        :config="{
            points: item.points,
            stroke: selected ? SELECTED : shown(item.stroke),
            strokeWidth: item.inkWidth ?? 3,
            lineCap: 'round',
            lineJoin: 'round',
            tension: 0.4,
            hitStrokeWidth: 16,
        }"
    />

    <ConnectorShape
        v-else-if="isConnector(item)"
        :item="item"
        :selected="selected"
        :editing="editing"
        :level="level"
        :worked="worked"
        :path="path"
        :hops="hops"
        :label-at="labelAt"
    />

    <!-- A label sits inside every shape except plain text, which is the
         label. Double-click any of them. -->
    <ItemLabel
        v-if="
            !lean &&
            hasText(item) &&
            !isPlanKind(item.kind) &&
            item.kind !== 'frame' &&
            item.kind !== 'math' &&
            item.kind !== 'symbol' &&
            !(hasHeader(item) && headerSide(item) === 'left')
        "
        :item="paper"
        :selected="selected"
        :editing="editing"
    />
</template>
