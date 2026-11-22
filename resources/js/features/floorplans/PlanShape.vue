<script setup lang="ts">
// One piece of a floor plan as the board draws it (#140), inside its item's
// group: a wall from its outline, mitred with the walls it meets; a door or
// a window from the wall it is in; a room's name and area; furniture and a
// stair in their own box. What it is drawn from comes from the plan's
// context (context.ts), worked out once for the whole storey.
import { computed } from 'vue';
import { Arrow, Ellipse, Group, Line, Rect, Text } from 'vue-konva';
import type { Item } from '@/features/boards/model/items';
import { SELECTED } from '@/features/boards/drawing/itemLook';
import { useBoardTheme } from '@/features/boards/drawing/useBoardTheme';
import { usePlan } from './context';
import { drawOpening, drawStair, flat, risersFor } from './drawing';
import { lookOf, ZONE } from './furniture';
import type { FurniturePart, Point, RoomPart, StairPart } from './model';
import {
    areaText,
    fenceStyleOf,
    leftOf,
    pointAlong,
    wallBox,
    wallLength,
} from './model';
import type { WallPart } from './model';

const props = defineProps<{
    item: Item;
    selected: boolean;
    editing: boolean;
}>();

const plan = usePlan();
const theme = useBoardTheme();
const corner = computed<Point>(() => ({ x: props.item.x, y: props.item.y }));

// Cut walls in the board's ink; thin lines a little lighter
const ink = computed(() => (theme.value.dark ? '#d4d4d8' : '#27272a'));
const fine = computed(() => (theme.value.dark ? '#a1a1aa' : '#52525b'));
const paper = computed(() => theme.value.paper);

// ------------------------------------------------------------------- Wall
// Its columns, cast in it: drawn cut as it is, the bump inside showing
const piers = computed(() =>
    props.item.kind === 'wall'
        ? (plan?.shape.value.piers.get(props.item.id) ?? []).map((pier) =>
              flat(pier, corner.value),
          )
        : [],
);

const outline = computed(() => {
    if (props.item.kind !== 'wall') {
        return null;
    }

    const polygon = plan?.shape.value.outlines.get(props.item.id);

    if (polygon) {
        return flat(polygon, corner.value);
    }

    // Before the plan is worked out (or with none about it): its plain box
    const part = props.item.plan as
        | { a: Point; b: Point; thickness: number }
        | undefined;

    if (!part) {
        return null;
    }

    const box = wallBox({ ...part, storey: '' });

    return [0, 0, box.width, 0, box.width, box.height, 0, box.height];
});

// ------------------------------------------------------- Door and window
const opening = computed(() => {
    const kind = props.item.kind;

    if (kind !== 'door' && kind !== 'window' && kind !== 'gate') {
        return null;
    }

    const part = props.item.plan as import('./model').OpeningPart | undefined;
    // A gate is in a fence, drawn as a door of its kind: two leaves, or sliding
    const wall =
        part &&
        (kind === 'gate'
            ? plan?.shape.value.pieces.fences.find(
                  (fence) => fence.id === part.wall,
              )
            : plan?.shape.value.walls.get(part.wall));

    if (!part || !wall) {
        return null;
    }

    const drawn =
        kind === 'gate'
            ? drawOpening(
                  wall.plan,
                  {
                      ...part,
                      style: part.style === 'swing' ? 'double' : 'sliding',
                  },
                  'door',
              )
            : drawOpening(wall.plan, part, kind);

    return {
        gap: flat(drawn.gap, corner.value),
        heavy: drawn.heavy.map((line) => flat(line, corner.value)),
        light: drawn.light.map((line) => flat(line, corner.value)),
    };
});

// ------------------------------------------------------------------ Fence
// Its line, with a post every 2.5 m; a hedge, a band of green
const fence = computed(() => {
    if (props.item.kind !== 'fence') {
        return null;
    }

    const part = props.item.plan as WallPart | undefined;

    if (!part) {
        return null;
    }

    const style = fenceStyleOf(part);
    const total = wallLength(part);
    const bays = Math.max(1, Math.round(total / 250));
    const local = (p: Point) => [p.x - corner.value.x, p.y - corner.value.y];
    // Its body: the centre line, half its thickness either side
    const n = leftOf(part);
    const half = part.thickness / 2;
    const side = (p: Point, k: number) =>
        local({ x: p.x + n.x * half * k, y: p.y + n.y * half * k });

    return {
        hedge: style === 'hedge',
        line: [...local(part.a), ...local(part.b)],
        outline: [
            ...side(part.a, 1),
            ...side(part.b, 1),
            ...side(part.b, -1),
            ...side(part.a, -1),
        ],
        posts: Array.from({ length: bays + 1 }, (_, k) =>
            local(pointAlong(part, (total * k) / bays)),
        ),
    };
});

// ------------------------------------------------------------------- Room
const room = computed(() => {
    if (props.item.kind !== 'room') {
        return null;
    }

    const shape = plan?.shape.value.rooms.find((one) =>
        one.labels.some((label) => label.id === props.item.id),
    );
    const first = shape?.room?.id === props.item.id;

    return {
        name: props.item.text || 'Room',
        // Open to another room, the floor they share is said once, under its first name
        area: shape
            ? first
                ? areaText(shape.area)
                : `open to ${shape.room?.text || 'the next room'}`
            : null,
        part: props.item.plan as RoomPart | undefined,
    };
});

// -------------------------------------------------------------- Furniture
const furniture = computed(() => {
    if (props.item.kind !== 'furniture') {
        return null;
    }

    const part = props.item.plan as FurniturePart | undefined;

    return lookOf(part?.piece ?? '', props.item.width, props.item.height);
});

// A zone: a named area, dashed round, its name in its top corner
const zone = computed(
    () =>
        props.item.kind === 'furniture' &&
        (props.item.plan as FurniturePart | undefined)?.piece === ZONE,
);

// ------------------------------------------------------------------ Stair
const stair = computed(() => {
    if (props.item.kind !== 'stair') {
        return null;
    }

    const part = props.item.plan as StairPart | undefined;
    const storeys = plan?.settings.value.storeys ?? [];
    const here = storeys.find((one) => one.id === part?.storey);
    const rise = here?.height ?? 280;

    return drawStair(
        props.item.width,
        props.item.height,
        risersFor(rise, part?.risers),
        !!part?.reverse,
    );
});

const w = computed(() => props.item.width);
// How wide a room's name may run: past its box, centred on it
const wide = computed(() =>
    Math.max(props.item.width, props.item.fontSize * 14),
);
const h = computed(() => props.item.height);
const thin = {
    strokeScaleEnabled: false,
    lineCap: 'round' as const,
    lineJoin: 'round' as const,
};
</script>

<template>
    <!-- A wall, cut through: filled solid, its edge the same colour so walls
         that meet show no seam -->
    <Group v-if="outline">
        <Line
            :config="{
                points: outline,
                closed: true,
                fill: ink,
                stroke: selected ? SELECTED : ink,
                strokeWidth: selected ? 2 : 0.8,
                strokeScaleEnabled: false,
                lineJoin: 'miter',
            }"
        />
        <Line
            v-for="(pier, index) in piers"
            :key="`p${index}`"
            :config="{
                points: pier,
                closed: true,
                fill: ink,
                stroke: selected ? SELECTED : ink,
                strokeWidth: selected ? 1.5 : 0.8,
                strokeScaleEnabled: false,
            }"
        />
    </Group>

    <!-- A fence: a line with its posts; a hedge, a band of green -->
    <Group v-else-if="fence">
        <Line
            :config="{
                points: fence.outline,
                closed: true,
                fill: fence.hedge
                    ? theme.dark
                        ? 'rgba(111,154,82,0.35)'
                        : '#dfead6'
                    : 'transparent',
                stroke: selected
                    ? SELECTED
                    : fence.hedge
                      ? '#6f9a52'
                      : 'transparent',
                strokeWidth: selected ? 2 : 1,
                strokeScaleEnabled: false,
                hitStrokeWidth: 12,
            }"
        />
        <Line
            v-if="!fence.hedge"
            :config="{
                points: fence.line,
                stroke: selected ? SELECTED : ink,
                strokeWidth: selected ? 2.5 : 1.5,
                hitStrokeWidth: 14,
                ...thin,
            }"
        />
        <Rect
            v-for="(post, index) in fence.hedge ? [] : fence.posts"
            :key="index"
            :config="{
                x: post[0] - 6,
                y: post[1] - 6,
                width: 12,
                height: 12,
                fill: selected ? SELECTED : ink,
                listening: false,
            }"
        />
    </Group>

    <Group v-else-if="opening">
        <Line
            :config="{
                points: opening.gap,
                closed: true,
                fill: paper,
                stroke: paper,
                strokeWidth: 0.5,
            }"
        />
        <Line
            v-for="(line, index) in opening.heavy"
            :key="`h${index}`"
            :config="{
                points: line,
                stroke: selected ? SELECTED : ink,
                strokeWidth: 2,
                hitStrokeWidth: 14,
                ...thin,
            }"
        />
        <Line
            v-for="(line, index) in opening.light"
            :key="`l${index}`"
            :config="{
                points: line,
                stroke: selected ? SELECTED : fine,
                strokeWidth: 1,
                hitStrokeWidth: 10,
                ...thin,
            }"
        />
    </Group>

    <Group v-else-if="room">
        <Rect
            :config="{
                width: w,
                height: h,
                fill: 'transparent',
                stroke: selected ? SELECTED : 'transparent',
                strokeWidth: 1.5,
                strokeScaleEnabled: false,
                dash: [6, 4],
            }"
        />
        <!-- Written across more than its box, so a long name isn't cut -->
        <Text
            v-if="!editing"
            :config="{
                text: room.name,
                x: w / 2 - wide / 2,
                width: wide,
                y: room.area
                    ? h / 2 - item.fontSize * 0.95
                    : h / 2 - item.fontSize / 2,
                align: 'center',
                fontSize: item.fontSize,
                fontStyle: 'bold',
                fontFamily: 'Arial',
                fill: ink,
                // A halo of the board's colour, so it reads over a bed or a sofa
                stroke: paper,
                strokeWidth: 4,
                fillAfterStrokeEnabled: true,
                strokeScaleEnabled: false,
                wrap: 'none',
                ellipsis: true,
            }"
        />
        <Text
            v-if="room.area"
            :config="{
                text: room.area,
                x: w / 2 - wide / 2,
                width: wide,
                y: h / 2 + item.fontSize * 0.1,
                align: 'center',
                fontSize: item.fontSize * 0.75,
                fontFamily: 'Arial',
                fill: fine,
                stroke: paper,
                strokeWidth: 3,
                fillAfterStrokeEnabled: true,
                strokeScaleEnabled: false,
                wrap: 'none',
            }"
        />
    </Group>

    <Group v-else-if="zone">
        <Rect
            :config="{
                width: w,
                height: h,
                fill: 'rgba(99,102,241,0.04)',
                stroke: selected ? SELECTED : '#6366f1',
                strokeWidth: selected ? 2 : 1.2,
                strokeScaleEnabled: false,
                dash: [10, 6],
                // Picked by its edge or its name: what is inside it stays
                // pickable through it
                fillEnabled: false,
                hitStrokeWidth: 14,
            }"
        />
        <Text
            :config="{
                text: item.text || 'Zone',
                x: 6,
                y: 6,
                fontSize: Math.max(14, item.fontSize),
                fontStyle: 'bold',
                fontFamily: 'Arial',
                fill: '#6366f1',
                stroke: paper,
                strokeWidth: 3,
                fillAfterStrokeEnabled: true,
                strokeScaleEnabled: false,
                wrap: 'none',
            }"
        />
    </Group>

    <Group v-else-if="furniture">
        <!-- Picked anywhere in its box, not only on its lines -->
        <Rect :config="{ width: w, height: h, fill: 'transparent' }" />
        <template v-for="(look, index) in furniture" :key="index">
            <Rect
                v-if="'r' in look"
                :config="{
                    x: look.r[0] * w,
                    y: look.r[1] * h,
                    width: look.r[2] * w,
                    height: look.r[3] * h,
                    cornerRadius: look.round ?? 0,
                    fill: look.fill
                        ? fine
                        : index === 0
                          ? paper
                          : 'transparent',
                    stroke: selected ? SELECTED : fine,
                    strokeWidth: 1,
                    ...thin,
                }"
            />
            <Line
                v-else-if="'l' in look"
                :config="{
                    points: [
                        look.l[0] * w,
                        look.l[1] * h,
                        look.l[2] * w,
                        look.l[3] * h,
                    ],
                    stroke: selected ? SELECTED : fine,
                    strokeWidth: 1,
                    ...thin,
                }"
            />
            <Ellipse
                v-else-if="'o' in look"
                :config="{
                    x: (look.o[0] + look.o[2] / 2) * w,
                    y: (look.o[1] + look.o[3] / 2) * h,
                    radiusX: (look.o[2] * w) / 2,
                    radiusY: (look.o[3] * h) / 2,
                    fill: index === 0 ? paper : 'transparent',
                    stroke: selected ? SELECTED : fine,
                    strokeWidth: 1,
                    ...thin,
                }"
            />
        </template>
    </Group>

    <Group v-else-if="stair">
        <Rect
            :config="{
                width: w,
                height: h,
                fill: paper,
                stroke: selected ? SELECTED : ink,
                strokeWidth: 1.5,
                ...thin,
            }"
        />
        <Line
            v-for="(tread, index) in stair.treads"
            :key="index"
            :config="{ points: tread, stroke: fine, strokeWidth: 1, ...thin }"
        />
        <Arrow
            :config="{
                points: stair.arrow,
                stroke: ink,
                fill: ink,
                strokeWidth: 1.2,
                pointerLength: Math.min(16, h * 0.3),
                pointerWidth: Math.min(12, h * 0.25),
                ...thin,
            }"
        />
        <Text
            :config="{
                text: 'UP',
                x: stair.start.x - 14,
                y: stair.start.y + 4,
                fontSize: Math.min(14, h * 0.25),
                fontFamily: 'Arial',
                fill: ink,
            }"
        />
    </Group>
</template>
