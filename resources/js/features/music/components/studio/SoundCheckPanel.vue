<script setup lang="ts">
import { AlertTriangle, Info, Square, Stethoscope } from '@lucide/vue';
import { computed, onBeforeUnmount, ref } from 'vue';
import { toast } from 'vue-sonner';
import { Button } from '@/components/ui/button';
import { soundCheck } from '../../engine/soundCheck';
import { decibels, soundOf } from '../../lib/soundcheck';
import type { SongContent } from '../../lib/song';
import type { StudioPlan } from '../../composables/useStudio';

// What can be measured of how a song sounds, said in words, each with the way
// to the track it is about. Its result stays in the song, so the AI reads the
// same thing. It can't say whether a song is good.

const props = defineProps<{
    content: SongContent;
    studio: StudioPlan;
    editable: boolean;
}>();

const emit = defineEmits<{ track: [id: string] }>();

const running = ref(false);
const doing = ref('');
const done = ref(0);
let stop: AbortController | null = null;

const result = computed(() => props.content.check ?? null);
const changed = computed(
    () => !!result.value && result.value.of !== soundOf(props.content),
);

const run = async () => {
    running.value = true;
    done.value = 0;
    stop = new AbortController();

    try {
        const found = await soundCheck(
            props.content,
            (file) => props.studio.studio.buffer(file),
            {
                signal: stop.signal,
                progress: (what, along) => {
                    doing.value = what;
                    done.value = along;
                },
            },
        );

        props.content.check = found;
    } catch (error) {
        if ((error as Error).name !== 'AbortError') {
            toast.error((error as Error).message || 'Couldn’t check the song.');
        }
    } finally {
        running.value = false;
        stop = null;
    }
};

onBeforeUnmount(() => stop?.abort());

/** Across a bar, from -48 dB to 0. */
const reach = (rms: number) =>
    `${Math.max(2, Math.min(100, ((rms + 48) / 48) * 100))}%`;
const whole = (value: number) => `${Math.round(value)} dB`;

const hasTrack = (id: string) =>
    props.content.tracks.some((track) => track.id === id);

const problems = computed(
    () =>
        result.value?.notes.filter((note) => note.level === 'problem').length ??
        0,
);
</script>

<template>
    <div class="grid gap-4" data-test="music-sound-check">
        <div class="flex flex-wrap items-center gap-2">
            <Button v-if="!running" data-test="music-check-run" @click="run">
                <Stethoscope />
                {{ result ? 'Check again' : 'Check the sound' }}
            </Button>
            <Button
                v-else
                variant="outline"
                data-test="music-check-stop"
                @click="stop?.abort()"
            >
                <Square />
                Stop
            </Button>
            <span v-if="running" class="text-muted-foreground text-sm">
                {{ doing }}… {{ Math.round(done * 100) }}%
            </span>
            <span
                v-else-if="changed"
                class="text-muted-foreground text-sm"
                data-test="music-check-changed"
            >
                The song has changed since this check.
            </span>
        </div>

        <p
            v-if="!editable"
            class="text-muted-foreground text-xs"
            data-test="music-check-not-kept"
        >
            You can only view this song, so a check stays on this screen until
            you leave.
        </p>
        <p
            v-if="!result && !running"
            class="text-muted-foreground max-w-prose text-sm"
        >
            Plays the whole song and each track by itself, without sound, and
            says what is too quiet, too loud or drowning the rest. A full song
            can take several minutes.
        </p>

        <template v-if="result">
            <ul class="grid gap-2" data-test="music-check-notes">
                <li
                    v-for="(note, at) in result.notes"
                    :key="at"
                    class="flex items-start gap-2 text-sm"
                    :data-level="note.level"
                >
                    <AlertTriangle
                        v-if="note.level === 'problem'"
                        class="text-destructive mt-0.5 size-4 shrink-0"
                    />
                    <Info
                        v-else
                        class="text-muted-foreground mt-0.5 size-4 shrink-0"
                    />
                    <span class="min-w-0 flex-1">{{ note.text }}</span>
                    <Button
                        v-if="note.track && hasTrack(note.track)"
                        variant="outline"
                        size="sm"
                        class="shrink-0"
                        data-test="music-check-go"
                        @click="emit('track', note.track)"
                    >
                        Open
                    </Button>
                </li>
                <li
                    v-if="!result.notes.length"
                    class="text-sm"
                    data-test="music-check-clean"
                >
                    Nothing to flag in the levels. Whether it feels right is for
                    your ears.
                </li>
            </ul>

            <div class="grid content-start items-start gap-4 lg:grid-cols-2">
                <section v-if="result.sections.length" class="grid gap-1.5">
                    <h3 class="text-sm font-medium">Loudness by section</h3>
                    <div
                        v-for="section in result.sections"
                        :key="section.bar"
                        class="grid grid-cols-[6rem_1fr_3.25rem] items-center gap-2 text-xs"
                    >
                        <span class="truncate">{{ section.name }}</span>
                        <span class="bg-muted h-2 overflow-hidden rounded-sm">
                            <span
                                class="bg-primary block h-full"
                                :style="{ width: reach(section.rms) }"
                            />
                        </span>
                        <span
                            class="text-muted-foreground text-right tabular-nums"
                        >
                            {{ whole(section.rms) }}
                        </span>
                    </div>
                </section>
                <section v-if="result.tracks.length" class="grid gap-1.5">
                    <h3 class="text-sm font-medium">
                        Loudest moment of each track
                    </h3>
                    <div
                        v-for="track in result.tracks"
                        :key="track.id"
                        class="grid grid-cols-[6rem_1fr_3.25rem] items-center gap-2 text-xs"
                    >
                        <span class="truncate">{{ track.name }}</span>
                        <span class="bg-muted h-2 overflow-hidden rounded-sm">
                            <span
                                class="bg-primary block h-full"
                                :style="{ width: reach(decibels(track.peak)) }"
                            />
                        </span>
                        <span
                            class="text-muted-foreground text-right tabular-nums"
                        >
                            {{ whole(decibels(track.peak)) }}
                        </span>
                    </div>
                </section>
            </div>
            <p
                class="text-muted-foreground text-xs"
                data-test="music-check-summary"
            >
                {{ problems }} to fix · whole song {{ whole(result.rms) }} on
                average, peak {{ whole(decibels(result.peak)) }}.
                <template v-if="result.lufs != null">
                    {{ result.lufs }} LUFS, range {{ result.range }} LU, true
                    peak {{ result.truePeak }} dBTP.
                </template>
            </p>
        </template>
    </div>
</template>
