<script setup lang="ts">
import { computed, useId } from 'vue';
import type { ArtFill, ArtPiece, Deck, SlideKind } from './deck';
import { artOf, kindLook } from './deck';
import { FONT_FAMILIES } from '../model/items';

// A design's slide in small, for its gallery: its kind's background and art
// (as SlideArt draws them on a board), and a title and a few lines in its
// typefaces and colours where the slide's own words would go.
const props = defineProps<{ deck: Deck; kind: SlideKind }>();

const W = 960;
const H = 540;

const id = useId();
const look = computed(() => kindLook(props.deck, props.kind));
const art = computed(() => artOf(props.deck, props.kind));

// Each blend a gradient of its own, by where it is in the list
const blends = computed(() => {
    const out: {
        id: string;
        fill: Exclude<ArtFill, string>;
        box: [number, number, number, number];
    }[] = [];
    const add = (
        fill: ArtFill | null | undefined,
        box: [number, number, number, number],
    ) => {
        if (fill && typeof fill !== 'string') {
            out.push({ id: `${id}-${out.length}`, fill, box });
        }
    };

    add(art.value?.background, [0, 0, W, H]);
    art.value?.pieces.forEach((piece) =>
        add(piece.rect ? piece.fill : undefined, piece.rect ?? [0, 0, W, H]),
    );

    return out;
});

/** Where a blend at an angle (0 up, 90 right) begins and ends, across its box. */
const ends = (fill: Exclude<ArtFill, string>, [x, y, w, h]: number[]) => {
    const turn = ((fill.angle ?? 180) * Math.PI) / 180;
    const [dx, dy] = [Math.sin(turn), -Math.cos(turn)];
    const reach = Math.abs((w / 2) * dx) + Math.abs((h / 2) * dy);

    return {
        x1: x + w / 2 - dx * reach,
        y1: y + h / 2 - dy * reach,
        x2: x + w / 2 + dx * reach,
        y2: y + h / 2 + dy * reach,
    };
};

const paint = (fill: ArtFill | null | undefined) => {
    if (!fill) {
        return 'none';
    }

    if (typeof fill === 'string') {
        return fill;
    }

    const blend = blends.value.find((one) => one.fill === fill);

    return blend ? `url(#${blend.id})` : fill.from;
};

/** A grid's lines, or dots over an area, as one path. */
const pattern = (piece: ArtPiece) => {
    if (piece.grid) {
        const lines: string[] = [];

        for (let x = piece.grid; x < W; x += piece.grid) {
            lines.push(`M${x} 0V${H}`);
        }

        for (let y = piece.grid; y < H; y += piece.grid) {
            lines.push(`M0 ${y}H${W}`);
        }

        return lines.join('');
    }

    const [ax, ay, aw, ah] = piece.area ?? [0, 0, W, H];
    const step = piece.dots ?? 16;
    const r = piece.r ?? 1.5;
    const dots: string[] = [];

    for (let x = ax + step / 2; x < ax + aw; x += step) {
        for (let y = ay + step / 2; y < ay + ah; y += step) {
            dots.push(
                `M${x - r} ${y}a${r} ${r} 0 1 0 ${r * 2} 0a${r} ${r} 0 1 0 ${-r * 2} 0`,
            );
        }
    }

    return dots.join('');
};

const pads = (line: number[]) =>
    line.length >= 4
        ? [
              [line[0], line[1]],
              [line[line.length - 2], line[line.length - 1]],
          ]
        : [];

const heading = computed(() => FONT_FAMILIES[look.value.headingFont]);
const body = computed(() => FONT_FAMILIES[look.value.font]);
</script>

<template>
    <svg
        :viewBox="`0 0 ${W} ${H}`"
        class="block h-auto w-full"
        role="img"
        :aria-label="`${look.label}: a ${kind} slide`"
    >
        <defs>
            <linearGradient
                v-for="blend in blends"
                :id="blend.id"
                :key="blend.id"
                gradientUnits="userSpaceOnUse"
                v-bind="ends(blend.fill, blend.box)"
            >
                <stop offset="0" :stop-color="blend.fill.from" />
                <stop offset="1" :stop-color="blend.fill.to" />
            </linearGradient>
        </defs>

        <rect :width="W" :height="H" :fill="look.background" />
        <rect
            v-if="art?.background"
            :width="W"
            :height="H"
            :fill="paint(art.background)"
        />
        <template v-for="(piece, at) in art?.pieces ?? []" :key="at">
            <rect
                v-if="piece.rect"
                :x="piece.rect[0]"
                :y="piece.rect[1]"
                :width="piece.rect[2]"
                :height="piece.rect[3]"
                :rx="piece.radius ?? 0"
                :fill="paint(piece.fill)"
                :stroke="piece.stroke ?? 'none'"
                :stroke-width="piece.width ?? 1"
                :opacity="piece.opacity ?? 1"
            />
            <circle
                v-else-if="piece.circle"
                :cx="piece.circle[0]"
                :cy="piece.circle[1]"
                :r="piece.circle[2]"
                :fill="typeof piece.fill === 'string' ? piece.fill : 'none'"
                :stroke="piece.stroke ?? 'none'"
                :stroke-width="piece.width ?? 1"
                :opacity="piece.opacity ?? 1"
            />
            <g v-else-if="piece.line" :opacity="piece.opacity ?? 1">
                <polyline
                    :points="piece.line.join(' ')"
                    fill="none"
                    :stroke="piece.stroke"
                    :stroke-width="piece.width ?? 1"
                    stroke-linecap="round"
                    stroke-linejoin="round"
                />
                <template v-if="piece.pads">
                    <circle
                        v-for="([x, y], end) in pads(piece.line)"
                        :key="end"
                        :cx="x"
                        :cy="y"
                        :r="(piece.width ?? 1) * 2.4"
                        :fill="piece.stroke"
                    />
                </template>
            </g>
            <path
                v-else-if="piece.grid || piece.dots"
                :d="pattern(piece)"
                :fill="piece.grid ? 'none' : (piece.fill as string)"
                :stroke="piece.grid ? piece.stroke : 'none'"
                :stroke-width="piece.width ?? 1"
                :opacity="piece.opacity ?? 1"
            />
        </template>

        <!-- Where the slide's own words go: as a title slide has them... -->
        <g v-if="kind !== 'content'">
            <text
                x="56"
                y="196"
                :fill="look.accent"
                :font-family="body"
                font-size="22"
                font-weight="600"
                letter-spacing="4"
            >
                {{ kind === 'title' ? 'LESSON 01' : 'PART TWO' }}
            </text>
            <text
                x="56"
                y="290"
                :fill="look.ink"
                :font-family="heading"
                font-size="76"
                font-weight="700"
            >
                {{ kind === 'title' ? 'Presentation' : 'Section' }}
            </text>
            <text
                v-if="kind === 'title'"
                x="56"
                y="360"
                :fill="look.muted"
                :font-family="body"
                font-size="34"
            >
                A subtitle under it
            </text>
        </g>
        <!-- ...or any other slide: a heading, a few lines and a box -->
        <g v-else>
            <text
                x="56"
                y="104"
                :fill="look.ink"
                :font-family="heading"
                font-size="56"
                font-weight="700"
            >
                Slide title
            </text>
            <rect
                v-for="row in 3"
                :key="row"
                x="56"
                :y="150 + row * 54"
                :width="row === 3 ? 260 : 360"
                height="18"
                rx="9"
                :fill="look.ink"
                opacity="0.28"
            />
            <rect
                x="500"
                y="180"
                width="380"
                height="220"
                rx="14"
                :fill="look.accent"
                opacity="0.16"
                :stroke="look.accent"
                stroke-width="3"
            />
        </g>
    </svg>
</template>
