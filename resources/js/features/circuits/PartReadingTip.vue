<script setup lang="ts">
import Konva from 'konva';
import { computed, inject, ref } from 'vue';
import { Label, Tag, Text } from 'vue-konva';
import { symbolOf, wordsOf } from '@/features/boards/circuit/symbols';
import type { Item } from '@/features/boards/model/items';
import { markedOf } from './catalogue';
import type { PartReading } from './simulate';
import { ZOOM } from './zoom';

// The part the pointer is over, on a breadboard run: what is across it and
// what flows through it, as a meter would say -- and a transistor's state, a
// motor's speed. Over everything, so a wire never hides it.
const props = defineProps<{
    items: Item[];
    parts: Map<string, PartReading>;
    // Where the pointer is, on the board; null when it is off the canvas
    at: { x: number; y: number } | null;
}>();

const zoom = inject(ZOOM, ref(1));
const grown = computed(() => Math.min(4, Math.max(1, 1 / (zoom.value || 1))));

const volts = (value: number) => {
    const size = Math.abs(value);

    return `${size >= 10 ? size.toFixed(1) : size.toFixed(2)} V`;
};

const amps = (value: number) => {
    const size = Math.abs(value);

    return size >= 1
        ? `${size.toFixed(2)} A`
        : size >= 0.01
          ? `${Math.round(size * 1000)} mA`
          : `${(size * 1000).toFixed(1)} mA`;
};

const shown = computed(() => {
    const at = props.at;

    if (!at || Konva.isDragging()) {
        return null;
    }

    // The top-most part under it: drawn last, found first
    const item = [...props.items].reverse().find((each) => {
        const symbol = symbolOf(each.symbol);

        return (
            !each.hidden &&
            !!symbol?.real &&
            !!symbol.sim &&
            symbol.sim !== 'arduino' &&
            at.x >= each.x &&
            at.x <= each.x + each.width &&
            at.y >= each.y &&
            at.y <= each.y + each.height
        );
    });
    const reading = item ? props.parts.get(item.id) : undefined;
    // A battery's hours at this draw, as one would say them
    const lasting = (hours: number) =>
        hours < 1
            ? `about ${Math.max(1, Math.round(hours * 60))} min`
            : hours < 48
              ? `about ${Math.round(hours)} h`
              : hours < 24 * 60
                ? `about ${Math.round(hours / 24)} days`
                : 'months';

    if (!item || !reading) {
        return null;
    }

    // On AC, as a meter on AC reads it: rms, and the peak; a smoothed
    // supply, its mean and its ripple
    const ac = reading.ac;
    const smoothed =
        !!ac && Math.abs(ac.mean) > 0.5 && ac.ripple < Math.abs(ac.mean);
    const words = [
        wordsOf(item).name,
        ...(ac && !smoothed
            ? [`${volts(ac.rms)} AC (${volts(ac.peak)} peak)`, amps(ac.current)]
            : ac
              ? [
                    volts(ac.mean),
                    `ripple ${volts(ac.ripple)}`,
                    amps(reading.current),
                ]
              : [volts(reading.voltage), amps(reading.current)]),
        ...(reading.state ? [reading.state] : []),
        ...(reading.mode ? [reading.mode] : []),
        ...(reading.angle !== undefined ? [`${reading.angle}°`] : []),
        ...(reading.speed !== undefined && Math.abs(reading.speed) > 0.02
            ? [`${Math.round((Math.abs(reading.speed) / 2) * 100)}% speed`]
            : []),
        ...(reading.lasts !== undefined
            ? [`lasts ${lasting(reading.lasts)}`]
            : []),
    ];

    // Under it, how its value is marked on it: bands, a code, print
    const marked = markedOf(item.symbol, wordsOf(item).value);
    const marking =
        marked?.kind === 'bands'
            ? `${wordsOf(item).value} · ${marked.colours.join(' ')}`
            : marked?.kind === 'code'
              ? `marked ${marked.code}`
              : marked?.kind === 'printed'
                ? `printed ${marked.text}`
                : '';

    // As far off as its resistors' tolerance could make it
    const spread = reading.spread
        ? `${amps(Math.min(...reading.spread.current.map(Math.abs)))} to ${amps(Math.max(...reading.spread.current.map(Math.abs)))} within tolerance`
        : '';

    return {
        item,
        text: [words.join(' · '), spread, marking].filter(Boolean).join('\n'),
    };
});
</script>

<template>
    <Label
        v-if="shown"
        :config="{
            x: shown.item.x + shown.item.width / 2,
            y: shown.item.y - 4 * grown,
            scaleX: grown,
            scaleY: grown,
            listening: false,
        }"
    >
        <Tag
            :config="{
                fill: '#0f172a',
                cornerRadius: 4,
                pointerDirection: 'down',
                pointerWidth: 10,
                pointerHeight: 6,
                opacity: 0.92,
            }"
        />
        <Text
            :config="{
                text: shown.text,
                fontSize: 14,
                fontFamily: 'Arial',
                padding: 6,
                fill: '#ffffff',
            }"
        />
    </Label>
</template>
