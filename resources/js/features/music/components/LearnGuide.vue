<script setup lang="ts">
import { Check, ChevronDown, GraduationCap, X } from '@lucide/vue';
import { computed, ref } from 'vue';
import { Button } from '@/components/ui/button';
import type { SongContent } from '../lib/song';

// Making a song a step at a time, for someone new to it: each step says
// what to do and what the words mean, offers to show how, and ticks itself
// off as the song comes to have it -- a beat, chords, a tune, a voice, its
// parts named. Folded away, or put away for good, at any time.
const props = defineProps<{ content: SongContent }>();

const emit = defineEmits<{
    show: [step: 'beat' | 'chords' | 'tune' | 'voice' | 'parts'];
}>();

const KEY = 'zyrenn.music.guide';
const away = ref(read() === 'away');
const open = ref(true);

function read(): string | null {
    try {
        return localStorage.getItem(KEY);
    } catch {
        return null;
    }
}

const putAway = () => {
    away.value = true;

    try {
        localStorage.setItem(KEY, 'away');
    } catch {
        // Storage blocked: away for this visit
    }
};

const notes = computed(() =>
    props.content.tracks.filter((one) => one.kind === 'notes'),
);

/** A track that holds chords: three notes or more starting together. */
const hasChords = computed(() =>
    notes.value.some((one) => {
        const starts = new Map<number, number>();
        (one.notes ?? []).forEach((note) =>
            starts.set(note.t, (starts.get(note.t) ?? 0) + 1),
        );

        return [...starts.values()].some((n) => n >= 3);
    }),
);

const steps = computed(() => [
    {
        key: 'beat' as const,
        title: 'Make a beat',
        done: props.content.tracks.some(
            (one) => one.kind === 'drums' && (one.notes?.length ?? 0) >= 4,
        ),
        what: 'Pick the Drums track and tap squares on the grid. Each column is a sixteenth of a beat; four make a beat, and the beats make a bar. A kick on 1 and 3 and a snare on 2 and 4 is the beat of most songs.',
        show: 'Put a rock beat in',
    },
    {
        key: 'chords' as const,
        title: 'Add chords',
        done: hasChords.value,
        what: 'A chord is a few notes played together. The song’s key -- C major, A minor -- picks seven chords that sound right together; the chord strip under the keys has them. Press one to hear it.',
        show: 'Write C, G, Am, F in',
    },
    {
        key: 'tune' as const,
        title: 'Play a tune',
        done: notes.value.some(
            (one) =>
                (one.notes?.length ?? 0) >= 6 &&
                !['Chords', 'Bass'].includes(one.name),
        ),
        what: 'Pick an instrument track and play the on-screen keys, or the computer’s: A to ; along the middle row. Press Record first, and what you play is kept where you played it.',
        show: 'Pick the piano',
    },
    {
        key: 'voice' as const,
        title: 'Sing or play along',
        done: props.content.tracks.some((one) => (one.takes?.length ?? 0) > 0),
        what: 'Add a Recording track, use the microphone and press Record: the song plays while you sing. Headphones keep the song out of the recording.',
        show: 'Add a recording track',
    },
    {
        key: 'parts' as const,
        title: 'Name its parts',
        done: (props.content.sections?.length ?? 0) > 0,
        what: 'Songs have parts -- a verse, a chorus. Name them, and tap a name on the ruler to play from there. In Full you can also copy bars to make the chorus come round again.',
        show: 'Mark this as the verse',
    },
]);

const done = computed(() => steps.value.filter((step) => step.done).length);
const now = computed(() => steps.value.find((step) => !step.done) ?? null);
</script>

<template>
    <div
        v-if="!away"
        class="rounded-xl border bg-sky-500/5 p-3 text-sm"
        data-test="music-guide"
    >
        <div class="flex items-center gap-2">
            <GraduationCap class="size-4 text-sky-600 dark:text-sky-400" />
            <button
                type="button"
                class="flex flex-1 items-center gap-1 text-left font-medium"
                :aria-expanded="open"
                @click="open = !open"
            >
                Learn as you go
                <span class="text-muted-foreground font-normal">
                    · {{ done }} of {{ steps.length }}
                </span>
                <ChevronDown
                    class="size-4 transition-transform"
                    :class="{ '-rotate-90': !open }"
                />
            </button>
            <Button
                variant="ghost"
                size="icon-sm"
                aria-label="Put the guide away"
                @click="putAway"
            >
                <X />
            </Button>
        </div>

        <ol v-if="open" class="mt-2 grid gap-1.5">
            <li
                v-for="(step, at) in steps"
                :key="step.key"
                class="rounded-lg px-2 py-1.5"
                :class="step.key === now?.key ? 'bg-background border' : ''"
                :data-done="step.done"
                data-test="music-guide-step"
            >
                <div class="flex items-center gap-2">
                    <span
                        class="flex size-5 shrink-0 items-center justify-center rounded-full text-[11px] font-semibold"
                        :class="
                            step.done
                                ? 'bg-emerald-500 text-white'
                                : 'bg-muted text-muted-foreground'
                        "
                    >
                        <Check v-if="step.done" class="size-3" />
                        <template v-else>{{ at + 1 }}</template>
                    </span>
                    <span
                        :class="{
                            'text-muted-foreground line-through': step.done,
                        }"
                        >{{ step.title }}</span
                    >
                </div>
                <template v-if="step.key === now?.key">
                    <p
                        class="text-muted-foreground mt-1 ml-7 text-xs leading-relaxed"
                    >
                        {{ step.what }}
                    </p>
                    <Button
                        variant="outline"
                        size="sm"
                        class="mt-1.5 ml-7"
                        :data-test="`music-guide-show-${step.key}`"
                        @click="emit('show', step.key)"
                    >
                        {{ step.show }}
                    </Button>
                </template>
            </li>
        </ol>
        <p v-if="open && !now" class="text-muted-foreground mt-2 text-xs">
            That is a song. Switch to Full above for every setting: swing, tempo
            changes, copying bars, MIDI files.
        </p>
    </div>
</template>
