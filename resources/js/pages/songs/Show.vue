<script setup lang="ts">
import { Head, setLayoutProps } from '@inertiajs/vue3';
import { useEventListener } from '@vueuse/core';
import { ref, watch, watchEffect } from 'vue';
import { toast } from 'vue-sonner';
import ConflictDialog from '@/components/common/ConflictDialog.vue';
import SaveState from '@/components/common/SaveState.vue';
import SegmentTabs from '@/components/common/SegmentTabs.vue';
import ChordStrip from '@/features/music/components/ChordStrip.vue';
import LearnGuide from '@/features/music/components/LearnGuide.vue';
import { useLevel } from '@/features/music/composables/useLevel';
import { chordNotes } from '@/features/music/lib/chords';
import { PATTERNS, writePattern } from '@/features/music/lib/patterns';
import NoisePanel from '@/features/music/components/NoisePanel.vue';
import { newTrack, standingInMessage } from '@/features/music/lib/song';
import { chordsOf } from '@/features/music/lib/theory';
import LyricsDialog from '@/features/music/components/LyricsDialog.vue';
import LyricsView from '@/features/music/components/LyricsView.vue';
import PianoRoll from '@/features/music/components/PianoRoll.vue';
import PlayKeys from '@/features/music/components/PlayKeys.vue';
import StepGrid from '@/features/music/components/StepGrid.vue';
import TakeLane from '@/features/music/components/TakeLane.vue';
import TrackList from '@/features/music/components/TrackList.vue';
import TransportBar from '@/features/music/components/TransportBar.vue';
import { useSong } from '@/features/music/composables/useSong';
import { useStudio } from '@/features/music/composables/useStudio';
import { keepSoundMode, renderSong } from '@/features/music/engine/studio';
import type { SoundMode } from '@/features/music/engine/studio';
import { toWav } from '@/features/music/engine/wav';
import { writeMidi } from '@/features/music/lib/midi';
import type { OpenSong } from '@/features/music/lib/song';
import { uploadToDrive } from '@/lib/drive';
import { owned } from '@/lib/projects';
import { index as projectIndex } from '@/routes/projects/songs';
import { index as ownIndex, show } from '@/routes/songs';

// A song, made here: its controls along the top, its tracks over the whole
// song, the chosen track's steps or notes to edit, and keys to play it on.
// What is played is heard at once and, while recording, written where it
// was heard (useStudio); every change saves itself (useSong). The page's
// pieces are in features/music.

const props = defineProps<{
    song: OpenSong;
    editable: boolean;
    breadcrumbs: { ref_id: string; name: string }[];
}>();

const index = owned(ownIndex, projectIndex);
const song = useSong(
    () => props.song,
    props.editable,
    () => index(),
);
const selected = ref<string | null>(song.content.value.tracks[0]?.id ?? null);
const studio = useStudio(
    song.content,
    selected,
    props.editable,
    () => song.title.value.trim() || 'Untitled song',
);

// A take recorded is one step to undo, however many notes it has
watch(studio.recording, (on) => song.hold(on));

watchEffect(() =>
    setLayoutProps({
        breadcrumbs: [
            { title: 'Music', href: index() },
            ...props.breadcrumbs.map((crumb) => ({
                title: crumb.name,
                href: index({ query: { folder: crumb.ref_id } }),
            })),
            {
                title: song.title.value || 'Untitled song',
                href: show(props.song.ref_id),
            },
        ],
    }),
);

// Undo and redo, and R to record, wherever the keys aren't typing
useEventListener(window, 'keydown', (event: KeyboardEvent) => {
    const target = event.target as HTMLElement | null;

    if (
        !props.editable ||
        target?.closest('input, textarea, [contenteditable="true"]')
    ) {
        return;
    }

    const key = event.key.toLowerCase();

    if ((event.ctrlKey || event.metaKey) && (key === 'z' || key === 'y')) {
        event.preventDefault();

        if (key === 'y' || event.shiftKey) {
            song.redo();
        } else {
            song.undo();
        }
    } else if (
        key === 'r' &&
        !event.ctrlKey &&
        !event.metaKey &&
        !event.repeat
    ) {
        if (studio.recording.value) {
            studio.stop();
        } else {
            void studio.record();
        }
    }
});

/** A drum or a note heard alone, as the grid is edited. */
const hear = async (p: number) => {
    // Let go once it has begun: the first sound waits for the page's sound to wake
    await studio.down(p, 0.8);
    setTimeout(() => studio.up(p), 150);
};

/** The sound made again another way: saved first, then the page opened anew. */
const changeMode = async (mode: SoundMode) => {
    await song.flush();
    keepSoundMode(mode);
    window.location.reload();
};

// ---- simple or full, and the guide's "show me" ----
const level = useLevel();

const showStep = (step: 'beat' | 'chords' | 'tune' | 'voice' | 'parts') => {
    const content = song.content.value;
    const pick = (id: string) => (selected.value = id);

    if (step === 'beat') {
        let drums = content.tracks.find((one) => one.kind === 'drums');

        if (!drums) {
            drums = newTrack('drums', content.tracks);
            content.tracks.push(drums);
        }

        drums.notes = writePattern(
            PATTERNS[0],
            content.beats,
            content.bars,
            true,
        );
        pick(drums.id);
        toast.success(
            'A rock beat: kick on 1 and 3, snare on 2 and 4. Press Play.',
        );
    } else if (step === 'chords') {
        const chords = chordsOf(content.key ?? 'C', content.scale ?? 'major');
        const names = [0, 4, 5, 3].map((degree) => chords[degree].name);
        const placed = Array.from(
            { length: content.bars },
            (_, bar) => [bar + 1, names[bar % 4]] as [number, string],
        );
        const track = newTrack('notes', content.tracks);
        Object.assign(track, {
            name: 'Chords',
            instrument: 'piano',
            notes: chordNotes(placed, 'sustain', content.beats, content.bars),
        });
        const bass = newTrack('notes', [...content.tracks, track]);
        Object.assign(bass, {
            name: 'Bass',
            instrument: 'contrabass',
            notes: chordNotes(
                placed,
                'sustain',
                content.beats,
                content.bars,
                true,
            ),
        });
        content.tracks.push(track, bass);
        pick(track.id);
        toast.success(
            `${names.join(', ')}, a bar each, with a bass under them. Press Play.`,
        );
    } else if (step === 'tune') {
        const piano =
            content.tracks.find(
                (one) =>
                    one.kind === 'notes' &&
                    !['Chords', 'Bass'].includes(one.name),
            ) ??
            (() => {
                const made = newTrack('notes', content.tracks);
                content.tracks.push(made);

                return made;
            })();
        pick(piano.id);
        toast.info(
            'Play the keys below, or A to ; on the computer. Press Record to keep it.',
        );
    } else if (step === 'voice') {
        const voice = newTrack('audio', content.tracks);
        content.tracks.push(voice);
        pick(voice.id);
        toast.info('Use the microphone, then press Record and sing along.');
    } else {
        const bar = Math.floor(studio.startAt.value / content.beats) + 1;
        content.sections = [
            ...(content.sections ?? []),
            { bar, name: 'Verse' },
        ].sort((a, b) => a.bar - b.bar);
        toast.success(
            `Bar ${bar} is the verse now: tap its name on the ruler to play from it.`,
        );
    }
};

// The words to sing, written and placed in a dialog
const writingLyrics = ref(false);

// ---- out as a MIDI file, downloaded ----
const exportMidi = () => {
    const name = song.title.value.trim() || 'Untitled song';
    const bytes = writeMidi(song.content.value, name);
    const url = URL.createObjectURL(new Blob([bytes], { type: 'audio/midi' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = `${name.replace(/[/\\]/g, '-')}.mid`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
};

// ---- out to the Drive ----
const exporting = ref(false);
// How many bars are done, and how to stop it, while it is working
const exportedBars = ref(0);
let stopExport: AbortController | null = null;

const exportWav = async () => {
    exporting.value = true;
    exportedBars.value = 0;
    stopExport = new AbortController();

    try {
        const sound = await renderSong(
            song.content.value,
            (file) => studio.studio.buffer(file),
            {
                progress: (bars) => (exportedBars.value = bars),
                signal: stopExport.signal,
                standingIn: (instruments) =>
                    toast.warning(standingInMessage(instruments), {
                        duration: 10000,
                    }),
            },
        );
        const file = await uploadToDrive(
            toWav(sound, `${song.title.value.trim() || 'Untitled song'}.wav`),
        );
        toast.success(`Saved “${file.name}” to the Drive.`, {
            action: {
                label: 'Open',
                onClick: () => window.open(file.url, '_blank'),
            },
        });
    } catch (error) {
        if ((error as Error).name !== 'AbortError') {
            toast.error(
                (error as Error).message || 'Couldn’t export the song.',
            );
        }
    } finally {
        exporting.value = false;
        stopExport = null;
    }
};
</script>

<template>
    <Head :title="song.title.value || 'Untitled song'" />

    <div
        class="mx-auto flex w-full max-w-6xl flex-col gap-3 p-3 md:p-4"
        data-test="music-page"
    >
        <div class="flex items-center gap-2">
            <input
                v-model="song.title.value"
                :readonly="!editable"
                class="min-w-0 flex-1 bg-transparent text-lg font-semibold outline-none"
                placeholder="Untitled song"
                aria-label="Title"
                maxlength="255"
                data-test="music-title"
            />
            <SegmentTabs
                v-model="level"
                :options="[
                    {
                        value: 'simple',
                        label: 'Simple',
                        test: 'music-level-simple',
                    },
                    { value: 'full', label: 'Full', test: 'music-level-full' },
                ]"
                label="How much shows"
            />
            <SaveState v-if="editable" :plan="song" test="music-save-state" />
        </div>

        <LearnGuide
            v-if="editable && level === 'simple'"
            :content="song.content.value"
            @show="showStep"
        />

        <TransportBar
            :song="song"
            :studio="studio"
            :editable="editable"
            :exporting="exporting"
            :exported-bars="exportedBars"
            @export="$event === 'midi' ? exportMidi() : exportWav()"
            @stop-export="stopExport?.abort()"
            @mode="changeMode"
        />

        <LyricsView
            :lyrics="song.content.value.lyrics ?? []"
            :studio="studio"
            :editable="editable"
            @place="writingLyrics = true"
        />

        <TrackList
            :content="song.content.value"
            :selected="selected"
            :studio="studio"
            :editable="editable"
            @select="selected = $event"
            @lyrics="writingLyrics = true"
        />

        <section v-if="studio.track.value" class="grid gap-2">
            <h2 class="text-sm font-medium">
                {{ studio.track.value.name }}
                <span class="text-muted-foreground font-normal">
                    ·
                    {{
                        studio.track.value.kind === 'drums'
                            ? 'tap a step to put a hit there'
                            : studio.track.value.kind === 'audio'
                              ? 'record, then drag a take to move it or its edges to trim it'
                              : studio.track.value.kind === 'noise'
                                ? 'plays for as long as the song does'
                                : 'press on the roll to put a note, drag to draw it out'
                    }}
                </span>
            </h2>
            <StepGrid
                v-if="studio.track.value.kind === 'drums'"
                :key="`steps-${studio.track.value.id}`"
                :track="studio.track.value"
                :content="song.content.value"
                :studio="studio"
                :editable="editable"
                @hear="hear"
            />
            <TakeLane
                v-else-if="studio.track.value.kind === 'audio'"
                :key="`takes-${studio.track.value.id}`"
                :track="studio.track.value"
                :content="song.content.value"
                :studio="studio"
                :editable="editable"
                @select="selected = $event"
            />
            <NoisePanel
                v-else-if="studio.track.value.kind === 'noise'"
                :track="studio.track.value"
                :editable="editable"
            />
            <PianoRoll
                v-else
                :key="`roll-${studio.track.value.id}`"
                :track="studio.track.value"
                :content="song.content.value"
                :studio="studio"
                :editable="editable"
                @down="studio.down($event)"
                @up="studio.up($event)"
            />
        </section>

        <PlayKeys
            v-if="
                studio.track.value &&
                studio.track.value.kind !== 'audio' &&
                studio.track.value.kind !== 'noise'
            "
            :studio="studio"
        />
        <ChordStrip
            v-if="studio.track.value?.kind === 'notes'"
            :content="song.content.value"
            :studio="studio"
            :editable="editable"
            @select="selected = $event"
        />
    </div>

    <LyricsDialog
        v-if="editable"
        v-model:open="writingLyrics"
        :content="song.content.value"
        :studio="studio"
    />

    <ConflictDialog
        :open="song.conflict.value !== null"
        :edited-by="song.conflict.value?.edited_by"
        thing="song"
        @keep="song.keepMine()"
        @take="song.takeTheirs()"
    />
</template>
