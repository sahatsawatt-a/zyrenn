<script setup lang="ts">
import {
    AudioLines,
    CloudRain,
    Drum,
    FileMusic,
    HardDrive,
    Headphones,
    KeyboardMusic,
    Pencil,
    Plus,
    Settings2,
    Shuffle,
    TextQuote,
    Trash2,
    Upload,
    Volume2,
    VolumeX,
} from '@lucide/vue';
import { useElementSize } from '@vueuse/core';
import { toast } from 'vue-sonner';
import { computed, ref, useTemplateRef } from 'vue';
import RightClickMenu from '@/components/common/RightClickMenu.vue';
import RangeField from '@/components/common/RangeField.vue';
import { Button } from '@/components/ui/button';
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuSeparator,
    DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
    Popover,
    PopoverContent,
    PopoverTrigger,
} from '@/components/ui/popover';
import {
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
    SelectValue,
} from '@/components/ui/select';
import {
    DRUMS,
    INSTRUMENTS,
    SAMPLED,
    heard,
    newTrack,
    songBeats,
    takeBeats,
} from '../lib/song';
import type { SongContent, Track, TrackKind } from '../lib/song';
import type { StudioPlan } from '../composables/useStudio';
import BarRuler from './BarRuler.vue';
import Playhead from './Playhead.vue';
import SoundSource from './SoundSource.vue';
import type { DriveFile } from '@/lib/drive';
import { useLevel } from '../composables/useLevel';
import { humanize } from '../lib/edits';
import { tempoAt } from '../lib/tempo';
import { readMidi } from '../lib/midi';

// The song's tracks, one a row: its name with mute and solo, behind its
// cog its instrument, loudness, side and Delete; beside it the track over
// the whole song, its notes as marks, and where the song is now. A row
// picked is the one the editor below and the keys play.
const props = defineProps<{
    content: SongContent;
    selected: string | null;
    studio: StudioPlan;
    editable: boolean;
}>();

const emit = defineEmits<{ select: [id: string]; lyrics: [] }>();

// Simple shows what a song needs; Full every setting
const full = computed(() => useLevel().value !== 'simple');

// ---- the words' lane: each placed line dragged to where it starts ----
let moving: { line: { t: number | null }; x: number; t: number } | null = null;

const startMove = (event: PointerEvent, line: { t: number | null }) => {
    if (!props.editable || line.t === null) {
        return;
    }

    (event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
    moving = { line, x: event.clientX, t: line.t };
};

const move = (event: PointerEvent) => {
    if (moving) {
        const t = moving.t + (event.clientX - moving.x) / px.value;
        moving.line.t = Math.max(
            0,
            Math.min(songBeats(props.content) - 0.25, Math.round(t * 4) / 4),
        );
    }
};

const endMove = () => {
    if (moving) {
        // Kept in time order, as a song keeps them
        props.content.lyrics.sort(
            (a, b) => (a.t ?? Infinity) - (b.t ?? Infinity),
        );
    }

    moving = null;
};

// The whole song across the box, a beat as wide as fits -- 3 to 24 px --
// so a long song is seen whole; past that the box scrolls
const box = useTemplateRef<HTMLElement>('box');
const { width: boxWidth } = useElementSize(box);
const px = computed(() =>
    Math.min(
        24,
        Math.max(3, (boxWidth.value - 178) / songBeats(props.content)),
    ),
);
const width = computed(() => songBeats(props.content) * px.value);

const add = (kind: TrackKind, name?: string) => {
    const track = newTrack(kind, props.content.tracks);
    track.name = name || track.name;
    props.content.tracks.push(track);
    emit('select', track.id);

    return track;
};

// ---- a new layer holding a sound file, once the file proves to be sound ----
const source = useTemplateRef<InstanceType<typeof SoundSource>>('source');

const addSound = (sound: File | DriveFile) =>
    props.studio.takes.addSound(
        // Named for the file, without its ending
        () => add('audio', sound.name.replace(/\.[^.]+$/, '').slice(0, 60)).id,
        sound,
        props.studio.startAt.value,
    );

// ---- tracks from a MIDI file ----
const midiInput = useTemplateRef<HTMLInputElement>('midiInput');

/**
 * A MIDI file's tracks added to the song; its tempo and beats taken too
 * while the song has no notes of its own yet.
 */
const importMidi = async (event: Event) => {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';

    if (!file) {
        return;
    }

    try {
        const read = readMidi(new Uint8Array(await file.arrayBuffer()));

        if (!read.tracks.length) {
            toast.info('That MIDI file has no notes.');

            return;
        }

        const empty = !props.content.tracks.some((one) => one.notes?.length);

        if (empty) {
            props.content.tempo = read.tempo;
            props.content.beats = read.beats;
        }

        props.content.bars = Math.max(
            props.content.bars,
            Math.min(256, read.bars),
        );

        for (const one of read.tracks.slice(
            0,
            24 - props.content.tracks.length,
        )) {
            const track = newTrack(one.kind, props.content.tracks);
            track.pedal = one.pedal;
            Object.assign(track, {
                name: one.name,
                instrument: one.instrument,
                notes: one.notes,
            });
            props.content.tracks.push(track);
        }

        toast.success(`${read.tracks.length} tracks from ${file.name}.`);
    } catch (error) {
        toast.error((error as Error).message || 'That file couldn’t be read.');
    }
};

/** Its notes a little early or late, louder or softer, as a person plays. */
const loosen = (track: Track) => {
    track.notes = humanize(
        track.notes ?? [],
        props.content.beats,
        props.content.bars,
        0.5,
        0.5,
        (beat) => tempoAt(props.content, beat),
        track.kind === 'drums',
    );
    toast.success(`${track.name} loosened. Ctrl+Z takes it back.`);
};

const remove = (track: Track) => {
    const at = props.content.tracks.indexOf(track);
    props.content.tracks.splice(at, 1);

    if (props.selected === track.id) {
        const next = props.content.tracks[Math.max(0, at - 1)];

        if (next) {
            emit('select', next.id);
        }
    }
};

/** A note's place in its row, top to bottom, as a fraction. */
const rowOf = (track: Track) => {
    if (track.kind === 'drums') {
        return (p: number) => {
            const at = DRUMS.findIndex((drum) => drum.p === p);

            return (at < 0 ? DRUMS.length - 1 : at) / DRUMS.length;
        };
    }

    const pitches = (track.notes ?? []).map((note) => note.p);
    const low = Math.min(...pitches, 60) - 2;
    const high = Math.max(...pitches, 72) + 2;

    return (p: number) => (high - p) / (high - low);
};

/**
 * Each track over the whole song as one path -- a mark a note, a block a
 * take -- worked out once when the song changes: a long song's thousands of
 * notes are one element a track, not one each, and picking a track draws
 * none of them again.
 */
const drawn = computed(() => {
    const paths = new Map<string, string>();
    const height = 40;

    for (const track of props.content.tracks) {
        let d = '';

        if (track.kind === 'noise') {
            // The whole song long: it has no notes to mark
            d = `M0 ${height * 0.3}h${width.value}v${height * 0.4}h-${width.value}z`;
        } else if (track.kind === 'audio') {
            for (const take of track.takes ?? []) {
                const x = take.at * px.value;
                const w = Math.max(
                    2,
                    takeBeats(props.content, take) * px.value - 1,
                );
                d += `M${x.toFixed(1)} 0h${w.toFixed(1)}v${height}h${(-w).toFixed(1)}Z`;
            }
        } else {
            const row = rowOf(track);

            for (const note of track.notes ?? []) {
                const x = note.t * px.value;
                const w = Math.max(1.5, note.d * px.value - 1);
                const y = row(note.p) * (height - 4);
                d += `M${x.toFixed(1)} ${y.toFixed(1)}h${w.toFixed(1)}v3h${(-w).toFixed(1)}Z`;
            }
        }

        paths.set(track.id, d);
    }

    return paths;
});

/** Lines of words with no place yet: they won't show until they have one. */
const waitingLines = computed(
    () => (props.content.lyrics ?? []).filter((line) => line.t === null).length,
);

// A track right-clicked: mute, solo or take it away, from the app's menu
const menu = ref<InstanceType<typeof RightClickMenu> | null>(null);
const menuFor = ref<Track | null>(null);

function rightClicked(event: MouseEvent, track: Track) {
    menuFor.value = track;
    menu.value?.openAt(event);
}
</script>

<template>
    <div
        ref="box"
        class="overflow-x-auto rounded-lg border"
        data-test="music-tracks"
    >
        <div
            class="relative [--track-head:11rem] sm:[--track-head:15rem]"
            :style="{ minWidth: `calc(var(--track-head) + ${width}px)` }"
        >
            <div class="flex border-b">
                <div
                    class="bg-background sticky left-0 z-10 w-(--track-head) shrink-0 border-r"
                />
                <BarRuler
                    :bars="content.bars"
                    :beats="content.beats"
                    :px="px"
                    :start="studio.startAt.value"
                    :loop="studio.loop.value"
                    :sections="content.sections"
                    @seek="studio.seek"
                    @loop="studio.loopRange"
                />
            </div>
            <div
                v-for="track in content.tracks"
                :key="track.id"
                class="flex border-b last:border-b-0"
                :class="{ 'bg-accent/50': track.id === selected }"
                data-test="music-track"
                :data-track="track.id"
                @contextmenu="rightClicked($event, track)"
                :aria-current="track.id === selected ? 'true' : undefined"
            >
                <!-- Its name, mute and solo, and the rest behind the cog -->
                <div
                    class="bg-background sticky left-0 z-10 flex w-(--track-head) shrink-0 items-center gap-1 border-r px-2 py-1.5 max-sm:flex-wrap"
                    :class="{ 'bg-accent': track.id === selected }"
                >
                    <button
                        type="button"
                        class="flex min-w-0 flex-1 cursor-pointer items-center gap-1.5 text-left text-sm max-sm:basis-full"
                        data-test="music-track-pick"
                        @click="emit('select', track.id)"
                    >
                        <Drum
                            v-if="track.kind === 'drums'"
                            class="text-muted-foreground size-4 shrink-0 max-sm:hidden"
                        />
                        <AudioLines
                            v-else-if="track.kind === 'audio'"
                            class="text-muted-foreground size-4 shrink-0 max-sm:hidden"
                        />
                        <CloudRain
                            v-else-if="track.kind === 'noise'"
                            class="text-muted-foreground size-4 shrink-0 max-sm:hidden"
                        />
                        <KeyboardMusic
                            v-else
                            class="text-muted-foreground size-4 shrink-0 max-sm:hidden"
                        />
                        <span
                            class="line-clamp-2 leading-tight font-medium break-words max-sm:text-xs"
                            :class="{
                                'text-muted-foreground': !heard(
                                    track,
                                    content.tracks,
                                ),
                            }"
                            >{{ track.name }}</span
                        >
                    </button>
                    <button
                        type="button"
                        class="size-6 cursor-pointer rounded text-xs font-semibold"
                        :class="
                            track.mute
                                ? 'bg-amber-500 text-white'
                                : 'text-muted-foreground hover:bg-accent'
                        "
                        :aria-pressed="track.mute"
                        aria-label="Mute"
                        :disabled="!editable"
                        data-test="music-mute"
                        @click="track.mute = !track.mute"
                    >
                        M
                    </button>
                    <button
                        type="button"
                        class="size-6 cursor-pointer rounded text-xs font-semibold"
                        :class="
                            track.solo
                                ? 'bg-sky-500 text-white'
                                : 'text-muted-foreground hover:bg-accent'
                        "
                        :aria-pressed="track.solo"
                        aria-label="Solo"
                        :disabled="!editable"
                        data-test="music-solo"
                        @click="track.solo = !track.solo"
                    >
                        S
                    </button>
                    <Popover v-if="editable">
                        <PopoverTrigger as-child>
                            <Button
                                variant="ghost"
                                size="icon-sm"
                                aria-label="Track settings"
                                data-test="music-track-settings"
                            >
                                <Settings2 />
                            </Button>
                        </PopoverTrigger>
                        <PopoverContent align="start" class="grid w-64 gap-3">
                            <div class="grid gap-1">
                                <Label :for="`name-${track.id}`">Name</Label>
                                <Input
                                    :id="`name-${track.id}`"
                                    v-model="track.name"
                                    maxlength="60"
                                    data-test="music-track-name"
                                />
                            </div>
                            <div class="grid gap-1">
                                <Label>{{
                                    track.kind === 'noise'
                                        ? 'Sound'
                                        : 'Instrument'
                                }}</Label>
                                <Select v-model="track.instrument">
                                    <SelectTrigger
                                        class="w-full"
                                        data-test="music-instrument"
                                    >
                                        <SelectValue />
                                    </SelectTrigger>
                                    <SelectContent>
                                        <SelectItem
                                            v-for="one in INSTRUMENTS[
                                                track.kind
                                            ]"
                                            :key="one.value"
                                            :value="one.value"
                                        >
                                            {{ one.label }}
                                        </SelectItem>
                                    </SelectContent>
                                </Select>
                                <p
                                    v-if="SAMPLED.includes(track.instrument)"
                                    class="text-muted-foreground text-[11px]"
                                >
                                    Recorded:
                                    {{
                                        track.instrument === 'piano'
                                            ? 'Salamander Grand Piano by Alexander Holm'
                                            : 'tonejs-instruments by Nicholas Brosowsky'
                                    }}, CC BY 3.0.
                                </p>
                            </div>
                            <div class="grid gap-1">
                                <Label>Loudness</Label>
                                <RangeField
                                    v-model="track.volume"
                                    label="Loudness"
                                    :min="-40"
                                    :max="6"
                                    :format="
                                        (db) => `${db > 0 ? '+' : ''}${db} dB`
                                    "
                                />
                            </div>
                            <div v-if="full" class="grid gap-1">
                                <Label>Left or right</Label>
                                <RangeField
                                    v-model="track.pan"
                                    label="Left or right"
                                    :min="-1"
                                    :max="1"
                                    :step="0.1"
                                    :format="
                                        (pan) =>
                                            pan === 0
                                                ? 'Middle'
                                                : `${Math.round(Math.abs(pan) * 100)}% ${pan < 0 ? 'left' : 'right'}`
                                    "
                                />
                            </div>
                            <div v-if="full" class="grid grid-cols-2 gap-2">
                                <div class="grid gap-1">
                                    <Label>Reverb</Label>
                                    <RangeField
                                        v-model="track.reverb"
                                        label="Reverb"
                                        :min="0"
                                        :max="1"
                                        :step="0.05"
                                        :format="
                                            (v) => `${Math.round(v * 100)}%`
                                        "
                                        data-test="music-reverb"
                                    />
                                </div>
                                <div class="grid gap-1">
                                    <Label>Echo</Label>
                                    <RangeField
                                        v-model="track.delay"
                                        label="Echo"
                                        :min="0"
                                        :max="1"
                                        :step="0.05"
                                        :format="
                                            (v) => `${Math.round(v * 100)}%`
                                        "
                                        data-test="music-delay"
                                    />
                                </div>
                            </div>
                            <Button
                                v-if="full && track.notes?.length"
                                variant="ghost"
                                class="justify-start"
                                data-test="music-track-loosen"
                                @click="loosen(track)"
                            >
                                <Shuffle /> Loosen the timing, as played
                            </Button>
                            <Button
                                variant="ghost"
                                class="text-destructive justify-start"
                                data-test="music-track-delete"
                                @click="remove(track)"
                            >
                                <Trash2 /> Delete the track
                            </Button>
                        </PopoverContent>
                    </Popover>
                </div>

                <!-- The track over the whole song -->
                <button
                    type="button"
                    class="relative h-12 shrink-0 cursor-pointer"
                    :style="{
                        width: `${width}px`,
                        backgroundImage: `repeating-linear-gradient(to right, var(--border) 0 1px, transparent 1px ${px * content.beats}px)`,
                    }"
                    :aria-label="`${track.name}: open`"
                    tabindex="-1"
                    @click="emit('select', track.id)"
                >
                    <svg
                        class="pointer-events-none absolute inset-x-0 top-1 h-10 overflow-visible"
                        :width="width"
                        height="40"
                    >
                        <path
                            :d="drawn.get(track.id)"
                            :class="
                                track.kind === 'audio'
                                    ? 'fill-emerald-500/25 stroke-emerald-500/60'
                                    : track.kind === 'noise'
                                      ? 'fill-sky-500/25'
                                      : track.kind === 'drums'
                                        ? 'fill-orange-500'
                                        : 'fill-primary'
                            "
                        />
                    </svg>
                </button>
            </div>

            <!-- The words, a mark each where its line starts -->
            <div
                v-if="content.lyrics?.length || editable"
                class="flex border-b"
                data-test="music-lyrics-lane"
            >
                <div
                    class="bg-background sticky left-0 z-10 flex w-(--track-head) shrink-0 items-center gap-1 border-r px-2 py-1.5 text-sm"
                >
                    <TextQuote
                        class="text-muted-foreground size-4 shrink-0 max-sm:hidden"
                    />
                    <span class="flex-1 font-medium">Words</span>
                    <button
                        v-if="editable && waitingLines"
                        type="button"
                        class="rounded bg-amber-500/15 px-1.5 py-0.5 text-[11px] text-amber-700 dark:text-amber-400"
                        data-test="music-lyrics-waiting"
                        @click="emit('lyrics')"
                    >
                        {{ waitingLines }} not placed
                    </button>
                    <Button
                        v-if="editable"
                        variant="ghost"
                        size="icon-sm"
                        aria-label="Write and place the words"
                        data-test="music-lyrics-edit"
                        @click="emit('lyrics')"
                    >
                        <Pencil />
                    </Button>
                </div>
                <div
                    class="relative h-8 shrink-0"
                    :style="{ width: `${width}px` }"
                >
                    <button
                        v-for="(line, at) in content.lyrics.filter(
                            (one) => one.t !== null,
                        )"
                        :key="at"
                        type="button"
                        class="bg-primary/10 border-primary/40 text-foreground absolute top-1 h-6 max-w-40 touch-none truncate rounded border-l-2 px-1 text-left text-[11px]"
                        :class="
                            editable ? 'cursor-ew-resize' : 'cursor-default'
                        "
                        :style="{ left: `${(line.t ?? 0) * px}px` }"
                        :title="line.text"
                        data-test="music-lyric"
                        @pointerdown="startMove($event, line)"
                        @pointermove="move"
                        @pointerup="endMove"
                        @pointercancel="endMove"
                    >
                        {{ line.text }}
                    </button>
                </div>
            </div>

            <!-- Where the song is now -->
            <Playhead :studio="studio" :px="px" from="var(--track-head)" />
        </div>

        <div v-if="editable" class="border-t p-1.5">
            <DropdownMenu>
                <DropdownMenuTrigger as-child>
                    <Button
                        variant="ghost"
                        size="sm"
                        data-test="music-add-track"
                    >
                        <Plus /> Add a track
                    </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="start">
                    <DropdownMenuItem
                        data-test="music-add-drums"
                        @select="add('drums')"
                    >
                        <Drum /> Drums
                    </DropdownMenuItem>
                    <DropdownMenuItem
                        data-test="music-add-notes"
                        @select="add('notes')"
                    >
                        <KeyboardMusic /> Instrument
                    </DropdownMenuItem>
                    <DropdownMenuItem
                        data-test="music-add-audio"
                        @select="add('audio')"
                    >
                        <AudioLines /> Recording: voice, guitar
                    </DropdownMenuItem>
                    <DropdownMenuItem
                        data-test="music-add-upload"
                        @select="source?.openDevice()"
                    >
                        <Upload /> Upload a sound…
                    </DropdownMenuItem>
                    <DropdownMenuItem
                        data-test="music-add-drive"
                        @select="source?.openDrive()"
                    >
                        <HardDrive /> A sound from the Drive…
                    </DropdownMenuItem>
                    <DropdownMenuItem
                        data-test="music-add-noise"
                        @select="add('noise')"
                    >
                        <CloudRain /> Background: rain, noise
                    </DropdownMenuItem>
                    <DropdownMenuItem
                        v-if="full"
                        data-test="music-add-midi"
                        @select="midiInput?.click()"
                    >
                        <FileMusic /> From a MIDI file…
                    </DropdownMenuItem>
                </DropdownMenuContent>
            </DropdownMenu>
            <input
                ref="midiInput"
                type="file"
                accept=".mid,.midi,audio/midi"
                class="hidden"
                data-test="music-midi-file"
                @change="importMidi"
            />
            <SoundSource ref="source" @chosen="addSound" />
        </div>
        <RightClickMenu ref="menu">
            <template v-if="menuFor">
                <DropdownMenuItem @select="menuFor.mute = !menuFor.mute">
                    <template v-if="menuFor.mute"><Volume2 /> Unmute</template>
                    <template v-else><VolumeX /> Mute</template>
                </DropdownMenuItem>
                <DropdownMenuItem @select="menuFor.solo = !menuFor.solo">
                    <Headphones />
                    {{
                        menuFor.solo
                            ? 'Stop playing it alone'
                            : 'Play it alone (solo)'
                    }}
                </DropdownMenuItem>
                <template v-if="editable">
                    <DropdownMenuSeparator />
                    <DropdownMenuItem
                        variant="destructive"
                        @select="remove(menuFor)"
                    >
                        <Trash2 /> Delete the track
                    </DropdownMenuItem>
                </template>
            </template>
        </RightClickMenu>
    </div>
</template>
