<script setup lang="ts">
import type Konva from 'konva';
import { useRafFn } from '@vueuse/core';
import { computed, ref, watch } from 'vue';
import {
    Circle,
    Ellipse,
    Image as KonvaImage,
    Line,
    Path,
    Rect,
    Shape,
} from 'vue-konva';
import { artImage, artTick } from '@/features/circuits/artImages';
import { filamentColour } from '@/features/circuits/bulbs';
import { ledColour } from '@/features/circuits/parts';
import type { PartReading } from '@/features/circuits/simulate';
import {
    LABEL_LINE,
    LABEL_SIZE,
    inItem,
    pinTexts,
    symbolLabels,
    symbolOf,
    wordsOf,
} from '../../circuit/symbols';
import { WARNED } from '../../circuit/values';
import type { Item } from '../../model/items';
import { LIVE, OVER, SELECTED, WORKED, useItemLook } from '../itemLook';
import { INK } from '../labels';

// A part of a circuit: the library's drawing of it, fitted to the box, lit
// where its logic is high, with its name and value beside it.
const props = defineProps<{
    item: Item;
    selected: boolean;
    editing: boolean;
    // In a logic circuit: whether this input or lamp is high just now
    level?: 0 | 1 | null;
    // On a display: which of its segments are lit
    lit?: string[];
    // What flows through it and is across it, once worked out
    worked?: string;
    // On a breadboard, run: how it glows, turns, conducts
    reading?: PartReading;
}>();

const { shown } = useItemLook(props);

// A motor turning: the fan on its shaft goes round, once a second at full
// speed, only while it does. No faster: a blade moving near a third of a
// turn between frames looks to stutter, or to go backwards
const shaft = ref(0);
const turning = useRafFn(
    ({ delta }) => {
        shaft.value =
            (shaft.value + (props.reading?.speed ?? 0) * delta * 0.18) % 360;
    },
    { immediate: false },
);
watch(
    () => Math.abs(props.reading?.speed ?? 0) > 0.02,
    (moving) => (moving ? turning.resume() : turning.pause()),
    { immediate: true },
);

// A servo's arm: swung to its angle at a servo's own pace, about a sixth
// of a turn in a tenth of a second, rather than jumping there
const arm = ref(props.reading?.angle ?? 90);
const swinging = useRafFn(
    ({ delta }) => {
        const goal = props.reading?.angle;

        if (goal === undefined || Math.abs(goal - arm.value) < 0.5) {
            swinging.pause();

            return;
        }

        const step = Math.min(Math.abs(goal - arm.value), delta * 0.6);

        arm.value += Math.sign(goal - arm.value) * step;
    },
    { immediate: false },
);
watch(
    () => props.reading?.angle,
    (goal) => goal !== undefined && swinging.resume(),
    { immediate: true },
);

// An LED's epoxy as its picture draws it (parts.ts), on a 60 by 60 box: its
// dome on its body, then its rim -- and the chip the light comes from
const LED_EPOXY =
    'M10.5,42 L10.5,22 A19.5,19.5 0 0 1 49.5,22 L49.5,42 Z M7,42 L50,42 L50,48 L7,48 Z';
const LED_CHIP = { x: 36.5, y: 22 };

const ledGlow = computed(() =>
    symbolOf(props.item.symbol)?.sim === 'led' ? (props.reading?.glow ?? 0) : 0,
);
// How bright it looks: an eye sees an LED's light about as the square root
// of its current, so a tenth of a milliamp is dim and fading is seen
const ledSeen = computed(() => Math.sqrt(ledGlow.value));

/** A colour \`#rrggbb\` mixed toward another, so far (0 to 1). */
const mixed = (from: string, to: string, far: number) => {
    const [a, b] = [from, to].map((hex) =>
        [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16)),
    );

    return `#${a
        .map((each, at) =>
            Math.round(each + (b[at] - each) * far)
                .toString(16)
                .padStart(2, '0'),
        )
        .join('')}`;
};
/** A colour \`#rrggbb\` let through so much (0 to 1). */
const faint = (hex: string, alpha: number) =>
    `rgba(${[1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16)).join(',')},${alpha})`;

// A bulb's glass and the coil of its filament as its picture draws them
// (resources/parts/bb_bulb), on a 60 by 80 box
const BULB_GLASS = 'M24,41 L24,36.8 A16,16 0 1 1 36,36.8 L36,41 Z';
const BULB_COIL = [
    25, 24.5, 26, 22.8, 27, 26, 28, 22.8, 29, 26, 30, 22.8, 31, 26, 32, 22.8,
    33, 26, 34, 22.8, 35, 24.5,
];
const BULB_FILAMENT = { x: 30, y: 24.4 };

// Lit, a bulb's filament is as hot as the volts across it make it -- dull
// red, orange, then a warm white (bulbs.ts) -- lighting its glass from inside
// and casting a warm pool round it; an eye sees its light about as the
// square root of it, a little more over its volts
const bulbLight = computed(() => {
    const glow =
        symbolOf(props.item.symbol)?.sim === 'lamp'
            ? (props.reading?.glow ?? 0)
            : 0;

    if (glow <= 0.002) {
        return null;
    }

    const heat = glow ** (1 / 3.4);
    const colour = filamentColour(heat);

    return {
        seen: Math.min(1.25, Math.sqrt(glow)),
        colour,
        white: mixed(colour, '#ffffff', 0.7),
        // What it casts: a filament's light is warm however hot it runs --
        // amber from a dull one, a warm yellow from one lit -- and white
        // would not show on a white bench
        warm: mixed('#ff9a2e', '#ffd36b', Math.min(1, heat)),
    };
});

// Broken on the bench (simulate.ts withBroken): an LED scorched dark from its
// chip, a bulb's filament snapped, anything else charred where it got
// hottest, smoke curling off it
const broken = computed(() => !!props.item.broken?.includes('part'));
const scorched = computed(
    () =>
        broken.value &&
        !['led', 'lamp'].includes(symbolOf(props.item.symbol)?.sim ?? ''),
);

// The moment it goes: a flash, bright and gone in half a second
const flash = ref(0);
const flashing = useRafFn(
    ({ delta }) => {
        flash.value = Math.max(0, flash.value - delta / 500);

        if (!flash.value) {
            flashing.pause();
        }
    },
    { immediate: false },
);
watch(broken, (now, was) => {
    if (now && !was) {
        flash.value = 1;
        flashing.resume();
    }
});

// Lit, an LED is its colour through and through: washed to white at its
// chip, brightest again under the top of its dome where the lens gathers the
// light, and casting a pool of its colour on the board round it
const ledLight = computed(() => {
    if (ledGlow.value <= 0.01) {
        return null;
    }

    const body = ledColour(wordsOf(props.item).value);
    // A white LED's light is white: its body's near-white would barely
    // wash out the board round it
    const pale =
        [1, 3, 5].reduce(
            (all, at) => all + parseInt(body.slice(at, at + 2), 16),
            0,
        ) >
        3 * 225;
    const colour = pale ? '#ffffff' : body;

    return {
        seen: ledSeen.value,
        colour,
        white: mixed(colour, '#ffffff', 0.9),
        pale: mixed(colour, '#ffffff', 0.55),
        deep: mixed(colour, '#000000', 0.12),
    };
});

// A part drawn as it looks: its picture, made from its value
const art = computed(() => {
    void artTick.value;
    const symbol = symbolOf(props.item.symbol);

    return symbol?.real
        ? artImage(symbol, wordsOf(props.item).value)
        : undefined;
});

/** How much a symbol is drawn larger than the library has it. */
const symbolScale = (item: Item) => {
    const symbol = symbolOf(item.symbol);

    return symbol
        ? (item.width / symbol.width + item.height / symbol.height) / 2
        : 1;
};

/**
 * Draws a symbol's words -- its name and value beside it, a module's pin
 * names inside it. They are placed on the board, the right way up whichever
 * way the part is turned, so each is put back into the part's own turned
 * space and turned the other way to match.
 *
 * One shape of no size draws them all: words that were items of their own
 * were measured into the part's box, and stretched the frame drawn round a
 * selected part out to wherever they were.
 */
const drawWords =
    (item: Item, ink: string, worked = '') =>
    (context: Konva.Context) => {
        const upright = (-item.rotation * Math.PI) / 180;

        context.setAttr('textBaseline', 'middle');

        // A part drawn as it looks has its words on a pale plate, read
        // clear of the holes and wires under them
        const words = symbolLabels(item, worked ? [worked] : []);
        const plated = new Set(symbolOf(item.symbol)?.real ? words : []);

        for (const label of [...words, ...pinTexts(item)]) {
            const at = inItem(item, label);

            context.setAttr(
                'fillStyle',
                label.note
                    ? label.text.startsWith(WARNED)
                        ? OVER
                        : WORKED
                    : ink,
            );
            context.save();
            context.translate(at.x, at.y);
            context.rotate(upright);
            context.setAttr(
                'font',
                `${label.name ? '600 ' : ''}${label.size ?? LABEL_SIZE}px Arial`,
            );
            context.setAttr('textAlign', label.align);

            if (plated.has(label)) {
                const width = context.measureText(label.text).width + 6;
                const middle =
                    label.baseline === 'top'
                        ? LABEL_LINE / 2
                        : label.baseline === 'bottom'
                          ? -LABEL_LINE / 2
                          : 0;
                const fill = context.fillStyle;

                context.setAttr('fillStyle', 'rgba(255, 255, 255, 0.85)');
                context.fillRect(
                    label.align === 'center'
                        ? -width / 2
                        : label.align === 'right'
                          ? 3 - width
                          : -3,
                    middle - LABEL_LINE / 2 + 1,
                    width,
                    LABEL_LINE - 2,
                );
                context.setAttr('fillStyle', fill);
            }

            context.fillText(
                label.text,
                0,
                label.baseline === 'top'
                    ? LABEL_LINE / 2
                    : label.baseline === 'bottom'
                      ? -LABEL_LINE / 2
                      : 0,
            );
            context.restore();
        }
    };
</script>

<template>
    <!-- The whole box takes the pointer: the drawing is thin lines -->
    <Rect
        :config="{
            width: item.width,
            height: item.height,
            fill: 'rgba(0,0,0,0)',
        }"
    />
    <!-- A lit LED's light on the board round it, under the LED: mounted
         from the start for that, and shown only while it is lit -->
    <Circle
        v-if="symbolOf(item.symbol)?.sim === 'led'"
        :config="{
            x: (item.width * 30) / 60,
            y: (item.height * 22) / 60,
            radius: item.width * (0.55 + (ledLight?.seen ?? 0) * 1.05),
            fillRadialGradientStartPoint: { x: 0, y: 0 },
            fillRadialGradientEndPoint: { x: 0, y: 0 },
            fillRadialGradientStartRadius: 0,
            fillRadialGradientEndRadius:
                item.width * (0.55 + (ledLight?.seen ?? 0) * 1.05),
            fillRadialGradientColorStops: ledLight
                ? [
                      0,
                      faint(ledLight.colour, 0.55 * ledLight.seen),
                      0.3,
                      faint(ledLight.colour, 0.28 * ledLight.seen),
                      0.65,
                      faint(ledLight.colour, 0.08 * ledLight.seen),
                      1,
                      faint(ledLight.colour, 0),
                  ]
                : [0, 'rgba(0,0,0,0)', 1, 'rgba(0,0,0,0)'],
            visible: !!ledLight,
            listening: false,
        }"
    />
    <!-- A lit bulb's warm light on the board round it, the same way -->
    <Circle
        v-if="symbolOf(item.symbol)?.sim === 'lamp'"
        :config="{
            x: (item.width * BULB_FILAMENT.x) / 60,
            y: (item.height * BULB_FILAMENT.y) / 80,
            radius: item.width * (0.6 + (bulbLight?.seen ?? 0) * 1.5),
            fillRadialGradientStartPoint: { x: 0, y: 0 },
            fillRadialGradientEndPoint: { x: 0, y: 0 },
            fillRadialGradientStartRadius: 0,
            fillRadialGradientEndRadius:
                item.width * (0.6 + (bulbLight?.seen ?? 0) * 1.5),
            fillRadialGradientColorStops: bulbLight
                ? [
                      0,
                      faint(bulbLight.warm, 0.8 * Math.min(1, bulbLight.seen)),
                      0.3,
                      faint(bulbLight.warm, 0.45 * Math.min(1, bulbLight.seen)),
                      0.65,
                      faint(bulbLight.warm, 0.14 * Math.min(1, bulbLight.seen)),
                      1,
                      faint(bulbLight.warm, 0),
                  ]
                : [0, 'rgba(0,0,0,0)', 1, 'rgba(0,0,0,0)'],
            visible: !!bulbLight,
            listening: false,
        }"
    />
    <!-- Mounted from the start, so what is drawn over it stays over it:
         vue-konva puts a node mounted later on top, and the picture decodes late -->
    <KonvaImage
        v-if="symbolOf(item.symbol)?.real"
        :config="{
            image: art,
            visible: !!art,
            width: item.width,
            height: item.height,
            listening: false,
        }"
    />
    <Rect
        v-if="art && selected"
        :config="{
            width: item.width,
            height: item.height,
            stroke: SELECTED,
            strokeWidth: 2,
            dash: [6, 4],
            listening: false,
        }"
    />
    <!-- An LED, run: its epoxy lit through from the chip -- white there, its
         colour out to the rim -- glowing out round its dome; the top of the
         dome brighter, where the lens gathers the light; and the chip itself
         a white-hot point. Brighter the more flows -->
    <template v-if="ledLight">
        <Path
            :config="{
                data: LED_EPOXY,
                scaleX: item.width / 60,
                scaleY: item.height / 60,
                fillRadialGradientStartPoint: LED_CHIP,
                fillRadialGradientEndPoint: { x: 30, y: 20 },
                fillRadialGradientStartRadius: 0,
                fillRadialGradientEndRadius: 30,
                fillRadialGradientColorStops: [
                    0,
                    ledLight.white,
                    0.1 + ledLight.seen * 0.12,
                    ledLight.pale,
                    0.45 + ledLight.seen * 0.2,
                    ledLight.colour,
                    1,
                    ledLight.deep,
                ],
                opacity: 0.3 + ledLight.seen * 0.65,
                shadowColor: ledLight.colour,
                shadowBlur: (item.width / 60) * (6 + ledLight.seen * 26),
                shadowOpacity: 0.4 + ledLight.seen * 0.6,
                listening: false,
            }"
        />
        <Ellipse
            :config="{
                x: (item.width * 30) / 60,
                y: (item.height * 11) / 60,
                radiusX: (item.width * 11) / 60,
                radiusY: (item.height * 7) / 60,
                fillRadialGradientStartPoint: { x: 0, y: 0 },
                fillRadialGradientEndPoint: { x: 0, y: 0 },
                fillRadialGradientStartRadius: 0,
                fillRadialGradientEndRadius: (item.width * 11) / 60,
                fillRadialGradientColorStops: [
                    0,
                    'rgba(255,255,255,0.9)',
                    1,
                    'rgba(255,255,255,0)',
                ],
                opacity: ledLight.seen * 0.7,
                listening: false,
            }"
        />
        <Circle
            :config="{
                x: (item.width * LED_CHIP.x) / 60,
                y: (item.height * LED_CHIP.y) / 60,
                radius: (item.width * (3 + ledLight.seen * 5)) / 60,
                fillRadialGradientStartPoint: { x: 0, y: 0 },
                fillRadialGradientEndPoint: { x: 0, y: 0 },
                fillRadialGradientStartRadius: 0,
                fillRadialGradientEndRadius:
                    (item.width * (3 + ledLight.seen * 5)) / 60,
                fillRadialGradientColorStops: [
                    0,
                    'rgba(255,255,255,1)',
                    0.25,
                    faint(ledLight.white, 0.9),
                    0.6,
                    faint(ledLight.pale, 0.45),
                    1,
                    faint(ledLight.colour, 0),
                ],
                opacity: 0.35 + ledLight.seen * 0.65,
                listening: false,
            }"
        />
    </template>
    <!-- A bulb, run: its glass lit from the filament, the filament the colour
         of how hot it runs, and a bright core round it -->
    <template v-if="bulbLight && !broken">
        <Path
            :config="{
                data: BULB_GLASS,
                scaleX: item.width / 60,
                scaleY: item.height / 80,
                fillRadialGradientStartPoint: BULB_FILAMENT,
                fillRadialGradientEndPoint: BULB_FILAMENT,
                fillRadialGradientStartRadius: 0,
                fillRadialGradientEndRadius: 18,
                fillRadialGradientColorStops: [
                    0,
                    bulbLight.white,
                    0.35,
                    faint(bulbLight.warm, 0.9),
                    1,
                    faint(bulbLight.warm, 0.45),
                ],
                opacity: 0.25 + Math.min(1, bulbLight.seen) * 0.75,
                shadowColor: bulbLight.warm,
                shadowBlur: (item.width / 60) * (8 + bulbLight.seen * 30),
                shadowOpacity: Math.min(1, 0.3 + bulbLight.seen * 0.7),
                listening: false,
            }"
        />
        <Line
            :config="{
                points: BULB_COIL,
                scaleX: item.width / 60,
                scaleY: item.height / 80,
                stroke:
                    bulbLight.seen > 0.5 ? bulbLight.white : bulbLight.colour,
                strokeWidth: 1.2,
                lineJoin: 'round',
                shadowColor: bulbLight.colour,
                shadowBlur: 3 + bulbLight.seen * 8,
                shadowOpacity: 1,
                listening: false,
            }"
        />
        <Circle
            :config="{
                x: (item.width * BULB_FILAMENT.x) / 60,
                y: (item.height * BULB_FILAMENT.y) / 80,
                radius: (item.width * (3 + bulbLight.seen * 8)) / 60,
                fillRadialGradientStartPoint: { x: 0, y: 0 },
                fillRadialGradientEndPoint: { x: 0, y: 0 },
                fillRadialGradientStartRadius: 0,
                fillRadialGradientEndRadius:
                    (item.width * (3 + bulbLight.seen * 8)) / 60,
                fillRadialGradientColorStops: [
                    0,
                    'rgba(255,255,255,1)',
                    0.3,
                    faint(bulbLight.white, 0.85),
                    1,
                    faint(bulbLight.colour, 0),
                ],
                opacity: Math.min(1, bulbLight.seen) * 0.9,
                listening: false,
            }"
        />
    </template>
    <!-- A bulb blown: its glass greyed inside where the filament boiled
         off, the filament snapped, one end hanging -->
    <template v-if="broken && symbolOf(item.symbol)?.sim === 'lamp'">
        <Rect
            :config="{
                x: (item.width * 24.4) / 60,
                y: (item.height * 21.6) / 80,
                width: (item.width * 11.2) / 60,
                height: (item.height * 5.2) / 80,
                fill: '#eef3f6',
                listening: false,
            }"
        />
        <Path
            :config="{
                data: BULB_GLASS,
                scaleX: item.width / 60,
                scaleY: item.height / 80,
                fillRadialGradientStartPoint: { x: 30, y: 18 },
                fillRadialGradientEndPoint: { x: 30, y: 18 },
                fillRadialGradientStartRadius: 0,
                fillRadialGradientEndRadius: 18,
                fillRadialGradientColorStops: [
                    0,
                    'rgba(60,60,66,0.7)',
                    0.55,
                    'rgba(85,85,92,0.5)',
                    1,
                    'rgba(120,120,128,0.2)',
                ],
                listening: false,
            }"
        />
        <Line
            :config="{
                points: [25, 24.5, 26, 22.8, 27, 26, 28, 22.8, 28.6, 24.6],
                scaleX: item.width / 60,
                scaleY: item.height / 80,
                stroke: '#27272a',
                strokeWidth: 0.9,
                lineJoin: 'round',
                listening: false,
            }"
        />
        <Line
            :config="{
                points: [
                    31, 29.5, 31.6, 26.5, 32, 22.8, 33, 26, 34, 22.8, 35, 24.5,
                ],
                scaleX: item.width / 60,
                scaleY: item.height / 80,
                stroke: '#27272a',
                strokeWidth: 0.9,
                lineJoin: 'round',
                listening: false,
            }"
        />
    </template>
    <!-- An LED burnt out: dark from its chip, the epoxy browned, a crack
         through the chip -->
    <template v-if="broken && symbolOf(item.symbol)?.sim === 'led'">
        <Path
            :config="{
                data: LED_EPOXY,
                scaleX: item.width / 60,
                scaleY: item.height / 60,
                fillRadialGradientStartPoint: LED_CHIP,
                fillRadialGradientEndPoint: LED_CHIP,
                fillRadialGradientStartRadius: 0,
                fillRadialGradientEndRadius: 30,
                fillRadialGradientColorStops: [
                    0,
                    'rgba(12,8,6,0.95)',
                    0.18,
                    'rgba(40,22,12,0.75)',
                    0.55,
                    'rgba(70,40,20,0.35)',
                    1,
                    'rgba(70,40,20,0.15)',
                ],
                listening: false,
            }"
        />
        <Line
            :config="{
                points: [33, 17, 36.5, 22, 34, 26, 38, 31],
                scaleX: item.width / 60,
                scaleY: item.height / 60,
                stroke: 'rgba(0,0,0,0.85)',
                strokeWidth: 1,
                lineJoin: 'round',
                listening: false,
            }"
        />
    </template>
    <!-- Anything else broken: charred where it got hottest, smoke curling up
         off it -->
    <template v-if="scorched">
        <Ellipse
            :config="{
                x: item.width / 2,
                y: item.height / 2,
                radiusX: item.width * 0.34,
                radiusY: item.height * 0.3,
                fillRadialGradientStartPoint: { x: 0, y: 0 },
                fillRadialGradientEndPoint: { x: 0, y: 0 },
                fillRadialGradientStartRadius: 0,
                fillRadialGradientEndRadius: Math.max(
                    item.width * 0.34,
                    item.height * 0.3,
                ),
                fillRadialGradientColorStops: [
                    0,
                    'rgba(20,12,8,0.9)',
                    0.45,
                    'rgba(60,35,18,0.6)',
                    1,
                    'rgba(80,50,25,0)',
                ],
                listening: false,
            }"
        />
        <Path
            v-for="(wisp, at) in [-0.12, 0.08]"
            :key="at"
            :config="{
                x: item.width * (0.5 + wisp),
                y: item.height * 0.4,
                data: 'M0,0 C-6,-8 6,-14 0,-22 C-6,-30 5,-36 1,-44',
                scaleX: Math.max(0.6, item.width / 80),
                scaleY: Math.max(0.6, item.width / 80),
                stroke: 'rgba(100,100,100,0.45)',
                strokeWidth: 3,
                lineCap: 'round',
                shadowColor: '#6b7280',
                shadowBlur: 6,
                listening: false,
            }"
        />
    </template>
    <!-- The moment it broke -->
    <Circle
        v-if="flash > 0"
        :config="{
            x: item.width / 2,
            y: item.height * 0.4,
            radius: item.width * (0.3 + (1 - flash) * 0.9),
            fillRadialGradientStartPoint: { x: 0, y: 0 },
            fillRadialGradientEndPoint: { x: 0, y: 0 },
            fillRadialGradientStartRadius: 0,
            fillRadialGradientEndRadius: item.width * (0.3 + (1 - flash) * 0.9),
            fillRadialGradientColorStops: [
                0,
                'rgba(255,255,255,1)',
                0.3,
                'rgba(255,220,120,0.9)',
                1,
                'rgba(255,140,40,0)',
            ],
            opacity: flash,
            listening: false,
        }"
    />
    <!-- A motor, run: a fan of three blades on its shaft, going round as
         fast as it turns, so speeding up and slowing down are seen -->
    <template
        v-if="
            symbolOf(item.symbol)?.sim === 'motor' &&
            Math.abs(reading?.speed ?? 0) > 0.02
        "
    >
        <Line
            v-for="blade in [0, 120, 240]"
            :key="blade"
            :config="{
                x: (item.width * 60) / 120,
                y: (item.height * 44) / 120,
                points: [0, 0, (item.width * 30) / 120, 0],
                rotation: shaft + blade,
                stroke: '#dc2626',
                strokeWidth: (item.width * 7) / 120,
                lineCap: 'round',
                opacity: 0.85,
                listening: false,
            }"
        />
    </template>
    <!-- A servo, run: its arm where its pulses tell it, 0° left, 180° right -->
    <Line
        v-if="symbolOf(item.symbol)?.sim === 'servo'"
        :config="{
            x: (40 * item.width) / 120,
            y: (44 * item.height) / 120,
            points: [0, 0, (34 * item.width) / 120, 0],
            rotation: 180 + arm,
            stroke: '#f8fafc',
            strokeWidth: (9 * item.width) / 120,
            lineCap: 'round',
            shadowColor: '#0f172a',
            shadowBlur: 2,
            shadowOpacity: 0.4,
            listening: false,
        }"
    />
    <!-- A motion sensor that sees something: its red light on -->
    <Circle
        v-if="symbolOf(item.symbol)?.sim === 'pir' && item.on"
        :config="{
            x: (66 * item.width) / 80,
            y: (72 * item.height) / 100,
            radius: (5 * item.width) / 80,
            fill: '#ef4444',
            shadowColor: '#ef4444',
            shadowBlur: 10,
            listening: false,
        }"
    />
    <!-- A slide switch: its knob, left or slid over to the right -->
    <Rect
        v-if="symbolOf(item.symbol)?.sim === 'switch'"
        :config="{
            x: ((item.on ? 21 : 7) * item.width) / 40,
            y: (8 * item.height) / 40,
            width: (12 * item.width) / 40,
            height: (16 * item.height) / 40,
            cornerRadius: 2,
            fill: '#e2e8f0',
            stroke: '#475569',
            strokeWidth: 1,
            listening: false,
        }"
    />
    <!-- A transistor, run: a dot that says it is letting current through -->
    <Circle
        v-if="reading?.state === 'on' || reading?.state === 'part way'"
        :config="{
            x: item.width - 4,
            y: 4,
            radius: 5,
            fill: reading.state === 'on' ? '#22c55e' : '#f59e0b',
            stroke: '#ffffff',
            strokeWidth: 1.5,
            listening: false,
        }"
    />
    <!-- A logic input that is set, a lamp that is fed: filled in -->
    <Path
        v-if="symbolOf(item.symbol)?.lit && level === 1"
        :config="{
            data: symbolOf(item.symbol)!.lit,
            scaleX: item.width / symbolOf(item.symbol)!.width,
            scaleY: item.height / symbolOf(item.symbol)!.height,
            fill: LIVE,
            opacity: 0.55,
            listening: false,
        }"
    />
    <Path
        v-if="symbolOf(item.symbol)?.path"
        :config="{
            data: symbolOf(item.symbol)!.path,
            scaleX: item.width / symbolOf(item.symbol)!.width,
            scaleY: item.height / symbolOf(item.symbol)!.height,
            stroke: selected ? SELECTED : shown(item.stroke),
            // As heavy as a wire, at any zoom: the line is drawn in board
            // units, made up for whatever the part is scaled by
            strokeWidth: 2 / symbolScale(item),
            lineCap: 'round',
            lineJoin: 'round',
            listening: false,
        }"
    />
    <!-- Its letters, turned back against the part's turn: always upright -->
    <Path
        v-if="symbolOf(item.symbol)?.mark"
        :config="{
            data: symbolOf(item.symbol)!.mark,
            x: item.width / 2,
            y: item.height / 2,
            offsetX: symbolOf(item.symbol)!.width / 2,
            offsetY: symbolOf(item.symbol)!.height / 2,
            rotation: -item.rotation,
            scaleX: item.width / symbolOf(item.symbol)!.width,
            scaleY: item.height / symbolOf(item.symbol)!.height,
            stroke: selected ? SELECTED : shown(item.stroke),
            strokeWidth: 2 / symbolScale(item),
            lineCap: 'round',
            lineJoin: 'round',
            listening: false,
        }"
    />
    <!-- A display's segments: each faint until its pin is high -->
    <Path
        v-for="(segment, pin) in symbolOf(item.symbol)?.segments ?? {}"
        :key="pin"
        :config="{
            data: segment,
            scaleX: item.width / symbolOf(item.symbol)!.width,
            scaleY: item.height / symbolOf(item.symbol)!.height,
            fill: lit?.includes(String(pin)) ? LIVE : shown(item.stroke),
            opacity: lit?.includes(String(pin)) ? 1 : 0.1,
            listening: false,
        }"
    />
    <!-- A switch's knob: at one end while off, the other while on -->
    <Path
        v-if="symbolOf(item.symbol)?.states"
        :config="{
            data: symbolOf(item.symbol)!.states![level === 1 ? 'on' : 'off'],
            scaleX: item.width / symbolOf(item.symbol)!.width,
            scaleY: item.height / symbolOf(item.symbol)!.height,
            fill: shown('#ffffff'),
            stroke: selected ? SELECTED : shown(item.stroke),
            strokeWidth: 2 / symbolScale(item),
            listening: false,
        }"
    />
    <Path
        v-if="symbolOf(item.symbol)?.fill"
        :config="{
            data: symbolOf(item.symbol)!.fill,
            scaleX: item.width / symbolOf(item.symbol)!.width,
            scaleY: item.height / symbolOf(item.symbol)!.height,
            fill: selected ? SELECTED : shown(item.stroke),
            listening: false,
        }"
    />
    <Shape
        :config="{
            sceneFunc: drawWords(item, shown(INK), worked),
            listening: false,
            opacity: editing ? 0 : 1,
        }"
    />
</template>
