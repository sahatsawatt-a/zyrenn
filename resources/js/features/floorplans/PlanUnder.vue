<script setup lang="ts">
// What a floor plan draws under everything on its board (#140): each room's
// floor, lightly tinted by what it is finished in -- or, open to the storey
// below, crossed corner to corner as drawings mark a void; the area of a room
// no one has named yet; and the storey below, faint, to line this one up with.
import { computed } from 'vue';
import { Group, Line, Text } from 'vue-konva';
import { useBoardTheme } from '@/features/boards/drawing/useBoardTheme';
import { usePlan } from './context';
import { flat } from './drawing';
import type { Finish } from './model';
import { areaText } from './model';

const plan = usePlan();
const theme = useBoardTheme();

const TINTS: Partial<Record<Finish, string>> = {
    wood: '#f3e7d3',
    tile: '#eaf0f4',
    marble: '#f2f1ee',
    carpet: '#eeeaf4',
    concrete: '#ebebeb',
    vinyl: '#efeee9',
    stone: '#ecebe6',
};

/** A void's cross: its box's two diagonals. */
const crossOf = (outline: { x: number; y: number }[]): number[][] => {
    const xs = outline.map((p) => p.x);
    const ys = outline.map((p) => p.y);
    const [x1, x2, y1, y2] = [
        Math.min(...xs),
        Math.max(...xs),
        Math.min(...ys),
        Math.max(...ys),
    ];

    return [
        [x1, y1, x2, y2],
        [x1, y2, x2, y1],
    ];
};

const floors = computed(() =>
    (plan?.shape.value.rooms ?? []).map((room, index) => ({
        key: room.room?.id ?? `open${index}`,
        points: flat(room.outline),
        cross: room.room?.plan.void ? crossOf(room.outline) : null,
        fill: room.room?.plan.void
            ? 'transparent'
            : theme.value.dark
              ? 'rgba(255,255,255,0.05)'
              : (TINTS[room.room?.plan.floor ?? 'tile'] ?? '#f4f4f5'),
        // A room with nobody's name on it yet shows how big it is
        unnamed: room.room
            ? null
            : { at: room.label, text: areaText(room.area) },
    })),
);

const ghosts = computed(() =>
    (plan?.below.value ?? []).map((polygon) => flat(polygon)),
);
</script>

<template>
    <Group v-if="plan" :config="{ listening: false }">
        <Line
            v-for="ghost in ghosts"
            :key="ghost.join()"
            :config="{
                points: ghost,
                closed: true,
                stroke: theme.dark ? '#52525b' : '#d4d4d8',
                strokeWidth: 1,
                strokeScaleEnabled: false,
                dash: [6, 6],
            }"
        />
        <Line
            v-for="floor in floors"
            :key="floor.key"
            :config="{ points: floor.points, closed: true, fill: floor.fill }"
        />
        <template v-for="floor in floors" :key="`v${floor.key}`">
            <Line
                v-for="(line, k) in floor.cross ?? []"
                :key="k"
                :config="{
                    points: line,
                    stroke: theme.dark ? '#71717a' : '#a1a1aa',
                    strokeWidth: 1,
                    strokeScaleEnabled: false,
                    dash: [10, 6],
                }"
            />
        </template>
        <template v-for="floor in floors" :key="`a${floor.key}`">
            <Text
                v-if="floor.unnamed"
                :config="{
                    text: floor.unnamed.text,
                    x: floor.unnamed.at.x - 100,
                    y: floor.unnamed.at.y - 10,
                    width: 200,
                    align: 'center',
                    fontSize: 20,
                    fontFamily: 'Arial',
                    fill: theme.dark ? '#a1a1aa' : '#71717a',
                }"
            />
        </template>
    </Group>
</template>
