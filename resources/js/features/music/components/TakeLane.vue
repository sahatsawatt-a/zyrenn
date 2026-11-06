<script setup lang="ts">
import {
    Crosshair,
    Headphones,
    KeyboardMusic,
    LoaderCircle,
    Mic,
    HardDrive,
    Trash2,
    Upload,
} from '@lucide/vue';
import { toast } from 'vue-sonner';
import { computed, ref, useTemplateRef } from 'vue';
import RangeField from '@/components/common/RangeField.vue';
import Tip from '@/components/common/Tip.vue';
import { Button } from '@/components/ui/button';
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle,
} from '@/components/ui/dialog';
import {
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
    SelectValue,
} from '@/components/ui/select';
import { Switch } from '@/components/ui/switch';
import type { StudioPlan } from '../composables/useStudio';
import { notesIn } from '../engine/pitch';
import { beatAt, secondsAt, tempoAt } from '../lib/tempo';
import { newId, newTrack, songBeats, takeBeats } from '../lib/song';
import type { SongContent, Take, Track } from '../lib/song';
import CalibrateDialog from './CalibrateDialog.vue';
import SoundSource from './SoundSource.vue';
import BarRuler from './BarRuler.vue';
import Playhead from './Playhead.vue';

// An audio track's takes along the song, each drawn by how loud it is along
// it: dragged to move (on the sixteenths), its edges dragged to leave its
// start or end out, picked for its loudness or to be deleted. Above it, the
// input it records from, whether to hear it through the page, and how far
// recordings are moved back to land on the beat (CalibrateDialog).
const props = defineProps<{
    track: Track;
    content: SongContent;
    studio: StudioPlan;
    editable: boolean;
}>();

const emit = defineEmits<{ select: [id: string] }>();

/** A beat's width, as the piano roll's. */
const PX = 64;
const HEIGHT = 96;

const takes = computed(() => props.studio.takes);
const width = computed(() => songBeats(props.content) * PX);
// A beat's seconds where a take is being dragged: the tempo may change along the song
const secondsPerBeat = () => 60 / tempoAt(props.content, drag?.at ?? 0);
const picked = ref<string | null>(null);
/** A take's start and end, in the song's seconds. */
const spanOf = (take: Take): [number, number] => {
    const start = secondsAt(props.content, take.at);

    return [start, start + take.length];
};

/** The others that overlap it are muted, for one performance to come through. */
const onlyThis = (take: Take) => {
    const [from, to] = spanOf(take);

    take.mute = false;

    for (const other of props.track.takes ?? []) {
        if (other.id !== take.id) {
            const [start, end] = spanOf(other);

            if (start < to && end > from) {
                other.mute = true;
            }
        }
    }
};

/** Two takes from one, where the song is now: each its own to mute or fade. */
const split = (take: Take) => {
    const beat = props.studio.studio.beat();
    const seconds = secondsAt(props.content, beat);
    const [from, to] = spanOf(take);

    if (seconds <= from + 0.02 || seconds >= to - 0.02) {
        toast.info('Put the song where you want to cut it, inside the take.');

        return;
    }

    const before = seconds - from;
    const after: Take = {
        ...take,
        id: newId((props.track.takes ?? []).map((one) => one.id)),
        at: beat,
        offset: take.offset + before,
        length: take.length - before,
        fadeIn: 0,
    };

    take.length = before;
    take.fadeOut = 0;
    props.track.takes?.push(after);
};

const pickedTake = computed(
    () => props.track.takes?.find((take) => take.id === picked.value) ?? null,
);
const calibrating = ref(false);

// ---- a sound file, from the device, the Drive or dropped on the lane ----
const source = useTemplateRef<InstanceType<typeof SoundSource>>('source');
const dropping = ref(false);

const addSound = (sound: Parameters<StudioPlan['takes']['addSound']>[1]) =>
    takes.value.addSound(props.track.id, sound, props.studio.startAt.value);

const dropSound = (event: DragEvent) => {
    dropping.value = false;
    const files = event.dataTransfer?.files;

    if (!files?.length || !props.editable) {
        return;
    }

    if (files.length > 1) {
        toast.info('One sound at a time: the first is going on this layer.');
    }

    void addSound(files[0]);
};

/** The take's loudness along what of it is played, as a path. */
const wave = (take: Take) => {
    const heard = takes.value.heard.get(take.file);
    const w = Math.max(1, takeBeats(props.content, take) * PX);

    if (!heard) {
        return '';
    }

    const perSecond = heard.peaks.length / heard.duration;
    const middle = HEIGHT / 2;
    let path = '';

    for (let x = 0; x < w; x += 2) {
        const from = Math.floor(
            (take.offset + (x / w) * take.length) * perSecond,
        );
        const to = Math.max(
            from + 1,
            Math.floor((take.offset + ((x + 2) / w) * take.length) * perSecond),
        );
        let loudest = 0;

        for (let at = from; at < Math.min(to, heard.peaks.length); at++) {
            loudest = Math.max(loudest, heard.peaks[at]);
        }

        const h = Math.max(0.5, loudest * (middle - 6));
        path += `M${x} ${middle - h}V${middle + h}`;
    }

    return path;
};

// ---- dragging ----
const lane = useTemplateRef<HTMLElement>('lane');
let drag: {
    take: Take;
    mode: 'move' | 'start' | 'end';
    x: number;
    at: number;
    offset: number;
    length: number;
} | null = null;

const snap = (beats: number) => Math.round(beats * 4) / 4;

const startDrag = (
    event: PointerEvent,
    take: Take,
    mode: 'move' | 'start' | 'end',
) => {
    picked.value = take.id;

    if (!props.editable || event.button > 0) {
        return;
    }

    event.stopPropagation();
    lane.value?.setPointerCapture(event.pointerId);
    drag = {
        take,
        mode,
        x: event.clientX,
        at: take.at,
        offset: take.offset,
        length: take.length,
    };
};

const moveDrag = (event: PointerEvent) => {
    if (!drag) {
        return;
    }

    const beats = (event.clientX - drag.x) / PX;
    const end = songBeats(props.content);
    const full =
        takes.value.heard.get(drag.take.file)?.duration ??
        drag.offset + drag.length;
    const round = (value: number) => Math.round(value * 1000) / 1000;

    if (drag.mode === 'move') {
        drag.take.at = round(Math.min(end, Math.max(0, snap(drag.at + beats))));
    } else if (drag.mode === 'start') {
        // Its start left out: later in the file, later in the song, shorter
        const at = Math.max(0, snap(drag.at + beats));
        const moved = (at - drag.at) * secondsPerBeat();
        const offset = Math.min(
            drag.offset + drag.length - 0.05,
            Math.max(0, drag.offset + moved),
        );
        drag.take.offset = round(offset);
        drag.take.at = round(
            drag.at + (offset - drag.offset) / secondsPerBeat(),
        );
        drag.take.length = round(drag.length - (offset - drag.offset));
    } else {
        drag.take.length = round(
            Math.min(
                full - drag.offset,
                Math.max(0.05, drag.length + beats * secondsPerBeat()),
            ),
        );
    }
};

const endDrag = () => (drag = null);

// ---- a tune sung or hummed, as notes ----
const hearing = ref(false);

/** The take's tune as notes in a new instrument track, where it was sung. */
const toNotes = async (take: Take) => {
    hearing.value = true;

    try {
        const sound = await props.studio.studio.buffer(take.file);
        // Leave the page a frame to draw the spinner: hearing it is a moment's work
        await new Promise((resolve) => requestAnimationFrame(resolve));
        const heard = notesIn(sound, take.offset, take.length);

        if (!heard.length) {
            toast.info(
                'No tune was heard in it: one voice or one instrument, sung clearly, works best.',
            );

            return;
        }

        // Where each heard note falls in the song, by its tempo there
        const start = secondsAt(props.content, take.at);
        const beat = (seconds: number) =>
            beatAt(props.content, start + seconds);
        const round = (value: number) => Math.round(value * 1000) / 1000;
        const track = newTrack('notes', props.content.tracks);
        track.name = `Tune from ${props.track.name}`;
        track.instrument = 'lead';
        track.notes = heard.map((note) => ({
            p: note.p,
            t: round(beat(note.start)),
            d: round(Math.max(0.05, beat(note.end) - beat(note.start))),
            v: round(note.v),
        }));
        props.content.tracks.push(track);
        emit('select', track.id);
        toast.success(
            `${heard.length} notes heard. Snap to grid tidies their timing.`,
        );
    } catch (error) {
        toast.error((error as Error).message || 'The take couldn’t be heard.');
    } finally {
        hearing.value = false;
    }
};

const remove = (take: Take) => {
    const list = props.track.takes ?? [];
    list.splice(list.indexOf(take), 1);
    picked.value = null;
};

const ms = (seconds: number) => `${Math.round(seconds * 1000)} ms`;
</script>

<template>
    <div class="grid gap-2" data-test="music-takes">
        <!-- What it records from, and how it lines up -->
        <div v-if="editable" class="flex flex-wrap items-center gap-2 text-sm">
            <Button
                variant="outline"
                size="sm"
                data-test="music-upload-device"
                @click="source?.openDevice()"
            >
                <Upload /> Upload a sound
            </Button>
            <Button
                variant="outline"
                size="sm"
                data-test="music-upload-drive"
                @click="source?.openDrive()"
            >
                <HardDrive /> From the Drive
            </Button>
            <SoundSource ref="source" @chosen="addSound" />
            <Button
                v-if="!takes.opened.value"
                variant="outline"
                size="sm"
                data-test="music-input-open"
                @click="studio.wake().then(() => takes.open())"
            >
                <Mic /> Use the microphone
            </Button>
            <Select
                v-else
                :model-value="takes.input.value"
                @update:model-value="takes.choose(String($event))"
            >
                <SelectTrigger class="h-8 w-52" data-test="music-input">
                    <Mic class="size-4" />
                    <SelectValue placeholder="Input" />
                </SelectTrigger>
                <SelectContent>
                    <SelectItem
                        v-for="one in takes.inputs.value"
                        :key="one.id"
                        :value="one.id"
                    >
                        {{ one.name }}
                    </SelectItem>
                </SelectContent>
            </Select>
            <Tip
                text="Hear the input through the page. Off when your audio interface lets you hear yourself: that has no delay."
            >
                <label class="flex items-center gap-1.5">
                    <Headphones class="text-muted-foreground size-4" />
                    <span class="max-sm:sr-only">Hear yourself</span>
                    <Switch
                        :model-value="takes.hearing.value"
                        :disabled="!takes.opened.value"
                        data-test="music-hear-yourself"
                        @update:model-value="takes.setHearing(Boolean($event))"
                    />
                </label>
            </Tip>
            <Button
                variant="ghost"
                size="sm"
                class="ml-auto"
                data-test="music-calibrate"
                @click="calibrating = true"
            >
                <Crosshair />
                Lined up by {{ ms(takes.roundTrip.value.seconds) }}
                <span
                    v-if="takes.roundTrip.value.how === 'guess'"
                    class="text-amber-600 dark:text-amber-400"
                    >· measure</span
                >
            </Button>
        </div>

        <!-- The takes along the song -->
        <div class="overflow-x-auto rounded-lg border">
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
            <div
                ref="lane"
                class="relative"
                :style="{
                    width: `${width}px`,
                    height: `${HEIGHT}px`,
                    backgroundImage: `repeating-linear-gradient(to right, color-mix(in oklab, var(--foreground) 30%, transparent) 0 1px, transparent 1px ${PX * content.beats}px), repeating-linear-gradient(to right, var(--border) 0 1px, transparent 1px ${PX}px)`,
                }"
                @pointermove="moveDrag"
                @pointerup="endDrag"
                @pointercancel="endDrag"
                :class="dropping ? 'ring-primary ring-2 ring-inset' : ''"
                @pointerdown="picked = null"
                @dragover.prevent="dropping = true"
                @dragleave="dropping = false"
                @drop.prevent="dropSound"
            >
                <p
                    v-if="!track.takes?.length && !takes.saving.value.length"
                    class="text-muted-foreground absolute inset-0 flex items-center px-3 text-sm"
                >
                    Press record to play or sing along, or upload a sound.
                </p>
                <div
                    v-for="take in track.takes"
                    :key="take.id"
                    class="absolute inset-y-1 flex touch-none overflow-hidden rounded-md border bg-emerald-500/15"
                    :class="[
                        take.id === picked
                            ? 'border-emerald-600 ring-2 ring-emerald-500/40'
                            : 'border-emerald-500/50',
                        editable ? 'cursor-grab' : '',
                    ]"
                    :style="{
                        left: `${take.at * PX}px`,
                        width: `${Math.max(6, takeBeats(content, take) * PX)}px`,
                    }"
                    data-test="music-take"
                    :data-at="take.at"
                    @pointerdown="startDrag($event, take, 'move')"
                >
                    <svg
                        class="pointer-events-none absolute inset-0 h-full w-full"
                        :viewBox="`0 0 ${Math.max(1, takeBeats(content, take) * PX)} ${HEIGHT - 8}`"
                        preserveAspectRatio="none"
                    >
                        <path
                            :d="wave(take)"
                            class="stroke-emerald-600 dark:stroke-emerald-400"
                            stroke-width="1.5"
                            fill="none"
                        />
                    </svg>
                    <span
                        v-if="editable"
                        class="relative z-10 h-full w-2 cursor-ew-resize hover:bg-emerald-500/30"
                        data-test="music-take-start"
                        @pointerdown="startDrag($event, take, 'start')"
                    />
                    <span
                        v-if="editable"
                        class="relative z-10 ml-auto h-full w-2 cursor-ew-resize hover:bg-emerald-500/30"
                        data-test="music-take-end"
                        @pointerdown="startDrag($event, take, 'end')"
                    />
                </div>
                <!-- Being saved to the Drive -->
                <div
                    v-for="one in takes.saving.value.filter(
                        (saving) => saving.track === track.id,
                    )"
                    :key="`saving-${one.id}`"
                    class="text-muted-foreground pointer-events-none absolute inset-y-1 flex animate-pulse items-center rounded-md border border-dashed px-2 text-xs"
                    :style="{
                        left: `${one.at * PX}px`,
                        width: `${Math.max(60, (one.length / (60 / tempoAt(content, one.at))) * PX)}px`,
                    }"
                    data-test="music-take-saving"
                >
                    Saving the take…
                </div>
                <Playhead :studio="studio" :px="PX" />
            </div>
        </div>

        <!-- The take picked -->
        <div
            v-if="editable && pickedTake"
            class="flex flex-wrap items-center gap-3 text-sm"
            data-test="music-take-picked"
        >
            <span class="text-muted-foreground">Take</span>
            <RangeField
                v-model="pickedTake.gain"
                class="w-56"
                label="Take loudness"
                :min="-24"
                :max="12"
                :format="(db) => `${db > 0 ? '+' : ''}${db} dB`"
            />
            <RangeField
                :model-value="pickedTake.fadeIn ?? 0"
                class="w-44"
                label="Fade in"
                :min="0"
                :max="5"
                :step="0.01"
                :format="(value) => `In ${value.toFixed(2)} s`"
                data-test="music-take-fade-in"
                @update:model-value="pickedTake!.fadeIn = $event"
            />
            <RangeField
                :model-value="pickedTake.fadeOut ?? 0"
                class="w-44"
                label="Fade out"
                :min="0"
                :max="5"
                :step="0.01"
                :format="(value) => `Out ${value.toFixed(2)} s`"
                data-test="music-take-fade-out"
                @update:model-value="pickedTake!.fadeOut = $event"
            />
            <Button
                variant="outline"
                size="sm"
                :aria-pressed="Boolean(pickedTake.mute)"
                data-test="music-take-mute"
                @click="pickedTake!.mute = !pickedTake!.mute"
            >
                {{ pickedTake.mute ? 'Muted: hear it' : 'Mute this take' }}
            </Button>
            <Tip text="Hear only this take where others overlap it">
                <Button
                    variant="outline"
                    size="sm"
                    data-test="music-take-only"
                    @click="onlyThis(pickedTake)"
                >
                    Use this one
                </Button>
            </Tip>
            <Tip text="Cut it in two where the song is now">
                <Button
                    variant="outline"
                    size="sm"
                    data-test="music-take-split"
                    @click="split(pickedTake)"
                >
                    Split here
                </Button>
            </Tip>
            <Tip
                text="Hear the tune sung or hummed, and write it as notes in a new track"
            >
                <Button
                    variant="outline"
                    size="sm"
                    :disabled="hearing"
                    data-test="music-take-notes"
                    @click="toNotes(pickedTake)"
                >
                    <LoaderCircle v-if="hearing" class="animate-spin" />
                    <KeyboardMusic v-else />
                    Turn into notes
                </Button>
            </Tip>
            <Button
                variant="ghost"
                size="sm"
                class="text-destructive"
                data-test="music-take-delete"
                @click="remove(pickedTake)"
            >
                <Trash2 /> Delete
            </Button>
        </div>

        <CalibrateDialog
            v-model:open="calibrating"
            :takes="takes"
            :wake="studio.wake"
        />

        <!-- A built-in microphone hears the speakers beside it -->
        <Dialog v-model:open="takes.askingToHear.value">
            <DialogContent class="sm:max-w-md" data-test="music-hear-ask">
                <DialogHeader>
                    <DialogTitle>Are you on headphones?</DialogTitle>
                    <DialogDescription>
                        This is your computer's own microphone. Through speakers
                        it hears itself, and that can turn into a very loud
                        howl.
                    </DialogDescription>
                </DialogHeader>
                <DialogFooter>
                    <Button
                        variant="secondary"
                        data-test="music-hear-keep-off"
                        @click="takes.askingToHear.value = false"
                    >
                        Keep it off
                    </Button>
                    <Button
                        data-test="music-hear-headphones"
                        @click="takes.hearOnHeadphones()"
                    >
                        I'm on headphones
                    </Button>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    </div>
</template>
