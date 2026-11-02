<script setup lang="ts">
import RangeField from '@/components/common/RangeField.vue';
import Tip from '@/components/common/Tip.vue';
import {
    RATES,
    SKIP,
    clock,
    remember,
    remembered,
} from '@/components/media/playback';
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuRadioGroup,
    DropdownMenuRadioItem,
    DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import {
    Gauge,
    Loader2,
    Pause,
    Play,
    RotateCcw,
    RotateCw,
    Volume1,
    Volume2,
    VolumeX,
} from '@lucide/vue';
import { computed, ref, watch } from 'vue';

// The app's one sound player, the video player's partner where there is
// nothing to look at: a recording in the Drive, read beside its transcript.
// One bar -- play, a skip either way, where it is, speed and volume, which
// it remembers with the video player -- over a timeline that shows the
// moment under the pointer. Whoever holds it can send it to a moment
// (seek) and hears where it has got to (timeupdate).

const props = defineProps<{ src: string }>();

const emit = defineEmits<{ timeupdate: [seconds: number] }>();

const sound = ref<HTMLAudioElement | null>(null);
const playing = ref(false);
const waiting = ref(false);
const now = ref(0);
const length = ref(0);
const loaded = ref(0);
const volume = ref(1);
const muted = ref(false);
const rate = ref(1);
const failed = ref(false);

// ------------------------------------------------------------ Playing
const play = () => sound.value?.play().catch(() => {});
const pause = () => sound.value?.pause();
const toggle = () => (sound.value?.paused ? play() : pause());

/** To `seconds` in, within the recording. */
function seek(seconds: number) {
    const s = sound.value;

    if (!s) return;

    const end = Number.isFinite(s.duration) ? s.duration : seconds;
    s.currentTime = Math.min(Math.max(0, seconds), end);
    now.value = s.currentTime;
}

const skip = (by: number) => seek((sound.value?.currentTime ?? 0) + by);

/** From `seconds` in, playing. */
function playFrom(seconds: number) {
    seek(seconds);
    void play();
}

defineExpose({ seek, playFrom, pause });

function setVolume(value: number) {
    const s = sound.value;

    if (!s) return;

    s.volume = Math.min(1, Math.max(0, value));
    s.muted = s.volume === 0;
}

const toggleMute = () => {
    const s = sound.value;

    if (!s) return;

    s.muted = !s.muted;

    if (!s.muted && s.volume === 0) s.volume = 0.5;
};

function setRate(value: unknown) {
    if (sound.value) sound.value.playbackRate = Number(value);
}

const volumeIcon = computed(() =>
    muted.value || volume.value === 0
        ? VolumeX
        : volume.value < 0.5
          ? Volume1
          : Volume2,
);

// The recording's own events, mirrored for the controls
function onMeta() {
    const s = sound.value;

    if (!s) return;

    length.value = Number.isFinite(s.duration) ? s.duration : 0;
    s.volume = remembered('volume', 1);
    s.muted = remembered('muted', 0) === 1;
    s.playbackRate = remembered('rate', 1);
}

function onTime() {
    const s = sound.value;

    if (!s) return;

    now.value = s.currentTime;

    if (s.buffered.length) {
        loaded.value = s.buffered.end(s.buffered.length - 1);
    }

    emit('timeupdate', s.currentTime);
}

function onVolume() {
    const s = sound.value;

    if (!s) return;

    volume.value = s.volume;
    muted.value = s.muted;
    remember('volume', s.volume);
    remember('muted', s.muted ? 1 : 0);
}

function onRate() {
    if (!sound.value) return;

    rate.value = sound.value.playbackRate;
    remember('rate', rate.value);
}

watch(
    () => props.src,
    () => {
        now.value = 0;
        length.value = 0;
        failed.value = false;
    },
);

// ------------------------------------------------------------ Timeline
const bar = ref<HTMLDivElement | null>(null);
const scrubbing = ref(false);
const hoverAt = ref<number | null>(null);
let wasPlaying = false;

const fraction = (x: number) => {
    const box = bar.value!.getBoundingClientRect();

    return Math.min(1, Math.max(0, (x - box.left) / box.width));
};

function barMove(event: PointerEvent) {
    if (!length.value || !bar.value) return;

    const at = fraction(event.clientX) * length.value;
    hoverAt.value = at;

    if (scrubbing.value) seek(at);
}

function barDown(event: PointerEvent) {
    if (!length.value) return;

    scrubbing.value = true;
    wasPlaying = !(sound.value?.paused ?? true);
    pause();
    (event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
    seek(fraction(event.clientX) * length.value);
}

function barUp() {
    if (!scrubbing.value) return;

    scrubbing.value = false;

    if (wasPlaying) void play();
}

const share = (seconds: number) =>
    `${length.value ? (seconds / length.value) * 100 : 0}%`;

// ------------------------------------------------------------ Keys
// The ones the video player answers to, while the player has the keyboard
function onKey(event: KeyboardEvent) {
    if (event.metaKey || event.ctrlKey || event.altKey) return;

    // A button of its own answers Space and Enter itself
    if (
        event.target !== event.currentTarget &&
        ['Enter', ' '].includes(event.key)
    ) {
        return;
    }

    const keys: Record<string, () => void> = {
        ' ': toggle,
        k: toggle,
        j: () => skip(-SKIP),
        l: () => skip(SKIP),
        ArrowLeft: () => skip(-5),
        ArrowRight: () => skip(5),
        m: toggleMute,
        Home: () => seek(0),
        End: () => seek(length.value),
    };

    if (keys[event.key]) {
        keys[event.key]();
        event.preventDefault();
        event.stopPropagation();
    }
}
</script>

<template>
    <div
        class="bg-muted/50 rounded-xl border px-3 pt-2.5 pb-2 outline-none focus-visible:ring-2 focus-visible:ring-sky-400"
        tabindex="0"
        data-test="sound-player"
        @keydown="onKey"
    >
        <audio
            ref="sound"
            :src="src"
            preload="metadata"
            class="hidden"
            @loadedmetadata="onMeta"
            @durationchange="onMeta"
            @timeupdate="onTime"
            @progress="onTime"
            @play="playing = true"
            @pause="playing = false"
            @ended="playing = false"
            @waiting="waiting = true"
            @playing="waiting = false"
            @canplay="waiting = false"
            @volumechange="onVolume"
            @ratechange="onRate"
            @error="failed = true"
        />

        <p v-if="failed" class="text-destructive py-2 text-sm">
            This browser can’t play the recording. Download it to listen.
        </p>

        <template v-else>
            <!-- Timeline -->
            <div
                ref="bar"
                class="group/bar relative flex h-5 cursor-pointer touch-none items-center"
                role="slider"
                tabindex="-1"
                aria-label="Seek"
                :aria-valuemin="0"
                :aria-valuemax="Math.round(length)"
                :aria-valuenow="Math.round(now)"
                :aria-valuetext="`${clock(now)} of ${clock(length)}`"
                data-test="sound-bar"
                @pointermove="barMove"
                @pointerdown="barDown"
                @pointerup="barUp"
                @pointercancel="barUp"
                @pointerleave="!scrubbing && (hoverAt = null)"
            >
                <div
                    class="bg-foreground/10 relative h-1.5 w-full overflow-hidden rounded-full"
                >
                    <div
                        class="bg-foreground/15 absolute inset-y-0 left-0"
                        :style="{ width: share(loaded) }"
                    />
                    <div
                        v-if="hoverAt !== null"
                        class="bg-foreground/15 absolute inset-y-0 left-0"
                        :style="{ width: share(hoverAt) }"
                    />
                    <div
                        class="absolute inset-y-0 left-0 bg-sky-500"
                        :style="{ width: share(now) }"
                    />
                </div>
                <span
                    class="absolute size-3 -translate-x-1/2 rounded-full bg-sky-500 shadow transition-transform"
                    :class="scrubbing ? 'scale-125' : ''"
                    :style="{ left: share(now) }"
                />
                <span
                    v-if="hoverAt !== null"
                    class="bg-popover text-popover-foreground pointer-events-none absolute bottom-5 -translate-x-1/2 rounded border px-1.5 py-0.5 text-xs tabular-nums shadow"
                    :style="{ left: share(hoverAt) }"
                    >{{ clock(hoverAt) }}</span
                >
            </div>

            <!-- Buttons -->
            <div class="mt-1 flex items-center gap-1 text-sm">
                <Tip :text="playing ? 'Pause (k)' : 'Play (k)'">
                    <button
                        type="button"
                        class="bg-primary text-primary-foreground hover:bg-primary/90 inline-flex size-9 shrink-0 cursor-pointer items-center justify-center rounded-full focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-sky-400"
                        :aria-label="playing ? 'Pause (k)' : 'Play (k)'"
                        data-test="sound-play"
                        @click="toggle"
                    >
                        <Loader2
                            v-if="playing && waiting"
                            class="size-4 animate-spin"
                        />
                        <Pause
                            v-else-if="playing"
                            class="size-4 fill-current"
                        />
                        <Play
                            v-else
                            class="size-4 translate-x-px fill-current"
                        />
                    </button>
                </Tip>
                <Tip :text="`Back ${SKIP} s (j)`">
                    <button
                        type="button"
                        class="sp-btn"
                        :aria-label="`Back ${SKIP} seconds (j)`"
                        @click="skip(-SKIP)"
                    >
                        <RotateCcw class="size-4" />
                    </button>
                </Tip>
                <Tip :text="`On ${SKIP} s (l)`">
                    <button
                        type="button"
                        class="sp-btn"
                        :aria-label="`On ${SKIP} seconds (l)`"
                        @click="skip(SKIP)"
                    >
                        <RotateCw class="size-4" />
                    </button>
                </Tip>
                <span
                    class="text-muted-foreground ml-1 shrink-0 text-xs tabular-nums"
                    data-test="sound-time"
                    >{{ clock(now) }} / {{ clock(length) }}</span
                >

                <div class="ml-auto flex items-center gap-1">
                    <!-- The tip round the whole menu, so the menu keeps its anchor -->
                    <Tip text="Speed">
                        <span>
                            <DropdownMenu>
                                <DropdownMenuTrigger as-child>
                                    <button
                                        type="button"
                                        class="sp-btn gap-1 px-1.5 text-xs tabular-nums"
                                        aria-label="Speed"
                                        data-test="sound-speed"
                                    >
                                        <Gauge
                                            v-if="rate === 1"
                                            class="size-4"
                                        />
                                        <template v-else>{{ rate }}×</template>
                                    </button>
                                </DropdownMenuTrigger>
                                <DropdownMenuContent align="end">
                                    <DropdownMenuRadioGroup
                                        :model-value="String(rate)"
                                        @update:model-value="setRate"
                                    >
                                        <DropdownMenuRadioItem
                                            v-for="one in RATES"
                                            :key="one"
                                            :value="String(one)"
                                        >
                                            {{
                                                one === 1 ? 'Normal' : `${one}×`
                                            }}
                                        </DropdownMenuRadioItem>
                                    </DropdownMenuRadioGroup>
                                </DropdownMenuContent>
                            </DropdownMenu>
                        </span>
                    </Tip>
                    <div class="group/vol flex items-center">
                        <Tip :text="muted ? 'Unmute (m)' : 'Mute (m)'">
                            <button
                                type="button"
                                class="sp-btn"
                                :aria-label="muted ? 'Unmute (m)' : 'Mute (m)'"
                                @click="toggleMute"
                            >
                                <component :is="volumeIcon" class="size-4" />
                            </button>
                        </Tip>
                        <!-- A phone's own buttons set how loud -->
                        <RangeField
                            :model-value="muted ? 0 : volume"
                            label="Volume"
                            :min="0"
                            :max="1"
                            :step="0.05"
                            :format="false"
                            class="hidden w-16 sm:flex"
                            @update:model-value="setVolume($event)"
                        />
                    </div>
                </div>
            </div>
        </template>
    </div>
</template>

<style scoped>
.sp-btn {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    min-width: 2rem;
    height: 2rem;
    border-radius: 0.375rem;
    cursor: pointer;
}
/* Only under a mouse: a finger's last tap would keep it lit */
@media (hover: hover) {
    .sp-btn:hover {
        background-color: var(--accent);
    }
}
.sp-btn:focus-visible {
    outline: 2px solid rgb(56 189 248);
    outline-offset: 1px;
}
/* A finger needs more room than a pointer */
@media (pointer: coarse) {
    .sp-btn {
        min-width: 2.5rem;
        height: 2.5rem;
    }
}
</style>
