<script setup lang="ts">
import { useRafFn } from '@vueuse/core';
import { computed, ref, watch } from 'vue';
import { Circle, Ellipse, Line, Path, Rect } from 'vue-konva';
import type { PartReading } from '@/features/circuits/simulate';
import { symbolOf } from '../../circuit/symbols';
import type { Item } from '../../model/items';
import {
    BULB_COIL,
    BULB_FILAMENT,
    BULB_GLASS,
    LED_CHIP,
    LED_EPOXY,
    faint,
} from './partLight';
import type { bulbLightOf, ledLightOf } from './partLight';

// A part on a breadboard, run (SymbolShape): an LED or a bulb lit, a part
// broken and how it went, a motor turning, a servo's arm, a sensor's light,
// a switch's knob and a transistor letting current through.
const props = defineProps<{
    item: Item;
    reading?: PartReading;
    // How a lit LED or bulb glows, worked out by the part (partLight.ts)
    ledLight: ReturnType<typeof ledLightOf>;
    bulbLight: ReturnType<typeof bulbLightOf>;
}>();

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
</script>

<template>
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
</template>
