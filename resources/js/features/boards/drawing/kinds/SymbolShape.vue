<script setup lang="ts">
import type Konva from 'konva';
import { computed } from 'vue';
import { Circle, Image as KonvaImage, Path, Rect, Shape } from 'vue-konva';
import { artImage, artTick } from '@/features/circuits/artImages';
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
import { BULB_FILAMENT, bulbLightOf, faint, ledLightOf } from './partLight';
import PartRun from './PartRun.vue';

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

// Lit, an LED is its colour through and through, and a bulb's filament as hot
// as the volts across it make it (partLight.ts)
const ledLight = computed(() =>
    ledLightOf(
        symbolOf(props.item.symbol)?.sim === 'led'
            ? (props.reading?.glow ?? 0)
            : 0,
        wordsOf(props.item).value,
    ),
);

const bulbLight = computed(() =>
    bulbLightOf(
        symbolOf(props.item.symbol)?.sim === 'lamp'
            ? (props.reading?.glow ?? 0)
            : 0,
    ),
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
    <PartRun
        :item="item"
        :reading="reading"
        :led-light="ledLight"
        :bulb-light="bulbLight"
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
