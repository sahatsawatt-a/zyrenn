<script setup lang="ts">
import { useResizeObserver } from '@vueuse/core';
import { Music } from '@lucide/vue';
import { computed, onBeforeUnmount, onMounted, ref, useId, watch } from 'vue';
import { isNeutral, saturationMatrix, tables } from '@/lib/mediaGrade.mjs';
import { ASPECTS, backgroundOf, held, overlap, total } from '@/lib/mediaEdit';
import type { EditorMedia, MediaEdit } from '@/lib/mediaEdit';

// The edit played as it will be made: each piece of its video one after
// another at its speed, cut to the frame (as the video service cuts it:
// covering the frame, the cut centred where it says), its words on it, its
// fades and its music -- by the browser's own video, so nothing is made
// until it is saved. A transition plays as a plain cut where it starts, the
// next piece's own time still right; the timeline says so. A piece's colour is drawn by an SVG filter from the same
// tables the video service makes it with (lib/mediaGrade.mjs).

const props = defineProps<{
    edit: MediaEdit;
    videos: Record<string, EditorMedia>;
}>();
const time = defineModel<number>('time', { required: true });
const playing = defineModel<boolean>('playing', { required: true });

const player = ref<HTMLVideoElement | null>(null);
const music = ref<HTMLAudioElement | null>(null);
const area = ref<HTMLElement | null>(null);
const box = ref({ width: 0, height: 0 });

const length = computed(() => total(props.edit.pieces));
const starts = computed(() => {
    let at = 0;

    return props.edit.pieces.map((_, n) => {
        const start = at;
        at += held(props.edit.pieces, n);

        return start;
    });
});

/** The piece showing at `t`, and how far into the edit it starts. */
function pieceAt(t: number): number {
    const at = starts.value.findIndex(
        (start, n) => t < start + held(props.edit.pieces, n) - 0.001,
    );

    return at === -1 ? props.edit.pieces.length - 1 : at;
}

// ------------------------------------------------------------ The frame
// The frame is the first video's, as the media service makes it; a sound alone shows wide
const first = computed(
    () =>
        props.edit.pieces
            .map((piece) => props.videos[piece.source]?.info)
            .find((info) => info?.video) ?? null,
);
const ratio = computed(
    () =>
        ASPECTS[props.edit.frame.aspect] ??
        (first.value ? first.value.width / first.value.height : 16 / 9),
);

useResizeObserver(area, ([entry]) => {
    const { width, height } = entry.contentRect;
    box.value =
        width / height > ratio.value
            ? { width: height * ratio.value, height }
            : { width, height: width / ratio.value };
});
watch(ratio, () => {
    const el = area.value;

    if (el) {
        const { width, height } = el.getBoundingClientRect();
        box.value =
            width / height > ratio.value
                ? { width: height * ratio.value, height }
                : { width, height: width / ratio.value };
    }
});

// ------------------------------------------------------------ Playing
const showing = ref(-1);
let frame = 0;
// A title card showing: no video of its own, so its own clock -- the moment
// (performance.now()) it would have begun, had it been played from its start
const card = computed(() => props.edit.pieces[showing.value]?.card ?? null);
let cardBegan = 0;
// A sound playing: no picture of its own, so it says what it is
const sound = ref<string | null>(null);

async function show(at: number, offset: number) {
    const el = player.value;
    const piece = props.edit.pieces[at];

    // A title card: the video stopped and hidden, the card timed by itself
    if (piece?.card && el) {
        el.pause();
        showing.value = at;
        sound.value = null;
        cardBegan = performance.now() - offset * 1000;

        return;
    }

    const video = piece ? props.videos[piece.source] : null;

    if (!el || !piece || !video) {
        return;
    }

    if (!el.src.endsWith(video.url)) {
        el.src = video.url;
        await new Promise((done) =>
            el.addEventListener('loadedmetadata', done, { once: true }),
        );
    }

    showing.value = at;
    sound.value = video.info.video ? null : video.name;
    el.playbackRate = piece.speed;
    el.muted = piece.mute || props.edit.sound.own === 0;
    el.volume = Math.min(
        1,
        props.edit.sound.own * 10 ** ((piece.gain ?? 0) / 20),
    );
    el.currentTime = piece.from + offset * piece.speed;
}

/** Shown at `t` of the edit, still. */
async function seek(t: number) {
    const at = pieceAt(t);
    await show(at, Math.max(0, t - starts.value[at]));
}

function follow() {
    const el = player.value;
    const piece = props.edit.pieces[showing.value];

    if (!el || !piece || !playing.value) {
        return;
    }

    // A card: along by its own clock, then on to the next piece
    if (piece.card) {
        const into = (performance.now() - cardBegan) / 1000;
        time.value = Math.min(length.value, starts.value[showing.value] + into);

        if (into >= held(props.edit.pieces, showing.value)) {
            if (showing.value + 1 < props.edit.pieces.length) {
                void show(showing.value + 1, 0).then(() =>
                    props.edit.pieces[showing.value]?.card
                        ? undefined
                        : el.play(),
                );
            } else {
                playing.value = false;
                time.value = length.value;
            }
        }

        frame = requestAnimationFrame(follow);

        return;
    }

    time.value = Math.min(
        length.value,
        starts.value[showing.value] +
            (el.currentTime - piece.from) / piece.speed,
    );

    const into = overlap(props.edit.pieces, showing.value) * piece.speed;

    if (el.currentTime >= piece.to - into - 0.03 || el.ended) {
        if (showing.value + 1 < props.edit.pieces.length) {
            void show(showing.value + 1, 0).then(() => el.play());
        } else {
            playing.value = false;
            time.value = length.value;
        }
    }

    frame = requestAnimationFrame(follow);
}

watch(playing, async (now) => {
    const el = player.value;

    if (!el) {
        return;
    }

    if (now) {
        // From the start again once at the end
        if (time.value >= length.value - 0.05) {
            time.value = 0;
        }

        await seek(time.value);

        if (!card.value) {
            await el.play().catch(() => (playing.value = false));
        }

        playMusic();
        frame = requestAnimationFrame(follow);
    } else {
        el.pause();
        music.value?.pause();
        cancelAnimationFrame(frame);
    }
});

// Moved by the timeline while still: shown there
watch(time, (now, before) => {
    if (!playing.value && Math.abs(now - before) > 0.001) {
        void seek(now);
    }
});

// The edit changed under it: shown again where it is. Its colour is not a
// reason: a filter redraws by itself, and seeking at each step of a slider flickers
watch(
    () =>
        JSON.stringify(props.edit.pieces.map(({ grade: _, ...rest }) => rest)) +
        props.edit.sound.own,
    () => {
        if (!playing.value) {
            void seek(Math.min(time.value, length.value));
        }
    },
);

const musicUrl = computed(() =>
    props.edit.sound.music
        ? (props.videos[props.edit.sound.music]?.url ?? null)
        : null,
);

function playMusic() {
    const el = music.value;

    if (!el || !musicUrl.value) {
        return;
    }

    el.volume = Math.min(1, props.edit.sound.music_volume);
    el.currentTime = el.duration ? time.value % el.duration : 0;
    void el.play().catch(() => {});
}

// Shown where the playhead is from the start, not only once it moves
onMounted(() => void seek(time.value));
onBeforeUnmount(() => cancelAnimationFrame(frame));

// ------------------------------------------------------------ Its colour
const filterId = useId();
const grade = computed(() => {
    const now = props.edit.pieces[showing.value]?.grade;

    return isNeutral(now) ? null : now!;
});
const channels = computed(() =>
    grade.value ? tables(grade.value).map((table) => table.join(' ')) : [],
);
const saturation = computed(() =>
    saturationMatrix(grade.value?.saturation ?? 1).join(' '),
);

// ------------------------------------------------------------ On it
const shownWords = computed(() =>
    props.edit.texts.filter(
        (words) => time.value >= words.from && time.value < words.to,
    ),
);
const short = computed(() => Math.min(box.value.width, box.value.height));

// The fades, while it plays: still, it shows what is there to see
const dark = computed(() => {
    const t = time.value;

    if (!playing.value) {
        return 0;
    }

    const { in: fadeIn, out } = props.edit.fade;

    if (fadeIn > 0 && t < fadeIn) {
        return 1 - t / fadeIn;
    }

    if (out > 0 && t > length.value - out) {
        return Math.min(1, (t - (length.value - out)) / out);
    }

    return 0;
});

defineExpose({ seek });
</script>

<template>
    <div
        ref="area"
        class="flex size-full items-center justify-center overflow-hidden rounded-md bg-black"
        data-test="video-preview"
    >
        <div
            class="relative overflow-hidden"
            :style="{ width: `${box.width}px`, height: `${box.height}px` }"
        >
            <video
                ref="player"
                class="size-full"
                :class="card ? 'invisible' : ''"
                :style="{
                    objectFit:
                        edit.frame.fit === 'contain' ? 'contain' : 'cover',
                    backgroundColor: backgroundOf(edit),
                    objectPosition: `${edit.frame.x * 100}% ${edit.frame.y * 100}%`,
                    filter: grade ? `url(#${filterId})` : undefined,
                }"
                playsinline
                preload="auto"
                @loadeddata="!playing && seek(time)"
            />
            <!-- sRGB: the tables are of values as stored, not of linear light -->
            <svg
                v-if="grade"
                class="absolute size-0"
                aria-hidden="true"
                data-test="video-preview-grade"
            >
                <filter
                    :id="filterId"
                    x="0"
                    y="0"
                    width="100%"
                    height="100%"
                    color-interpolation-filters="sRGB"
                >
                    <feComponentTransfer>
                        <feFuncR type="table" :tableValues="channels[0]" />
                        <feFuncG type="table" :tableValues="channels[1]" />
                        <feFuncB type="table" :tableValues="channels[2]" />
                    </feComponentTransfer>
                    <feColorMatrix type="matrix" :values="saturation" />
                </filter>
            </svg>
            <div
                v-for="(words, at) in shownWords"
                :key="at"
                class="pointer-events-none absolute inset-x-0 flex justify-center"
                :class="{
                    'top-[7%]': words.place === 'top',
                    'top-1/2 -translate-y-1/2': words.place === 'middle',
                    'bottom-[8%]': words.place === 'bottom',
                }"
                data-test="video-preview-words"
            >
                <span
                    class="max-w-[86%] text-center leading-tight whitespace-pre-wrap text-white"
                    :class="
                        words.style === 'title'
                            ? 'font-bold [text-shadow:3px_3px_0_rgb(0_0_0/0.7)]'
                            : 'bg-black/65'
                    "
                    :style="{
                        fontSize: `${short / (words.style === 'title' ? 10 : 19)}px`,
                        padding:
                            words.style === 'title'
                                ? undefined
                                : `${short / 19 / 3}px ${short / 19 / 1.8}px`,
                    }"
                    >{{ words.text }}</span
                >
            </div>
            <!-- A title card: its words in the middle, on the background -->
            <div
                v-if="card"
                class="pointer-events-none absolute inset-0 flex items-center justify-center p-[6%] text-center font-bold whitespace-pre-wrap text-white"
                :style="{
                    backgroundColor: backgroundOf(edit),
                    fontSize: `${short / 12}px`,
                }"
                data-test="media-preview-card"
            >
                {{ card.text }}
            </div>
            <div
                v-if="sound"
                class="pointer-events-none absolute inset-0 flex flex-col items-center justify-center gap-2 bg-neutral-900 p-4 text-center text-white/80"
                data-test="media-preview-sound"
            >
                <Music class="size-8" />
                <span class="max-w-full truncate text-sm">{{ sound }}</span>
            </div>
            <div
                class="pointer-events-none absolute inset-0 bg-black"
                :style="{ opacity: dark }"
            />
        </div>
        <audio
            v-if="musicUrl"
            ref="music"
            :src="musicUrl"
            loop
            preload="auto"
        />
    </div>
</template>
