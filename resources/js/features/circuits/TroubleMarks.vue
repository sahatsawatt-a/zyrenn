<script setup lang="ts">
import { useRafFn } from '@vueuse/core';
import { computed, inject, ref, watch } from 'vue';
import { Circle, Group, Label, Tag, Text } from 'vue-konva';
import { symbolOf } from '@/features/boards/circuit/symbols';
import type { Item } from '@/features/boards/model/items';
import type { PartReading, Trouble } from './simulate';
import { ZOOM } from './zoom';

// Something wrong on a breadboard, run -- a pin asked for too much, an LED
// burning out, a battery shorted: a ring that beats on the very spot, and a
// word or two beside it, so it is seen on the board and not only read in the
// panel. Drawn over everything, wires and all, so nothing hides it.
const props = defineProps<{
    items: Item[];
    // What the bench worked out for each part, by item id
    parts: Map<string, PartReading>;
}>();

const COLOURS: Record<Trouble['level'], [string, string]> = {
    danger: ['#dc2626', 'rgba(220, 38, 38, 0.12)'],
    caution: ['#f59e0b', 'rgba(245, 158, 11, 0.12)'],
};

// Drawn no smaller on the screen than at full size, however far it is
// zoomed out
const zoom = inject(ZOOM, ref(1));
const grown = computed(() => Math.min(4, Math.max(1, 1 / (zoom.value || 1))));

const marked = computed(() =>
    props.items.flatMap((item) => {
        const trouble = props.parts.get(item.id)?.trouble ?? [];
        const symbol = symbolOf(item.symbol);

        if (!trouble.length || item.hidden) {
            return [];
        }

        const across = item.width / (symbol?.width || item.width);
        const down = item.height / (symbol?.height || item.height);

        return [
            {
                item,
                marks: trouble.map((each) => {
                    const pin = each.pin
                        ? symbol?.pins.find((leg) => leg.name === each.pin)
                        : undefined;

                    return {
                        ...each,
                        colour: COLOURS[each.level][0],
                        // A broken part shows what happened to it itself:
                        // the ring only, not a tint over it
                        tint:
                            item.broken?.includes('part') && !each.pin
                                ? 'rgba(0,0,0,0)'
                                : COLOURS[each.level][1],
                        // On its pin, or round the whole part
                        x: pin ? pin.x * across : item.width / 2,
                        y: pin ? pin.y * down : item.height / 2,
                        radius: pin
                            ? 12
                            : Math.max(item.width, item.height) / 2 + 6,
                    };
                }),
            },
        ];
    }),
);

const beat = ref(0);
const beating = useRafFn(
    ({ timestamp }) => {
        beat.value = (Math.sin(timestamp / 160) + 1) / 2;
    },
    { immediate: false },
);
watch(
    () => marked.value.length > 0,
    (any) => (any ? beating.resume() : beating.pause()),
    { immediate: true },
);
</script>

<template>
    <!-- Placed as each part is: its corner, turned as it is turned -->
    <Group
        v-for="{ item, marks } in marked"
        :key="item.id"
        :config="{
            x: item.x,
            y: item.y,
            rotation: item.rotation,
            listening: false,
        }"
    >
        <template v-for="(mark, at) in marks" :key="at">
            <Circle
                :config="{
                    x: mark.x,
                    y: mark.y,
                    radius: (mark.radius + beat * 5) * grown,
                    stroke: mark.colour,
                    strokeWidth: 3 * grown,
                    fill: mark.tint,
                    opacity: 1 - beat * 0.5,
                }"
            />
            <Label
                :config="{
                    x: mark.x,
                    y: mark.y - (mark.radius + 6) * grown,
                    scaleX: grown,
                    scaleY: grown,
                }"
            >
                <Tag
                    :config="{
                        fill: mark.colour,
                        cornerRadius: 4,
                        pointerDirection: 'down',
                        pointerWidth: 12,
                        pointerHeight: 7,
                    }"
                />
                <Text
                    :config="{
                        text: mark.tag,
                        fontSize: 18,
                        fontStyle: 'bold',
                        fontFamily: 'Arial',
                        padding: 6,
                        fill: '#ffffff',
                    }"
                />
            </Label>
        </template>
    </Group>
</template>
