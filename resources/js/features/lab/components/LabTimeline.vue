<script setup lang="ts">
import { Trash2 } from '@lucide/vue';
import { useResizeObserver } from '@vueuse/core';
import { computed, nextTick, ref, watch } from 'vue';
import NumberField from '@/components/common/NumberField.vue';
import RangeField from '@/components/common/RangeField.vue';
import Tip from '@/components/common/Tip.vue';
import { Button } from '@/components/ui/button';
import { sorted } from '@/features/animation/timeline';
import type { Tracks } from '@/features/animation/timeline';
import {
    FPS,
    LONGEST,
    MAX_ZOOM,
    MIN_ZOOM,
    SHORTEST,
    centeredScroll,
    clusters,
    keysPast,
    labelOf,
    lengthOf,
    nearestKey,
    pxPerSecond,
    pxToTime,
    said,
    snapped,
    stepped,
    ticks,
    timeAtCenter,
    timeToPx,
    zoomToSeparate,
} from '@/features/animation/timelineView';
import type { Cluster } from '@/features/animation/timelineView';

/** How wide a bar of keys must be to carry its count inside it, in pixels. */
const BAR_LABEL_PX = 40;

/** A row's name on a phone: "Left arm out" as "L arm out". */
const shortLabel = (label: string) =>
    label.replace(/^Left /, 'L ').replace(/^Right /, 'R ');

// The Lab animation's timeline (#141): a row for each track it is given, its
// keys as diamonds to choose, drag along the row and delete, a ruler to seek
// on, a zoom with the names kept on the left, and the length. Keys too close
// to tell apart at a zoom are one bar with a count, which zooms in on them.
// It changes nothing itself: it says what was done, and the parent changes its
// tracks (movedKey and withoutKey in timelineView.ts), its playhead and length.
// The maths is in timelineView.ts; this only draws and listens.

const props = defineProps<{
    /** The tracks to show, a row each in this order: only these. */
    tracks: Tracks;
    /** The playhead, in seconds. */
    time: number;
    /** How long the animation is, in seconds. */
    length: number;
    /** The key picked: its track and time (within half a frame); null for none. */
    chosen: { track: string; at: number } | null;
    /** A name for each track; one is made from its key where none is given. */
    labels?: Record<string, string>;
    /** The group each track is in ("Character", "Camera"), named above its first row. */
    groups?: Record<string, string>;
}>();

const emit = defineEmits<{
    /** A key picked: pressed, or let go after a drag at its new time. */
    choose: [key: { track: string; at: number }];
    /** A key dragged along its row, to a whole frame within 0 and the length. */
    move: [change: { track: string; from: number; to: number }];
    /** The chosen key to delete, by the Delete key or the button. */
    delete: [key: { track: string; at: number }];
    /** The playhead moved, by the ruler or the arrow keys: on a whole frame. */
    seek: [at: number];
    /** A new length, 1 to 30 s in half seconds; keys past it are the parent's. */
    'update:length': [seconds: number];
    /** Space pressed: play or pause, as the parent sees fit. */
    'toggle-play': [];
    /** A row picked by its name or a bare part of it: the track to key. */
    track: [track: string];
}>();

// Room either side of the time area, so a key at 0 or at the end shows whole
const PAD = 6;
// How far a key goes before a press becomes a drag
const DRAG_START = 3;

const root = ref<HTMLElement | null>(null);
const scroller = ref<HTMLElement | null>(null);
const labelCell = ref<HTMLElement | null>(null);

// ---- sizes: the rows' width beside the names, at the zoom ----
const width = ref(0);
const labelWidth = ref(0);
const zoom = ref(MIN_ZOOM);

useResizeObserver(scroller, () => {
    width.value = scroller.value?.clientWidth ?? 0;
    labelWidth.value = labelCell.value?.offsetWidth ?? 0;
});

// The time area in view, beside the names (a guess until it is measured)
const view = computed(() =>
    Math.max(0, (width.value || 720) - labelWidth.value),
);
const perSecond = computed(() =>
    pxPerSecond(view.value - 2 * PAD, props.length, zoom.value),
);
// Rounded down, so at 1x it never spills a pixel and scrolls
const contentWidth = computed(() =>
    Math.floor(props.length * perSecond.value + 2 * PAD),
);
const x = (at: number) => PAD + timeToPx(at, perSecond.value);
const marks = computed(() => ticks(props.length, perSecond.value));

// ---- the chosen key, and one being dragged ----
const chosenAt = computed(() => {
    const keys = props.chosen ? props.tracks[props.chosen.track] : undefined;
    const i = keys && props.chosen ? nearestKey(keys, props.chosen.at) : -1;

    return keys && i >= 0 ? keys[i].at : null;
});
const isChosen = (track: string, at: number) =>
    props.chosen?.track === track && chosenAt.value === at;

type Drag = {
    track: string;
    from: number;
    to: number;
    startX: number;
    moved: boolean;
    pointer: number;
};
const drag = ref<Drag | null>(null);

// ---- the rows: a heading where the group changes, keys alone or in bars ----
const rows = computed(() => {
    let group: string | null = null;

    return Object.keys(props.tracks).map((key) => {
        const own = props.groups?.[key] ?? null;
        const heading = own && own !== group ? own : null;
        group = own;
        // The key being dragged is drawn on its own, wherever it is taken
        const held = drag.value?.track === key ? drag.value.from : null;
        // Keys past the length are not drawn, only counted (see `past`)
        const times = sorted(props.tracks[key])
            .map((one) => one.at)
            .filter((at) => at <= props.length + 1e-6 && at !== held);
        const runs = clusters(times, perSecond.value);

        return {
            key,
            label: labelOf(key, props.labels),
            heading,
            singles: [
                ...runs.filter((run) => run.times.length === 1),
                ...(held === null
                    ? []
                    : [{ from: held, to: held, times: [held] }]),
            ].map((run) => run.from),
            bars: runs.filter((run) => run.times.length > 1),
        };
    });
});

const past = computed(() =>
    keysPast(props.tracks, Object.keys(props.tracks), props.length),
);

// Where a single key is drawn: where it is dragged to, while it is
const shownAt = (track: string, at: number) =>
    drag.value?.moved && drag.value.track === track && drag.value.from === at
        ? drag.value.to
        : at;

const focusTimeline = () => {
    if (!root.value?.contains(document.activeElement)) {
        root.value?.focus({ preventScroll: true });
    }
};

// ---- zoom, about the playhead when it is in view, else the middle ----
function setZoom(next: number, about?: number) {
    const el = scroller.value;
    const scroll = el?.scrollLeft ?? 0;
    const playhead = x(props.time);
    const inView = playhead >= scroll && playhead <= scroll + view.value;
    const at =
        about ??
        (inView
            ? props.time
            : timeAtCenter(scroll, perSecond.value, view.value, PAD));

    zoom.value = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, next));
    nextTick(() => {
        if (el) {
            el.scrollLeft = centeredScroll(
                at,
                perSecond.value,
                view.value,
                PAD,
            );
        }
    });
}

// A bar of keys: zoomed in until they stand apart (or as far as it goes)
function zoomInOn(bar: Cluster) {
    focusTimeline();
    const atOne = perSecond.value / zoom.value;

    setZoom(
        zoomToSeparate(bar.times, atOne, zoom.value),
        (bar.from + bar.to) / 2,
    );
}

// The pointer seeking on the ruler, while one is
let seeking: number | null = null;

// While playing, the view follows the playhead when it runs out of sight
watch(
    () => props.time,
    (at) => {
        const el = scroller.value;

        if (!el || drag.value || seeking !== null) {
            return;
        }

        const where = x(at);

        if (where < el.scrollLeft || where > el.scrollLeft + view.value) {
            el.scrollLeft = Math.max(0, where - view.value * 0.1);
        }
    },
);

// ---- the ruler: pressed or dragged on, the playhead goes there ----
function seekTo(event: PointerEvent) {
    const box = (event.currentTarget as HTMLElement).getBoundingClientRect();
    const at = pxToTime(
        event.clientX - box.left - PAD,
        perSecond.value,
        props.length,
    );

    if (at !== props.time) {
        emit('seek', at);
    }
}

function rulerDown(event: PointerEvent) {
    if (event.button !== 0) {
        return;
    }

    focusTimeline();
    (event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
    seeking = event.pointerId;
    seekTo(event);
}

function rulerMove(event: PointerEvent) {
    if (seeking === event.pointerId) {
        seekTo(event);
    }
}

const rulerUp = () => {
    seeking = null;
};

// ---- a key: pressed it is chosen, dragged it moves, let go it is moved ----
function keyDown(event: PointerEvent, track: string, at: number) {
    if (event.button !== 0) {
        return;
    }

    focusTimeline();
    (event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
    drag.value = {
        track,
        from: at,
        to: at,
        startX: event.clientX,
        moved: false,
        pointer: event.pointerId,
    };
    emit('choose', { track, at });
}

function keyMove(event: PointerEvent) {
    const held = drag.value;

    if (!held || held.pointer !== event.pointerId) {
        return;
    }

    const dx = event.clientX - held.startX;

    if (!held.moved && Math.abs(dx) < DRAG_START) {
        return;
    }

    held.moved = true;
    held.to = snapped(held.from + dx / perSecond.value, props.length);
}

function keyUp(event: PointerEvent) {
    const held = drag.value;

    if (!held || held.pointer !== event.pointerId) {
        return;
    }

    drag.value = null;

    if (held.moved && held.to !== held.from) {
        emit('move', { track: held.track, from: held.from, to: held.to });
        emit('choose', { track: held.track, at: held.to });
    }
}

// ---- deleting, the length ----
function remove() {
    if (props.chosen && chosenAt.value !== null) {
        emit('delete', { track: props.chosen.track, at: chosenAt.value });
    }
}

function setLength(seconds: number | null) {
    if (seconds !== null && lengthOf(seconds) !== props.length) {
        emit('update:length', lengthOf(seconds));
    }
}

// ---- keys pressed with the timeline focused; fields keep their own ----
function onKey(event: KeyboardEvent) {
    const target = event.target as HTMLElement;

    if (
        event.altKey ||
        event.ctrlKey ||
        event.metaKey ||
        target.closest('input, textarea, select, [contenteditable="true"]')
    ) {
        return;
    }

    switch (event.key) {
        case 'Escape':
            // A drag let go of where it began
            drag.value = null;

            return;
        case 'Delete':
        case 'Backspace':
            if (chosenAt.value !== null) {
                event.preventDefault();
                remove();
            }

            return;
        case 'ArrowLeft':
        case 'ArrowRight': {
            event.preventDefault();
            const step = event.shiftKey ? 1 : 1 / FPS;
            const at = stepped(
                props.time,
                event.key === 'ArrowLeft' ? -step : step,
                props.length,
            );

            if (at !== props.time) {
                emit('seek', at);
            }

            return;
        }
        case ' ':
            // A button of its own (a row's name, Delete) is pressed by Space
            if (target.closest('button:not([data-test="lab-anim-key"])')) {
                return;
            }

            event.preventDefault();
            emit('toggle-play');
    }
}
</script>

<template>
    <div
        ref="root"
        class="focus-visible:ring-ring/50 grid min-w-0 gap-1.5 rounded-md text-xs outline-none focus-visible:ring-2"
        tabindex="0"
        role="group"
        aria-label="Timeline: arrows step a frame, Shift and an arrow a second, Space plays, Delete removes the chosen key"
        aria-keyshortcuts="ArrowLeft ArrowRight Shift+ArrowLeft Shift+ArrowRight Space Delete Backspace"
        data-test="lab-anim-timeline"
        @keydown="onKey"
    >
        <div class="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1">
            <div class="flex min-w-0 items-center gap-1">
                <span
                    class="text-muted-foreground min-w-0 truncate tabular-nums"
                    data-test="lab-anim-key-chosen"
                >
                    <template v-if="drag?.moved">
                        To {{ said(drag.to) }}
                    </template>
                    <template v-else-if="chosen && chosenAt !== null">
                        {{ labelOf(chosen.track, labels) }} ·
                        {{ said(chosenAt) }}
                    </template>
                    <template v-else>Choose a key</template>
                </span>
                <Tip text="Delete the chosen key (Delete)">
                    <Button
                        variant="ghost"
                        size="icon-sm"
                        aria-label="Delete key"
                        :disabled="chosenAt === null"
                        data-test="lab-anim-key-delete"
                        @click="remove"
                    >
                        <Trash2 />
                    </Button>
                </Tip>
            </div>

            <div class="ml-auto flex flex-wrap items-center gap-x-3 gap-y-1">
                <RangeField
                    :model-value="zoom"
                    label="Zoom"
                    :min="MIN_ZOOM"
                    :max="MAX_ZOOM"
                    :step="0.5"
                    :format="(value: number) => `${value}×`"
                    class="w-28 sm:w-36"
                    data-test="lab-anim-zoom"
                    @update:model-value="setZoom"
                />
                <label class="flex items-center gap-1.5">
                    Length
                    <NumberField
                        :model-value="length"
                        label="Length"
                        :min="SHORTEST"
                        :max="LONGEST"
                        :step="0.5"
                        unit="s"
                        compact
                        data-test="lab-anim-length"
                        @change="setLength"
                    />
                </label>
            </div>
        </div>

        <p
            v-if="past"
            class="text-amber-700 dark:text-amber-400"
            data-test="lab-anim-length-past"
        >
            {{ past }} {{ past === 1 ? 'key lies' : 'keys lie' }} past the end
            ({{ length }} s). They are kept.
        </p>

        <!-- The rows scroll sideways, here and never the page; the names stay -->
        <div
            ref="scroller"
            class="min-w-0 overflow-x-auto overflow-y-hidden overscroll-x-contain"
            data-test="lab-anim-rows"
        >
            <div class="w-max min-w-full select-none">
                <!-- The ruler: pressed or dragged, the playhead goes there -->
                <div class="flex h-5">
                    <div
                        ref="labelCell"
                        class="bg-background sticky left-0 z-10 w-24 shrink-0 sm:w-30"
                    />
                    <div
                        class="relative flex-none cursor-pointer touch-none"
                        :style="{ width: `${contentWidth}px` }"
                        role="slider"
                        aria-label="Playhead"
                        :aria-valuemin="0"
                        :aria-valuemax="length"
                        :aria-valuenow="time"
                        :aria-valuetext="said(time)"
                        data-test="lab-anim-ruler"
                        @pointerdown="rulerDown"
                        @pointermove="rulerMove"
                        @pointerup="rulerUp"
                        @pointercancel="rulerUp"
                    >
                        <template v-for="(mark, n) in marks" :key="mark.at">
                            <span
                                class="bg-border absolute bottom-0 w-px"
                                :class="mark.labelled ? 'h-1.5' : 'h-1'"
                                :style="{ left: `${x(mark.at)}px` }"
                            />
                            <span
                                v-if="mark.labelled"
                                class="text-muted-foreground absolute top-0 text-[10px] leading-3 tabular-nums"
                                :class="
                                    n === 0
                                        ? ''
                                        : n === marks.length - 1
                                          ? '-translate-x-full'
                                          : '-translate-x-1/2'
                                "
                                :style="{ left: `${x(mark.at)}px` }"
                                >{{ mark.at }}s</span
                            >
                        </template>
                        <span
                            class="absolute bottom-0 h-2.5 w-0.5 -translate-x-1/2 bg-red-500"
                            :style="{ left: `${x(time)}px` }"
                        />
                    </div>
                </div>

                <template v-for="row in rows" :key="row.key">
                    <p
                        v-if="row.heading"
                        class="text-muted-foreground bg-background sticky left-0 z-10 w-fit pt-1 text-[11px] font-medium tracking-wide uppercase"
                    >
                        {{ row.heading }}
                    </p>
                    <div
                        class="flex h-5 items-center"
                        :data-test="`lab-anim-track-${row.key}`"
                    >
                        <button
                            type="button"
                            class="bg-background sticky left-0 z-10 h-full w-24 shrink-0 pr-1 text-left sm:w-30"
                            @click="emit('track', row.key)"
                        >
                            <span
                                class="block truncate rounded px-1 text-[11px] leading-5 sm:text-xs"
                                :class="
                                    chosen?.track === row.key
                                        ? 'bg-primary/10 font-medium'
                                        : 'hover:bg-muted/60'
                                "
                                ><span class="hidden sm:inline">{{
                                    row.label
                                }}</span
                                ><span class="sm:hidden">{{
                                    shortLabel(row.label)
                                }}</span></span
                            >
                        </button>

                        <!-- The time area: a bare part picks the row -->
                        <div
                            class="bg-muted relative h-3 flex-none rounded-sm"
                            :style="{ width: `${contentWidth}px` }"
                            @click.self="emit('track', row.key)"
                        >
                            <!-- Keys too close to tell apart: a bar, each a tick -->
                            <button
                                v-for="bar in row.bars"
                                :key="`bar-${bar.from}`"
                                type="button"
                                tabindex="-1"
                                class="bg-primary/35 absolute inset-y-0 rounded-sm"
                                :class="
                                    chosen?.track === row.key &&
                                    chosenAt !== null &&
                                    bar.times.includes(chosenAt)
                                        ? 'ring-primary ring-offset-background ring-2 ring-offset-1'
                                        : ''
                                "
                                :style="{
                                    left: `${x(bar.from) - 2}px`,
                                    width: `${x(bar.to) - x(bar.from) + 4}px`,
                                }"
                                :aria-label="`${bar.times.length} keys: zoom in`"
                                data-test="lab-anim-keys-bar"
                                @click="zoomInOn(bar)"
                            >
                                <span
                                    v-for="at in bar.times"
                                    :key="at"
                                    class="bg-primary pointer-events-none absolute inset-y-0 w-px"
                                    :style="{
                                        left: `${x(at) - x(bar.from) + 2}px`,
                                    }"
                                    data-test="lab-anim-key"
                                    :data-at="at"
                                />
                                <span
                                    v-if="
                                        x(bar.to) - x(bar.from) >= BAR_LABEL_PX
                                    "
                                    class="bg-background/85 text-foreground pointer-events-none absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 rounded px-0.5 text-[9px] leading-3 whitespace-nowrap tabular-nums"
                                    >{{ bar.times.length }} keys</span
                                >
                            </button>

                            <!-- A key: a diamond to choose and drag -->
                            <button
                                v-for="at in row.singles"
                                :key="`key-${at}`"
                                type="button"
                                tabindex="-1"
                                class="absolute top-1/2 z-[1] grid size-4 -translate-x-1/2 -translate-y-1/2 cursor-grab touch-none place-items-center active:cursor-grabbing"
                                :style="{
                                    left: `${x(shownAt(row.key, at))}px`,
                                }"
                                :aria-label="`Key at ${said(at)}`"
                                :aria-pressed="isChosen(row.key, at)"
                                data-test="lab-anim-key"
                                :data-at="at"
                                @pointerdown="keyDown($event, row.key, at)"
                                @pointermove="keyMove"
                                @pointerup="keyUp"
                                @pointercancel="drag = null"
                            >
                                <span
                                    class="bg-primary size-2 rotate-45"
                                    :class="
                                        isChosen(row.key, at)
                                            ? 'ring-primary ring-offset-background ring-2 ring-offset-1'
                                            : ''
                                    "
                                />
                            </button>

                            <!-- Where a dragged key goes, said beside it -->
                            <span
                                v-if="drag?.moved && drag.track === row.key"
                                class="bg-foreground text-background pointer-events-none absolute top-1/2 z-[2] ml-2.5 -translate-y-1/2 rounded px-1 text-[10px] leading-4 whitespace-nowrap tabular-nums"
                                :style="{ left: `${x(drag.to)}px` }"
                                >{{ said(drag.to) }}</span
                            >

                            <span
                                class="pointer-events-none absolute -top-0.5 h-4 w-px bg-red-500"
                                :style="{ left: `${x(time)}px` }"
                            />
                        </div>
                    </div>
                </template>
            </div>
        </div>
    </div>
</template>
