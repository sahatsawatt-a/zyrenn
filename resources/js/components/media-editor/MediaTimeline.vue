<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import {
    clock,
    framesOf,
    held,
    lasts,
    overlap,
    total,
    waveOf,
} from '@/lib/mediaEdit';
import type { EditorMedia, MediaEdit } from '@/lib/mediaEdit';

// The edit along a line: each piece as wide as it lasts, with pictures of
// it, the one chosen marked; the words below, each where it shows; and where
// the playhead is. A piece with a transition is as wide as it holds the line,
// without what it overlaps the next by, marked at its end. A tap or a drag on it moves the playhead there and chooses
// the piece under it.

const props = defineProps<{
    edit: MediaEdit;
    videos: Record<string, EditorMedia>;
    time: number;
    chosen: number;
    chosenWords: number | null;
}>();
const emit = defineEmits<{
    seek: [time: number];
    choose: [piece: number];
    chooseWords: [words: number];
}>();

const length = computed(() => Math.max(0.001, total(props.edit.pieces)));
const share = (seconds: number) => `${(seconds / length.value) * 100}%`;

// ------------------------------------------------------------ Pictures of each piece
// Kept by video and time, so moving a piece never draws it again
const pictures = ref<Record<string, string | null>>({});
const PER_PIECE = 3;
const timesOf = (from: number, to: number) =>
    Array.from({ length: PER_PIECE }, (_, at) =>
        Number((from + ((to - from) * (at + 0.5)) / PER_PIECE).toFixed(1)),
    );

watch(
    () =>
        props.edit.pieces.map(
            (piece) => `${piece.source}:${piece.from}:${piece.to}`,
        ),
    async () => {
        for (const piece of props.edit.pieces) {
            // A title card has no pictures to fetch: its words are drawn
            if (piece.card) {
                continue;
            }

            const times = timesOf(piece.from, piece.to);
            const missing = times.filter(
                (t) => !(`${piece.source}@${t}` in pictures.value),
            );

            // A sound: its wave across the piece
            if (
                props.videos[piece.source] &&
                !props.videos[piece.source].info.video
            ) {
                const key = `${piece.source}~${piece.from}~${piece.to}`;

                if (!(key in pictures.value)) {
                    pictures.value[key] = null;
                    pictures.value[key] = await waveOf(
                        piece.source,
                        piece.from,
                        piece.to,
                        360,
                    ).catch(() => null);
                }

                continue;
            }

            if (!missing.length) {
                continue;
            }

            for (const t of missing) {
                pictures.value[`${piece.source}@${t}`] = null;
            }

            try {
                const drawn = await framesOf(piece.source, missing, 120);
                missing.forEach(
                    (t, at) =>
                        (pictures.value[`${piece.source}@${t}`] =
                            drawn[at] ?? null),
                );
            } catch {
                // Shown plain: the timeline works without them
            }
        }
    },
    { immediate: true },
);

// ------------------------------------------------------------ Moving the playhead
const line = ref<HTMLElement | null>(null);
let dragging = false;

function at(event: PointerEvent): number {
    const rect = line.value!.getBoundingClientRect();

    return (
        Math.min(1, Math.max(0, (event.clientX - rect.left) / rect.width)) *
        length.value
    );
}

function pieceAt(t: number): number {
    let start = 0;

    for (const n of props.edit.pieces.keys()) {
        start += held(props.edit.pieces, n);

        if (t < start) {
            return n;
        }
    }

    return props.edit.pieces.length - 1;
}

function down(event: PointerEvent) {
    dragging = true;
    (event.currentTarget as Element).setPointerCapture(event.pointerId);
    move(event);
}

function move(event: PointerEvent) {
    if (!dragging) {
        return;
    }

    const t = at(event);
    emit('seek', t);
    emit('choose', pieceAt(t));
}
</script>

<template>
    <div class="space-y-1 select-none" data-test="video-timeline">
        <div
            ref="line"
            class="relative h-14 touch-none overflow-hidden rounded-md border"
            @pointerdown="down"
            @pointermove="move"
            @pointerup="dragging = false"
            @pointercancel="dragging = false"
        >
            <div class="flex h-full">
                <div
                    v-for="(piece, n) in edit.pieces"
                    :key="n"
                    class="relative flex h-full min-w-0 overflow-hidden border-r border-black/40 last:border-r-0"
                    :style="{ width: share(held(edit.pieces, n)) }"
                    data-test="video-piece"
                >
                    <div
                        v-if="piece.card"
                        class="flex h-full w-full items-center justify-center truncate bg-slate-800 px-1 text-[11px] font-semibold text-white"
                        data-test="media-piece-card"
                    >
                        {{ piece.card.text }}
                    </div>
                    <img
                        v-if="
                            videos[piece.source] &&
                            !videos[piece.source].info.video
                        "
                        :src="
                            pictures[
                                `${piece.source}~${piece.from}~${piece.to}`
                            ] ?? undefined
                        "
                        alt=""
                        class="h-full w-full bg-neutral-900 object-fill"
                        :class="
                            !pictures[
                                `${piece.source}~${piece.from}~${piece.to}`
                            ] && 'opacity-0'
                        "
                        data-test="media-piece-wave"
                    />
                    <img
                        v-for="t in videos[piece.source]?.info.video
                            ? timesOf(piece.from, piece.to)
                            : []"
                        :key="t"
                        :src="pictures[`${piece.source}@${t}`] ?? undefined"
                        alt=""
                        class="bg-muted h-full min-w-0 flex-1 object-cover"
                        :class="
                            !pictures[`${piece.source}@${t}`] && 'invisible'
                        "
                    />
                    <span
                        class="absolute bottom-0.5 left-1 rounded bg-black/60 px-1 text-[10px] text-white tabular-nums"
                        >{{ clock(lasts(piece))
                        }}{{ piece.speed !== 1 ? ` · ${piece.speed}×` : ''
                        }}{{ piece.mute ? ' · muted' : '' }}</span
                    >
                    <span
                        v-if="overlap(edit.pieces, n) > 0"
                        class="pointer-events-none absolute inset-y-0 right-0 w-1.5 bg-amber-300/80"
                        data-test="video-transition-mark"
                    />
                    <span
                        v-if="n === chosen"
                        class="ring-primary pointer-events-none absolute inset-0 ring-2 ring-inset"
                    />
                </div>
            </div>
            <span
                class="pointer-events-none absolute inset-y-0 w-0.5 -translate-x-1/2 bg-amber-400 shadow"
                :style="{ left: share(Math.min(time, length)) }"
                data-test="video-playhead"
            />
        </div>
        <!-- The words, where each shows -->
        <div v-if="edit.texts.length" class="relative h-4">
            <button
                v-for="(words, n) in edit.texts"
                :key="n"
                type="button"
                class="absolute top-0 h-4 min-w-1 truncate rounded px-1 text-left text-[10px] leading-4"
                :class="
                    n === chosenWords
                        ? 'bg-primary text-primary-foreground'
                        : 'bg-sky-500/20 text-sky-800 dark:text-sky-200'
                "
                :style="{
                    left: share(Math.min(words.from, length)),
                    width: share(
                        Math.max(0, Math.min(words.to, length) - words.from),
                    ),
                }"
                :title="words.text"
                data-test="video-words-bar"
                @click="emit('chooseWords', n)"
            >
                {{ words.text }}
            </button>
        </div>
        <p
            v-if="edit.pieces.some((_, n) => overlap(edit.pieces, n) > 0)"
            class="text-muted-foreground text-xs"
            data-test="video-transition-hint"
        >
            The preview shows a hard cut at each transition. The saved video has
            the transition.
        </p>
    </div>
</template>
