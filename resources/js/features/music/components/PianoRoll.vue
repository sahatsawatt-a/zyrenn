<script setup lang="ts">
import { Magnet } from '@lucide/vue';
import { useElementSize, useScroll } from '@vueuse/core';
import { computed, onMounted, ref, useTemplateRef } from 'vue';
import Tip from '@/components/common/Tip.vue';
import { Button } from '@/components/ui/button';
import {
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
    SelectValue,
} from '@/components/ui/select';
import { isBlack, pitchName, songBeats } from '../lib/song';
import type { Note, SongContent, Track } from '../lib/song';
import type { StudioPlan } from '../composables/useStudio';
import BarRuler from './BarRuler.vue';
import { useLevel } from '../composables/useLevel';
import { changeByTap } from '../lib/tap';
import type { TapDoes } from '../lib/tap';
import Playhead from './Playhead.vue';
import TapMenu from './TapMenu.vue';

// An instrument track's notes: a row a pitch, the song along. Pressed on an
// empty place, a note is put there and drawn out as long as it is dragged; a
// note dragged moves, its right edge makes it longer or shorter, and a note
// tapped is taken away. Every place and length falls on the grid chosen.
// A finger scrolls the empty roll; a tap puts a note. The keys at its side
// are heard as they are pressed.
const props = defineProps<{
    track: Track;
    content: SongContent;
    studio: StudioPlan;
    editable: boolean;
}>();

const emit = defineEmits<{ down: [p: number]; up: [p: number] }>();

/** A beat's width and a pitch's height. */
const PX = 64;
const ROW = 14;
const LOW = 24;
const HIGH = 96;
const pitches = Array.from({ length: HIGH - LOW + 1 }, (_, i) => HIGH - i);

const grids = [
    { value: '0.25', label: '1/16' },
    { value: '0.5', label: '1/8' },
    { value: '1', label: '1/4' },
    { value: '2', label: '1/2' },
    { value: '4', label: 'Bar' },
];
const grid = ref('0.25');
// Simple shows what a song needs; Full the grid's own tools too
const full = computed(() => useLevel().value !== 'simple');
const step = computed(() =>
    grid.value === '4' ? props.content.beats : Number(grid.value),
);

const width = computed(() => songBeats(props.content) * PX);
const notes = computed(() => props.track.notes ?? []);
const snap = (beats: number) => Math.round(beats / step.value) * step.value;
const floorSnap = (beats: number) =>
    Math.floor(beats / step.value) * step.value;

// ---- dragging ----
const surface = useTemplateRef<HTMLElement>('surface');
const scroller = useTemplateRef<HTMLElement>('scroller');

// The notes in view, and a couple of bars either side: a long song's
// thousand notes aren't all drawn
const { x } = useScroll(scroller);
const { width: seen } = useElementSize(scroller);
const shown = computed(() => {
    const margin = props.content.beats * 2;
    const from = x.value / PX - margin;
    const to = (x.value + Math.max(seen.value, 800)) / PX + margin;

    return notes.value
        .map((note, at) => ({ note, at }))
        .filter(({ note }) => note.t + note.d >= from && note.t <= to);
});

type Drag = {
    note: Note;
    mode: 'draw' | 'move' | 'size';
    x: number;
    y: number;
    t: number;
    p: number;
    d: number;
    moved: boolean;
    // A finger on the empty roll: the note is put only when it was a tap
    tap: boolean;
};
let drag: Drag | null = null;

const place = (event: PointerEvent) => {
    const box = surface.value!.getBoundingClientRect();

    return {
        beat: Math.max(0, (event.clientX - box.left) / PX),
        p: Math.min(
            HIGH,
            Math.max(LOW, HIGH - Math.floor((event.clientY - box.top) / ROW)),
        ),
    };
};

const hear = (p: number) => {
    emit('down', p);
    setTimeout(() => emit('up', p), 180);
};

const tapDoes = ref<TapDoes>('hit');

const startEmpty = (event: PointerEvent) => {
    if (!props.editable || event.button > 0 || tapDoes.value !== 'hit') {
        return;
    }

    const { beat, p } = place(event);
    const t = Math.min(floorSnap(beat), songBeats(props.content) - step.value);
    let note: Note = { p, t, d: step.value, v: 0.8 };
    const tap = event.pointerType === 'touch';

    if (!tap) {
        const list = props.track.notes ?? [];
        list.push(note);
        // The song's own copy of it, so drawing it out is seen and saved
        note = list[list.length - 1];
        hear(p);
        surface.value?.setPointerCapture(event.pointerId);
    }

    drag = {
        note,
        mode: 'draw',
        x: event.clientX,
        y: event.clientY,
        t,
        p,
        d: note.d,
        moved: false,
        tap,
    };
};

const startNote = (event: PointerEvent, note: Note, mode: 'move' | 'size') => {
    // Changing it, rather than moving it
    if (tapDoes.value !== 'hit') {
        if (props.editable) {
            event.stopPropagation();
            changeByTap(note, tapDoes.value);
        }

        return;
    }

    if (!props.editable || event.button > 0) {
        return;
    }

    event.stopPropagation();
    surface.value?.setPointerCapture(event.pointerId);
    drag = {
        note,
        mode,
        x: event.clientX,
        y: event.clientY,
        t: note.t,
        p: note.p,
        d: note.d,
        moved: false,
        tap: false,
    };
};

const moveDrag = (event: PointerEvent) => {
    if (!drag || drag.tap) {
        return;
    }

    const dx = (event.clientX - drag.x) / PX;
    const dy = Math.round((event.clientY - drag.y) / ROW);

    if (
        Math.abs(event.clientX - drag.x) > 3 ||
        Math.abs(event.clientY - drag.y) > 3
    ) {
        drag.moved = true;
    }

    const end = songBeats(props.content);

    if (drag.mode === 'move') {
        drag.note.t = Math.min(
            end - drag.note.d,
            Math.max(0, snap(drag.t + dx)),
        );
        const p = Math.min(HIGH, Math.max(LOW, drag.p - dy));

        if (p !== drag.note.p) {
            drag.note.p = p;
            hear(p);
        }
    } else {
        drag.note.d = Math.min(
            end - drag.note.t,
            Math.max(step.value, snap(drag.d + dx)),
        );
    }
};

const endDrag = () => {
    if (!drag) {
        return;
    }

    const list = props.track.notes ?? [];

    if (drag.tap) {
        list.push(drag.note);
        hear(drag.note.p);
    } else if (drag.mode === 'move' && !drag.moved) {
        // Tapped, not dragged: taken away
        list.splice(list.indexOf(drag.note), 1);
    }

    drag = null;
};

// A finger that scrolled instead: nothing put
const cancelDrag = () => (drag = null);

// ---- tidying ----
/** Every note's start and length on the grid. */
const tidy = () => {
    for (const note of props.track.notes ?? []) {
        note.t = snap(note.t);
        note.d = Math.max(step.value, snap(note.d));
    }
};

// Opened around middle C, or the notes there are
onMounted(() => {
    const middle = notes.value.length
        ? notes.value.reduce((sum, note) => sum + note.p, 0) /
          notes.value.length
        : 64;

    scroller.value?.scrollTo({
        top: (HIGH - middle) * ROW - (scroller.value.clientHeight ?? 0) / 2,
    });
});

const background = computed(() => {
    const bar = PX * props.content.beats;

    return [
        `repeating-linear-gradient(to right, color-mix(in oklab, var(--foreground) 30%, transparent) 0 1px, transparent 1px ${bar}px)`,
        `repeating-linear-gradient(to right, var(--border) 0 1px, transparent 1px ${PX}px)`,
        `repeating-linear-gradient(to right, color-mix(in oklab, var(--border) 45%, transparent) 0 1px, transparent 1px ${PX / 4}px)`,
    ].join(', ');
});
</script>

<template>
    <div class="grid gap-2" data-test="music-roll">
        <div v-if="editable && full" class="flex items-center gap-2 text-sm">
            <span class="text-muted-foreground">Grid</span>
            <Select v-model="grid">
                <SelectTrigger class="h-8 w-24" data-test="music-grid">
                    <SelectValue />
                </SelectTrigger>
                <SelectContent>
                    <SelectItem
                        v-for="one in grids"
                        :key="one.value"
                        :value="one.value"
                    >
                        {{ one.label }}
                    </SelectItem>
                </SelectContent>
            </Select>
            <TapMenu v-model="tapDoes" />
            <Tip text="Put every note on the grid">
                <Button
                    variant="ghost"
                    size="sm"
                    data-test="music-tidy"
                    @click="tidy"
                >
                    <Magnet /> <span class="max-sm:sr-only">Snap to grid</span>
                </Button>
            </Tip>
        </div>

        <div
            ref="scroller"
            class="h-72 overflow-auto rounded-lg border"
            data-test="music-roll-scroll"
        >
            <!-- The bars, numbered, kept in sight as the roll scrolls down -->
            <div class="bg-background sticky top-0 z-30 flex w-max">
                <div
                    class="bg-background sticky left-0 z-40 w-12 shrink-0 border-r border-b"
                />
                <BarRuler
                    :bars="content.bars"
                    :beats="content.beats"
                    :px="PX"
                    :start="studio.startAt.value"
                    :loop="studio.loop.value"
                    :sections="content.sections"
                    @seek="studio.seek"
                    @loop="studio.loopRange"
                />
            </div>
            <div class="flex w-max">
                <!-- The keys, heard as they are pressed -->
                <div class="bg-background sticky left-0 z-20 w-12 border-r">
                    <button
                        v-for="p in pitches"
                        :key="p"
                        type="button"
                        class="flex w-full touch-manipulation items-center justify-end border-b pr-1 text-[10px] leading-none"
                        :class="
                            isBlack(p)
                                ? 'bg-foreground/80 text-background'
                                : 'text-muted-foreground bg-background'
                        "
                        :style="{ height: `${ROW}px` }"
                        :aria-label="pitchName(p)"
                        @pointerdown="emit('down', p)"
                        @pointerup="emit('up', p)"
                        @pointerleave="emit('up', p)"
                    >
                        {{ p % 12 === 0 ? pitchName(p) : '' }}
                    </button>
                </div>

                <!-- The notes -->
                <div
                    ref="surface"
                    class="relative"
                    :class="editable ? 'cursor-crosshair' : ''"
                    :style="{
                        width: `${width}px`,
                        height: `${pitches.length * ROW}px`,
                        backgroundImage: background,
                    }"
                    data-test="music-roll-surface"
                    @pointerdown="startEmpty"
                    @pointermove="moveDrag"
                    @pointerup="endDrag"
                    @pointercancel="cancelDrag"
                >
                    <!-- Black keys' rows a shade darker -->
                    <div
                        v-for="p in pitches.filter(isBlack)"
                        :key="p"
                        class="bg-muted/60 pointer-events-none absolute inset-x-0"
                        :style="{
                            top: `${(HIGH - p) * ROW}px`,
                            height: `${ROW}px`,
                        }"
                    />
                    <div
                        v-for="{ note, at } in shown"
                        :key="at"
                        class="bg-primary border-primary-foreground/40 absolute flex touch-none rounded-sm border"
                        :class="editable ? 'cursor-grab' : ''"
                        :style="{
                            left: `${note.t * PX}px`,
                            width: `${Math.max(4, note.d * PX)}px`,
                            top: `${(HIGH - note.p) * ROW + 1}px`,
                            height: `${ROW - 2}px`,
                            opacity:
                                (0.45 + note.v * 0.55) * (note.chance ?? 1),
                        }"
                        :title="
                            [
                                pitchName(note.p),
                                note.art,
                                note.chance !== undefined
                                    ? `${Math.round(note.chance * 100)}%`
                                    : '',
                            ]
                                .filter(Boolean)
                                .join(' · ')
                        "
                        data-test="music-note"
                        :data-pitch="note.p"
                        :data-start="note.t"
                        @pointerdown="startNote($event, note, 'move')"
                    >
                        <span
                            v-if="editable"
                            class="ml-auto h-full w-2 cursor-ew-resize"
                            data-test="music-note-end"
                            @pointerdown="startNote($event, note, 'size')"
                        />
                    </div>
                    <Playhead :studio="studio" :px="PX" />
                </div>
            </div>
        </div>
    </div>
</template>
