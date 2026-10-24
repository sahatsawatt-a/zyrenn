<script setup lang="ts">
import type Konva from 'konva';
import { computed } from 'vue';
import { Circle, Group, Line, Rect, Shape } from 'vue-konva';
import type { ArtFill, ArtPiece, SlideArt } from '../../deck/deck';

// What a designed theme draws on a slide under what is put on it -- its
// background, and the art of its kind of slide's master: boxes, circles,
// traces, a grid, dots -- in a 960 x 540 frame's units, scaled to the
// slide and kept inside it. Nothing here is the slide's: changing the theme
// changes it all at once (deck/deck.ts, artOf).
const props = defineProps<{
    art: SlideArt;
    width: number;
    height: number;
    radius?: number;
}>();

const W = 960;
const H = 540;

/** Where a straight blend at an angle (0 up, 90 right) begins and ends, across a box. */
const blend = (fill: Exclude<ArtFill, string>, w: number, h: number) => {
    const turn = ((fill.angle ?? 180) * Math.PI) / 180;
    const [dx, dy] = [Math.sin(turn), -Math.cos(turn)];
    const reach = Math.abs((w / 2) * dx) + Math.abs((h / 2) * dy);

    return {
        fillLinearGradientStartPoint: {
            x: w / 2 - dx * reach,
            y: h / 2 - dy * reach,
        },
        fillLinearGradientEndPoint: {
            x: w / 2 + dx * reach,
            y: h / 2 + dy * reach,
        },
        fillLinearGradientColorStops: [0, fill.from, 1, fill.to],
    };
};

const filled = (fill: ArtFill | undefined, w: number, h: number) =>
    fill === undefined
        ? {}
        : typeof fill === 'string'
          ? { fill }
          : blend(fill, w, h);

const clip = computed(() => ({
    name: 'slide-art',
    clipFunc: (context: Konva.Context) => {
        const r = props.radius ?? 0;

        context.beginPath();

        if (r > 0 && 'roundRect' in context._context) {
            context._context.roundRect(0, 0, props.width, props.height, r);
        } else {
            context.rect(0, 0, props.width, props.height);
        }
    },
    listening: false,
}));

// A grid or dots: one shape drawing them all, a line or a dot at a time
const pattern = (piece: ArtPiece) => ({
    listening: false,
    opacity: piece.opacity ?? 1,
    sceneFunc: (context: Konva.Context, shape: Konva.Shape) => {
        context.beginPath();

        if (piece.grid) {
            for (let x = piece.grid; x < W; x += piece.grid) {
                context.moveTo(x, 0);
                context.lineTo(x, H);
            }

            for (let y = piece.grid; y < H; y += piece.grid) {
                context.moveTo(0, y);
                context.lineTo(W, y);
            }

            context.strokeShape(shape);

            return;
        }

        const [ax, ay, aw, ah] = piece.area ?? [0, 0, W, H];
        const step = piece.dots ?? 16;
        const r = piece.r ?? 1.5;

        for (let x = ax + step / 2; x < ax + aw; x += step) {
            for (let y = ay + step / 2; y < ay + ah; y += step) {
                context.moveTo(x + r, y);
                context.arc(x, y, r, 0, Math.PI * 2);
            }
        }

        context.fillShape(shape);
    },
    stroke: piece.grid ? piece.stroke : undefined,
    strokeWidth: piece.width ?? 1,
    fill: piece.grid ? undefined : (piece.fill as string | undefined),
});

// A trace's pads: a dot at each end, as a circuit board has
const pads = (piece: ArtPiece) => {
    const points = piece.line ?? [];

    return points.length >= 4
        ? [
              [points[0], points[1]],
              [points[points.length - 2], points[points.length - 1]],
          ]
        : [];
};
</script>

<template>
    <Group :config="clip">
        <Group :config="{ scaleX: width / W, scaleY: height / H }">
            <Rect
                v-if="art.background"
                :config="{
                    width: W,
                    height: H,
                    ...filled(art.background, W, H),
                    listening: false,
                }"
            />
            <template v-for="(piece, at) in art.pieces" :key="at">
                <Rect
                    v-if="piece.rect"
                    :config="{
                        x: piece.rect[0],
                        y: piece.rect[1],
                        width: piece.rect[2],
                        height: piece.rect[3],
                        ...filled(piece.fill, piece.rect[2], piece.rect[3]),
                        stroke: piece.stroke,
                        strokeWidth: piece.stroke ? (piece.width ?? 1) : 0,
                        cornerRadius: piece.radius ?? 0,
                        opacity: piece.opacity ?? 1,
                        listening: false,
                    }"
                />
                <Circle
                    v-else-if="piece.circle"
                    :config="{
                        x: piece.circle[0],
                        y: piece.circle[1],
                        radius: piece.circle[2],
                        ...(typeof piece.fill === 'string'
                            ? { fill: piece.fill }
                            : {}),
                        stroke: piece.stroke,
                        strokeWidth: piece.stroke ? (piece.width ?? 1) : 0,
                        opacity: piece.opacity ?? 1,
                        listening: false,
                    }"
                />
                <template v-else-if="piece.line">
                    <Line
                        :config="{
                            points: piece.line,
                            stroke: piece.stroke,
                            strokeWidth: piece.width ?? 1,
                            lineCap: 'round',
                            lineJoin: 'round',
                            opacity: piece.opacity ?? 1,
                            listening: false,
                        }"
                    />
                    <template v-if="piece.pads">
                        <Circle
                            v-for="([x, y], end) in pads(piece)"
                            :key="end"
                            :config="{
                                x,
                                y,
                                radius: (piece.width ?? 1) * 2.4,
                                fill: piece.stroke,
                                opacity: piece.opacity ?? 1,
                                listening: false,
                            }"
                        />
                    </template>
                </template>
                <Shape
                    v-else-if="piece.grid || piece.dots"
                    :config="pattern(piece)"
                />
            </template>
        </Group>
    </Group>
</template>
