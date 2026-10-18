<script setup lang="ts">
import type Konva from 'konva';
import { computed, ref } from 'vue';
import { Circle, Group, Line } from 'vue-konva';
import { boundsOf } from '../model/geometry';
import type { Item } from '../model/items';
import { frameAt, notesOf } from '../model/slides';

// The notes that belong to a slide, seen while picked: a dotted line from a
// selected note to its frame, or from a selected frame to each of its notes.
// And by one picked thing, a handle to drag onto a frame to make it a note
// of that slide. The same size however far it is zoomed.
const props = defineProps<{
    items: Item[];
    selected: Item[];
    byId: Map<string, Item>;
    scale: number;
}>();
const emit = defineEmits<{ belong: [ids: string[], frame: string] }>();

const INK = '#6366f1';

const middleOf = (item: Item) => {
    const box = boundsOf(item);

    return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
};

/** From a note's middle to the nearest point of its frame's edge. */
const tie = (note: Item, frame: Item): number[] => {
    const from = middleOf(note);
    const box = boundsOf(frame);

    return [
        from.x,
        from.y,
        Math.min(Math.max(from.x, box.x), box.x + box.width),
        Math.min(Math.max(from.y, box.y), box.y + box.height),
    ];
};

const ties = computed(() =>
    props.selected.flatMap((item) => {
        if (item.kind === 'frame') {
            return notesOf(props.items, item.id).map((note) => ({
                key: `${item.id}-${note.id}`,
                points: tie(note, item),
            }));
        }

        const frame = item.slide ? props.byId.get(item.slide) : undefined;

        return frame
            ? [{ key: `${frame.id}-${item.id}`, points: tie(item, frame) }]
            : [];
    }),
);

// The handle sits off the top right corner of the one thing picked
const holder = computed(() => {
    const one = props.selected.length === 1 ? props.selected[0] : null;

    if (
        !one ||
        one.kind === 'frame' ||
        one.kind === 'arrow' ||
        one.locked ||
        !props.items.some((item) => item.kind === 'frame')
    ) {
        return null;
    }

    const box = boundsOf(one);

    return {
        item: one,
        x: box.x + box.width + 14 / props.scale,
        y: box.y - 14 / props.scale,
    };
});

// Where the handle is being dragged to, for the line that follows it
const pulled = ref<{ x: number; y: number } | null>(null);
const aimed = computed(() =>
    pulled.value ? frameAt(props.items, pulled.value) : null,
);

const onDragMove = (event: Konva.KonvaEventObject<DragEvent>) => {
    pulled.value = { x: event.target.x(), y: event.target.y() };
};

const onDragEnd = (event: Konva.KonvaEventObject<DragEvent>) => {
    const frame = aimed.value;
    const one = holder.value;

    pulled.value = null;

    if (one) {
        event.target.position({ x: one.x, y: one.y });
    }

    if (frame && one) {
        emit('belong', [one.item.id], frame.id);
    }
};
</script>

<template>
    <Group :config="{ listening: !!holder }">
        <Line
            v-for="each in ties"
            :key="each.key"
            :config="{
                points: each.points,
                stroke: INK,
                strokeWidth: 1.5 / scale,
                dash: [5 / scale, 5 / scale],
                listening: false,
                name: 'slide-tie',
            }"
        />

        <template v-if="holder">
            <!-- While pulled: a line to the pointer, and the frame it is over -->
            <Line
                v-if="pulled"
                :config="{
                    points: [
                        middleOf(holder.item).x,
                        middleOf(holder.item).y,
                        pulled.x,
                        pulled.y,
                    ],
                    stroke: INK,
                    strokeWidth: 1.5 / scale,
                    dash: [5 / scale, 5 / scale],
                    listening: false,
                }"
            />
            <Line
                v-if="aimed"
                :config="{
                    points: [
                        boundsOf(aimed).x,
                        boundsOf(aimed).y,
                        boundsOf(aimed).x + boundsOf(aimed).width,
                        boundsOf(aimed).y,
                        boundsOf(aimed).x + boundsOf(aimed).width,
                        boundsOf(aimed).y + boundsOf(aimed).height,
                        boundsOf(aimed).x,
                        boundsOf(aimed).y + boundsOf(aimed).height,
                    ],
                    closed: true,
                    stroke: INK,
                    strokeWidth: 3 / scale,
                    listening: false,
                }"
            />
            <Circle
                :config="{
                    x: holder.x,
                    y: holder.y,
                    radius: 7 / scale,
                    fill: '#ffffff',
                    stroke: INK,
                    strokeWidth: 2 / scale,
                    draggable: true,
                    name: 'slide-handle',
                    hitStrokeWidth: 12 / scale,
                }"
                @dragmove="onDragMove"
                @dragend="onDragEnd"
                @mouseenter="
                    (event: Konva.KonvaEventObject<MouseEvent>) =>
                        (event.target.getStage()!.container().style.cursor =
                            'grab')
                "
                @mouseleave="
                    (event: Konva.KonvaEventObject<MouseEvent>) =>
                        (event.target.getStage()!.container().style.cursor = '')
                "
            />
        </template>
    </Group>
</template>
