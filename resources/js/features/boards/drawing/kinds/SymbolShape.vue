<script setup lang="ts">
import type Konva from 'konva';
import { useRafFn } from '@vueuse/core';
import { computed, ref, watch } from 'vue';
import {
    Circle,
    Image as KonvaImage,
    Line,
    Path,
    Rect,
    Shape,
} from 'vue-konva';
import { artImage, artTick } from '@/features/circuits/artImages';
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
    <!-- An LED, run: its own epoxy lit from the chip -- white-hot there,
         its colour out to the edge -- and a glow of that colour round its
         dome and rim, not a disc over the board; brighter the more flows -->
    <Path
        v-if="ledGlow > 0.01"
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
                '#ffffff',
                0.05 + ledGlow * 0.15,
                '#ffffff',
                0.3 + ledGlow * 0.3,
                ledColour(wordsOf(item).value),
                1,
                ledColour(wordsOf(item).value),
            ],
            // Still clear enough to see the frame inside it
            opacity: 0.5 + ledGlow * 0.35,
            shadowColor: ledColour(wordsOf(item).value),
            shadowBlur: 6 + ledGlow * 26,
            shadowOpacity: 1,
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
