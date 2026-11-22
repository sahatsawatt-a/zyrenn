<script setup lang="ts">
// What a floor plan lays over its board while it is drawn on (#140): the ends
// of the walls picked, to drag; a wall's length along it; the wall being
// drawn, with its length (or what is being typed for it) and what it has
// caught on; a room or a stair being dragged out, with its sizes; the door,
// window or piece of furniture about to go down; and the house's overall
// sizes outside it. Text and handles stay the same size on screen at any zoom.
import { computed } from 'vue';
import { Circle, Group, Line, Rect, Text } from 'vue-konva';
import { SELECTED } from '@/features/boards/drawing/itemLook';
import type { PlanContext } from './context';
import { drawOpening, flat } from './drawing';
import { wallOutlines } from './geometry';
import type { Point, Wall, WallPart } from './model';
import { along, leftOf, lengthText, wallLength } from './model';
import type { TypeItem } from './roomTypes';
import type { PlanPreview } from './usePlanEditing';
import { WALL_END } from './usePlanEditing';

const props = defineProps<{
    plan: PlanContext;
    preview: PlanPreview;
    handles: { wall: string; end: 'a' | 'b'; at: Point }[];
    lengths: { id: string; wall: WallPart }[];
    scale: number;
    /** The house's overall sizes drawn outside it. */
    dimensions: boolean;
    /** Whether its handles can be dragged: not for someone only looking. */
    editable: boolean;
    /** Someone walking through the house in 3D: where, and facing which way. */
    walker?: { x: number; y: number; heading: number } | null;
    /** A room type about to go down (#187): its pieces where they would go. */
    ghost?: {
        items: TypeItem[];
        at: Point;
        width: number;
        height: number;
    } | null;
}>();

const px = (pixels: number) => pixels / props.scale;
const DRAWN = '#2563eb';

/** A label for a length, set off a wall's side, turned along it, kept upright. */
function label(a: Point, b: Point, offset: number, text: string) {
    const d = along({ a, b, storey: '', thickness: 0 });
    const n = leftOf({ a, b, storey: '', thickness: 0 });
    let angle = (Math.atan2(d.y, d.x) * 180) / Math.PI;

    if (angle > 90 || angle < -90) {
        angle += 180;
    }

    const middle = {
        x: (a.x + b.x) / 2 + n.x * offset,
        y: (a.y + b.y) / 2 + n.y * offset,
    };
    const size = px(12);
    const width = size * text.length * 0.62 + px(8);

    return {
        x: middle.x,
        y: middle.y,
        rotation: angle,
        offsetX: width / 2,
        offsetY: size * 0.7,
        width,
        text,
        fontSize: size,
        padding: px(2),
    };
}

// A room type about to go down: its walls' outlines, its pieces' boxes, its
// names, and how big it is over its top
const ghostDrawn = computed(() => {
    const ghost = props.ghost;

    if (!ghost) {
        return null;
    }

    const walls = ghost.items
        .filter((item) => item.kind === 'wall')
        .map((item) => ({
            ...item,
            plan: { ...(item.plan as unknown as WallPart), storey: '' },
        })) as unknown as Wall[];

    return {
        walls: [...wallOutlines(walls).values()].map((outline) =>
            flat(outline),
        ),
        boxes: ghost.items
            .filter(
                (item) => item.kind === 'furniture' || item.kind === 'stair',
            )
            .map((item) => ({
                x: item.x,
                y: item.y,
                width: item.width,
                height: item.height,
                rotation: item.rotation,
            })),
        names: ghost.items
            .filter((item) => item.kind === 'room')
            // Written across the room, on one line whatever the zoom
            .map((item) => ({
                x: item.x + item.width / 2 - ghost.width / 2,
                y: item.y + item.height / 2 - px(8),
                width: ghost.width,
                text: item.text,
                wrap: 'none',
                ellipsis: true,
            })),
        size: label(
            { x: ghost.at.x, y: ghost.at.y },
            { x: ghost.at.x + ghost.width, y: ghost.at.y },
            px(16),
            `${lengthText(ghost.width)} × ${lengthText(ghost.height)}`,
        ),
    };
});

// The wall being drawn, from the last corner to the pointer
const drawing = computed(() => {
    const chain = props.preview.chain;
    const last = chain[chain.length - 1];
    const cursor = props.preview.cursor;

    if (!last || !cursor) {
        return null;
    }

    const wall: Wall = {
        id: 'drawing',
        kind: 'wall',
        x: 0,
        y: 0,
        width: 0,
        height: 0,
        rotation: 0,
        text: '',
        plan: {
            storey: '',
            a: last,
            b: cursor,
            thickness: props.preview.thickness,
        },
    };
    const outline = wallOutlines([wall]).get('drawing');
    const typed = props.preview.typed;

    return {
        outline: outline ? flat(outline) : [],
        label: label(
            last,
            cursor,
            props.preview.thickness / 2 + px(14),
            typed ? `${typed}▏` : lengthText(wallLength(wall.plan)),
        ),
    };
});

const box = computed(() => {
    const b = props.preview.box;

    if (!b) {
        return null;
    }

    const x = Math.min(b.a.x, b.b.x);
    const y = Math.min(b.a.y, b.b.y);
    const width = Math.abs(b.a.x - b.b.x);
    const height = Math.abs(b.a.y - b.b.y);

    return {
        x,
        y,
        width,
        height,
        across: label({ x, y }, { x: x + width, y }, px(14), lengthText(width)),
        down: label({ x, y: y + height }, { x, y }, px(14), lengthText(height)),
    };
});

const opening = computed(() => {
    const o = props.preview.opening;

    if (!o) {
        return null;
    }

    // A gate drawn as a door of its kind: two leaves, or sliding
    const drawn =
        o.kind === 'gate'
            ? drawOpening(
                  o.wall,
                  {
                      ...o.part,
                      style:
                          (o.part.style as string) === 'swing'
                              ? 'double'
                              : 'sliding',
                  },
                  'door',
              )
            : drawOpening(o.wall, o.part, o.kind);

    return {
        lines: [...drawn.heavy, ...drawn.light].map((line) => flat(line)),
        gap: flat(drawn.gap),
    };
});

const lengthLabels = computed(() =>
    props.lengths.map(({ id, wall }) => ({
        id,
        ...label(
            wall.a,
            wall.b,
            wall.thickness / 2 + px(14),
            lengthText(wallLength(wall)),
        ),
    })),
);

// The house's overall sizes: across the top and down the left, outside it
const overall = computed(() => {
    const outline = props.plan.shape.value.footprint.flat();

    if (!props.dimensions || outline.length < 3) {
        return null;
    }

    const xs = outline.map((p) => p.x);
    const ys = outline.map((p) => p.y);
    const left = Math.min(...xs);
    const right = Math.max(...xs);
    const top = Math.min(...ys);
    const bottom = Math.max(...ys);
    const gap = Math.max(px(28), 60);
    const tick = px(6);
    const lineTop = top - gap;
    const lineLeft = left - gap;

    return {
        lines: [
            [left, lineTop, right, lineTop],
            [left, lineTop - tick, left, lineTop + tick],
            [right, lineTop - tick, right, lineTop + tick],
            [left, top - px(4), left, lineTop - tick],
            [right, top - px(4), right, lineTop - tick],
            [lineLeft, top, lineLeft, bottom],
            [lineLeft - tick, top, lineLeft + tick, top],
            [lineLeft - tick, bottom, lineLeft + tick, bottom],
            [left - px(4), top, lineLeft - tick, top],
            [left - px(4), bottom, lineLeft - tick, bottom],
        ],
        across: label(
            { x: left, y: lineTop },
            { x: right, y: lineTop },
            px(10),
            lengthText(right - left),
        ),
        down: label(
            { x: lineLeft, y: bottom },
            { x: lineLeft, y: top },
            px(10),
            lengthText(bottom - top),
        ),
    };
});

const snapMark = computed(() => {
    const snap = props.preview.snap;

    return snap && snap.snap !== 'grid' && snap.snap !== 'none' ? snap : null;
});
</script>

<template>
    <Group>
        <!-- The house's overall sizes -->
        <Group v-if="overall" :config="{ listening: false }">
            <Line
                v-for="(line, index) in overall.lines"
                :key="index"
                :config="{
                    points: line,
                    stroke: '#71717a',
                    strokeWidth: 1,
                    strokeScaleEnabled: false,
                }"
            />
            <Text
                :config="{
                    ...overall.across,
                    fill: '#52525b',
                    align: 'center',
                }"
            />
            <Text
                :config="{ ...overall.down, fill: '#52525b', align: 'center' }"
            />
        </Group>

        <!-- Each wall picked: its length along it -->
        <Group :config="{ listening: false }">
            <template v-for="one in lengthLabels" :key="one.id">
                <Rect
                    :config="{
                        x: one.x,
                        y: one.y,
                        rotation: one.rotation,
                        offsetX: one.offsetX,
                        offsetY: one.offsetY,
                        width: one.width,
                        height: one.fontSize + one.padding * 2,
                        fill: '#ffffff',
                        cornerRadius: px(3),
                        opacity: 0.9,
                    }"
                />
                <Text :config="{ ...one, fill: SELECTED, align: 'center' }" />
            </template>
        </Group>

        <!-- The wall being drawn -->
        <Group v-if="drawing" :config="{ listening: false }">
            <Line
                :config="{
                    points: drawing.outline,
                    closed: true,
                    fill: 'rgba(37, 99, 235, 0.25)',
                    stroke: DRAWN,
                    strokeWidth: 1,
                    strokeScaleEnabled: false,
                }"
            />
            <Rect
                :config="{
                    x: drawing.label.x,
                    y: drawing.label.y,
                    rotation: drawing.label.rotation,
                    offsetX: drawing.label.offsetX,
                    offsetY: drawing.label.offsetY,
                    width: drawing.label.width,
                    height: drawing.label.fontSize + drawing.label.padding * 2,
                    fill: preview.typed ? DRAWN : '#ffffff',
                    cornerRadius: px(3),
                }"
            />
            <Text
                :config="{
                    ...drawing.label,
                    fill: preview.typed ? '#ffffff' : DRAWN,
                    align: 'center',
                }"
            />
        </Group>

        <!-- The first corner of a run, to close it on -->
        <Circle
            v-if="preview.chain.length > 1"
            :config="{
                x: preview.chain[0].x,
                y: preview.chain[0].y,
                radius: px(6),
                stroke: DRAWN,
                strokeWidth: 1.5,
                strokeScaleEnabled: false,
                listening: false,
            }"
        />

        <!-- A room or a stair being dragged out -->
        <Group v-if="box" :config="{ listening: false }">
            <Rect
                :config="{
                    x: box.x,
                    y: box.y,
                    width: box.width,
                    height: box.height,
                    fill: 'rgba(37, 99, 235, 0.08)',
                    stroke: DRAWN,
                    strokeWidth: 1.5,
                    strokeScaleEnabled: false,
                    dash: [8, 4],
                }"
            />
            <Text :config="{ ...box.across, fill: DRAWN, align: 'center' }" />
            <Text :config="{ ...box.down, fill: DRAWN, align: 'center' }" />
        </Group>

        <!-- A door or a window about to go on a wall -->
        <Group v-if="opening" :config="{ listening: false, opacity: 0.85 }">
            <Line
                :config="{
                    points: opening.gap,
                    closed: true,
                    fill: 'rgba(37, 99, 235, 0.15)',
                }"
            />
            <Line
                v-for="(line, index) in opening.lines"
                :key="index"
                :config="{
                    points: line,
                    stroke: DRAWN,
                    strokeWidth: 1.5,
                    strokeScaleEnabled: false,
                }"
            />
        </Group>

        <!-- A room type about to go down -->
        <Group v-if="ghostDrawn" :config="{ listening: false, opacity: 0.8 }">
            <Line
                v-for="(points, index) in ghostDrawn.walls"
                :key="`w${index}`"
                :config="{
                    points,
                    closed: true,
                    fill: 'rgba(37, 99, 235, 0.25)',
                    stroke: DRAWN,
                    strokeWidth: 1,
                    strokeScaleEnabled: false,
                }"
            />
            <Rect
                v-for="(box, index) in ghostDrawn.boxes"
                :key="`b${index}`"
                :config="{
                    ...box,
                    stroke: DRAWN,
                    strokeWidth: 1,
                    strokeScaleEnabled: false,
                    dash: [4, 3],
                }"
            />
            <Text
                v-for="(name, index) in ghostDrawn.names"
                :key="`n${index}`"
                :config="{
                    ...name,
                    align: 'center',
                    fontSize: px(14),
                    fontStyle: 'bold',
                    fill: DRAWN,
                }"
            />
            <Text
                :config="{ ...ghostDrawn.size, fill: DRAWN, align: 'center' }"
            />
        </Group>

        <!-- A piece of furniture about to go down -->
        <Rect
            v-if="preview.piece"
            :config="{
                ...preview.piece,
                stroke: DRAWN,
                strokeWidth: 1.5,
                strokeScaleEnabled: false,
                dash: [6, 4],
                listening: false,
            }"
        />

        <!-- What the pointer has caught on: a wall's end, a wall, an angle -->
        <Circle
            v-if="snapMark"
            :config="{
                x: snapMark.point.x,
                y: snapMark.point.y,
                radius: px(snapMark.snap === 'end' ? 6 : 4),
                fill:
                    snapMark.snap === 'end'
                        ? '#f97316'
                        : snapMark.snap === 'wall'
                          ? '#22c55e'
                          : DRAWN,
                listening: false,
            }"
        />

        <!-- Where the walk through the house in 3D has got to -->
        <Group
            v-if="walker"
            :config="{
                name: 'plan-walker',
                x: walker.x,
                y: walker.y,
                rotation: walker.heading,
                listening: false,
            }"
        >
            <Line
                :config="{
                    points: [0, 0, -px(14), -px(30), px(14), -px(30)],
                    closed: true,
                    fill: 'rgba(249, 115, 22, 0.35)',
                }"
            />
            <Circle
                :config="{
                    radius: px(7),
                    fill: '#f97316',
                    stroke: '#ffffff',
                    strokeWidth: 2,
                    strokeScaleEnabled: false,
                }"
            />
        </Group>

        <!-- What is drawn wrong, ringed where it is -->
        <Group
            v-for="(mistake, index) in plan.mistakes.value"
            :key="`m${index}`"
            :config="{
                name: 'plan-mistake',
                x: mistake.at.x,
                y: mistake.at.y,
                listening: false,
            }"
        >
            <Circle
                :config="{
                    radius: px(16),
                    stroke: '#dc2626',
                    strokeWidth: 2.5,
                    strokeScaleEnabled: false,
                    dash: [5, 3],
                    fill: 'rgba(220, 38, 38, 0.08)',
                }"
            />
            <Circle
                :config="{
                    x: px(14),
                    y: -px(14),
                    radius: px(8),
                    fill: '#dc2626',
                    stroke: '#ffffff',
                    strokeWidth: 1.5,
                    strokeScaleEnabled: false,
                }"
            />
            <Text
                :config="{
                    x: px(14) - px(8),
                    y: -px(14) - px(6),
                    width: px(16),
                    align: 'center',
                    text: '!',
                    fontSize: px(12),
                    fontStyle: 'bold',
                    fill: '#ffffff',
                }"
            />
        </Group>

        <!-- The ends of the walls picked, to drag -->
        <template v-if="editable">
            <Circle
                v-for="handle in handles"
                :key="`${handle.wall}${handle.end}`"
                :config="{
                    name: WALL_END,
                    wall: handle.wall,
                    end: handle.end,
                    x: handle.at.x,
                    y: handle.at.y,
                    radius: px(7),
                    fill: '#ffffff',
                    stroke: SELECTED,
                    strokeWidth: 2,
                    strokeScaleEnabled: false,
                    hitStrokeWidth: 12,
                }"
            />
        </template>
    </Group>
</template>
