<script setup lang="ts">
import { Wand2 } from '@lucide/vue';
import { computed, ref, watch } from 'vue';
import { toast } from 'vue-sonner';
import Tip from '@/components/common/Tip.vue';
import { Button } from '@/components/ui/button';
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
import { Switch } from '@/components/ui/switch';
import type { StudioPlan } from '../composables/useStudio';
import { newTrack } from '../lib/song';
import type { SongContent } from '../lib/song';
import { KEYS, PROGRESSIONS, chordsOf } from '../lib/theory';
import type { Scale } from '../lib/theory';
import { chordNotes, readLine } from '../lib/chords';
import type { ChordStyle } from '../lib/chords';
import { patternNotes } from '../lib/strums';
import type { Pattern } from '../lib/strums';
import PatternPicker from './PatternPicker.vue';

// The song's key and its seven chords, a pad each: pressed, a chord sounds
// at once on the chosen track -- and while recording is written into it,
// note by note, as keys are. Behind Write chords, a well-worn way round them
// put into new tracks for the whole song: the chords, held, struck on each
// beat or rising, and a bass under them if wanted.
const props = defineProps<{
    content: SongContent;
    studio: StudioPlan;
    editable: boolean;
}>();

const emit = defineEmits<{ select: [id: string] }>();

const chords = computed(() =>
    chordsOf(props.content.key ?? 'C', props.content.scale ?? 'major'),
);

// The chord held, by its pad, so it is let go as it was pressed
const holding = new Map<number, number[]>();

const press = (at: number) => {
    const pitches = chords.value[at].pitches;
    holding.set(at, pitches);
    pitches.forEach((p) => void props.studio.down(p, 0.7));
};

const release = (at: number) => {
    holding.get(at)?.forEach((p) => props.studio.up(p));
    holding.delete(at);
};

// ---- writing them in ----
// Chords by name, a bar each -- typed, or a well-worn way round the key's
const progression = ref('0');
const line = ref('');
// How the chords are played -- a keyboard style or a guitar pattern -- and the bass under them
const played = ref<{ style: ChordStyle | null; pattern: Pattern | null }>({
    style: 'sustain',
    pattern: null,
});
const bassPlayed = ref<{ style: ChordStyle | null; pattern: Pattern | null }>({
    style: null,
    pattern: null,
});
const withBass = ref(true);

/** The chords, placed by bar, played as chosen. */
const writeOut = (
    placed: [number, string][],
    how: { style: ChordStyle | null; pattern: Pattern | null },
    toBar: number,
    bass = false,
) =>
    how.pattern
        ? patternNotes(
              placed.map(([bar, name]) => ({ bar, name })),
              how.pattern,
              props.content.beats,
              toBar,
              props.content.tempo,
          )
        : chordNotes(
              placed,
              how.style ?? 'sustain',
              props.content.beats,
              toBar,
              bass,
          );

/** A pattern's bar, heard on the first chord written, at the song's tempo. */
const hear = (pattern: Pattern) => {
    const { chords: read } = readLine(line.value, 1);
    const notes = patternNotes(
        [{ bar: 1, name: read[0]?.[1] ?? 'C' }],
        pattern,
        props.content.beats,
        1,
        props.content.tempo,
    );
    const beat = 60 / props.content.tempo;

    notes.forEach((note) => {
        setTimeout(
            () => void props.studio.down(note.p, note.v),
            note.t * beat * 1000,
        );
        setTimeout(
            () => props.studio.up(note.p),
            (note.t + note.d) * beat * 1000,
        );
    });
};
const writing = ref(false);

const fromKey = () => {
    line.value = PROGRESSIONS[Number(progression.value)].degrees
        .map((degree) => chords.value[degree].name)
        .join(' ');
};

watch([progression, chords], fromKey, { immediate: true });

/**
 * The chords written into new tracks -- and a bass under them if wanted --
 * a bar each from the start of the bars that go round (or bar 1), round the
 * line again until their end (or the song's).
 */
const write = () => {
    const { beats, bars } = props.content;
    const range = props.studio.loop.value;
    const fromBar = range ? range[0] / beats + 1 : 1;
    const toBar = range ? range[1] / beats : bars;
    const { chords: read, wrong } = readLine(line.value, 1);

    if (wrong.length || !read.length) {
        toast.error(
            wrong.length
                ? `Not chords this reads: ${wrong.join(', ')}. Like C, Dm, Bb7, F#m7b5, G/B.`
                : 'Write the chords, a bar each.',
        );

        return;
    }

    // Round the line until the bars run out, each chord at its own bar
    const length = Math.max(...read.map(([bar]) => bar));
    const placed: [number, string][] = [];

    for (let start = 0; start + fromBar <= toBar; start += length) {
        read.forEach(([bar, name]) => {
            if (fromBar + start + bar - 1 <= toBar) {
                placed.push([fromBar + start + bar - 1, name]);
            }
        });
    }

    const chordTrack = newTrack('notes', props.content.tracks);
    chordTrack.name = 'Chords';
    chordTrack.instrument =
        played.value.pattern || played.value.style === 'strum'
            ? 'guitar'
            : played.value.style === 'arpeggio'
              ? 'harp'
              : 'piano';
    chordTrack.notes = writeOut(placed, played.value, toBar);
    props.content.tracks.push(chordTrack);

    if (withBass.value) {
        const bass = newTrack('notes', props.content.tracks);
        bass.name = 'Bass';
        bass.instrument = 'contrabass';
        bass.notes = writeOut(placed, bassPlayed.value, toBar, true);
        props.content.tracks.push(bass);
    }

    writing.value = false;
    emit('select', chordTrack.id);
    toast.success(
        `${line.value} written into ${range ? `bars ${fromBar}–${toBar}` : 'the whole song'}.`,
    );
};
</script>

<template>
    <div class="grid gap-2" data-test="music-chords">
        <div class="flex flex-wrap items-center gap-2 text-sm">
            <Tip
                text="The key picks seven chords that sound right together: the pads below. Major sounds bright, minor sounds sad."
            >
                <span class="text-muted-foreground cursor-help">Key</span>
            </Tip>
            <Select
                :model-value="content.key ?? 'C'"
                :disabled="!editable"
                @update:model-value="content.key = String($event)"
            >
                <SelectTrigger class="h-8 w-20" data-test="music-key-name">
                    <SelectValue />
                </SelectTrigger>
                <SelectContent>
                    <SelectItem v-for="key in KEYS" :key="key" :value="key">
                        {{ key }}
                    </SelectItem>
                </SelectContent>
            </Select>
            <Select
                :model-value="content.scale ?? 'major'"
                :disabled="!editable"
                @update:model-value="content.scale = $event as Scale"
            >
                <SelectTrigger class="h-8 w-24" data-test="music-scale">
                    <SelectValue />
                </SelectTrigger>
                <SelectContent>
                    <SelectItem value="major">major</SelectItem>
                    <SelectItem value="minor">minor</SelectItem>
                </SelectContent>
            </Select>

            <Popover v-if="editable" v-model:open="writing">
                <PopoverTrigger as-child>
                    <Button
                        variant="ghost"
                        size="sm"
                        class="ml-auto"
                        data-test="music-write-chords"
                    >
                        <Wand2 /> Write chords
                    </Button>
                </PopoverTrigger>
                <PopoverContent align="end" class="grid w-72 gap-3 text-sm">
                    <div class="grid gap-1">
                        <Label>From the key</Label>
                        <Select v-model="progression">
                            <SelectTrigger
                                class="w-full"
                                data-test="music-progression"
                            >
                                <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                                <SelectItem
                                    v-for="(one, at) in PROGRESSIONS"
                                    :key="one.name"
                                    :value="String(at)"
                                >
                                    {{ one.name }}
                                </SelectItem>
                            </SelectContent>
                        </Select>
                    </div>
                    <div class="grid gap-1">
                        <Label for="music-chord-line">Chords, a bar each</Label>
                        <Input
                            id="music-chord-line"
                            v-model="line"
                            placeholder="F Dm Bb C"
                            data-test="music-chord-line"
                        />
                        <p class="text-muted-foreground text-xs">
                            Any chord by name: Bb7, F#m7b5, G/B, Csus4. A dash
                            keeps the last one another bar.
                        </p>
                    </div>
                    <div class="grid gap-1">
                        <Label>Played</Label>
                        <PatternPicker v-model="played" :hear="hear" />
                    </div>
                    <label class="flex items-center justify-between gap-2">
                        <span>And a bass under them</span>
                        <Switch v-model="withBass" />
                    </label>
                    <PatternPicker
                        v-if="withBass"
                        v-model="bassPlayed"
                        for="bass"
                        :hear="hear"
                    />
                    <p class="text-muted-foreground text-xs">
                        Into new tracks,
                        {{
                            studio.loop.value
                                ? 'in the bars that go round'
                                : 'for the whole song'
                        }}, round again until they end.
                    </p>
                    <Button data-test="music-write-chords-go" @click="write">
                        Write them in
                    </Button>
                </PopoverContent>
            </Popover>
        </div>

        <!-- The key's chords, a pad each -->
        <div class="grid grid-cols-7 gap-1">
            <button
                v-for="(chord, at) in chords"
                :key="chord.numeral"
                type="button"
                class="bg-primary/10 hover:bg-primary/20 flex h-14 touch-none flex-col items-center justify-center rounded-lg border text-sm font-semibold select-none"
                :data-chord="chord.name"
                data-test="music-chord"
                @pointerdown.prevent="press(at)"
                @pointerup="release(at)"
                @pointerleave="release(at)"
                @pointercancel="release(at)"
            >
                {{ chord.name }}
                <span class="text-muted-foreground text-[10px] font-normal">{{
                    chord.numeral
                }}</span>
            </button>
        </div>
    </div>
</template>
