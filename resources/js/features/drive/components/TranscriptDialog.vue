<script setup lang="ts">
import { Link, router } from '@inertiajs/vue3';
import {
    ChevronDown,
    Copy,
    FileDown,
    FileText,
    Pencil,
    RotateCcw,
} from '@lucide/vue';
import { useIntervalFn } from '@vueuse/core';
import { computed, nextTick, ref, watch } from 'vue';
import { toast } from 'vue-sonner';
import SegmentTabs from '@/components/common/SegmentTabs.vue';
import SoundPlayer from '@/components/media/SoundPlayer.vue';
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
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuLabel,
    DropdownMenuSeparator,
    DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Spinner } from '@/components/ui/spinner';
import { Switch } from '@/components/ui/switch';
import TranscriptAccuracy from '@/features/drive/components/TranscriptAccuracy.vue';
import type { DriveFile, Transcript, TranscriptRun } from '@/lib/drive';
import {
    saveTranscript,
    transcribe,
    transcriptOf,
    transcriptToNote,
} from '@/lib/drive';
import { deliver, fetchExport } from '@/lib/exporting';
import { copyToClipboard } from '@/lib/utils';
import { text as transcriptText } from '@/routes/drive/files/transcript';

// A recording, to listen to and read (#76): played at the top, and under it
// its words -- how far they have got while it works, then all of them, each
// piece after where it starts. A piece clicked plays from there, and the one
// being heard is marked as it plays. Done, it can be put right by hand, a
// piece at a time, listening as you go: what is saved is its ground truth,
// and Accuracy shows how far each run of speech-to-text was from it.
const open = defineModel<boolean>('open', { required: true });

const props = defineProps<{
    file: DriveFile;
    // May transcribe again and keep it as a note: an editor of this Drive
    editable: boolean;
    // This machine has speech-to-text
    canTranscribe: boolean;
}>();

const transcript = ref<Transcript | null>(null);
const runs = ref<TranscriptRun[]>([]);
const view = ref<'words' | 'accuracy'>('words');
const loading = ref(false);
const saving = ref(false);
// The note it was kept as: opened from here, since the dialog holds the page
const savedNote = ref<{ url: string; title: string } | null>(null);

const going = computed(
    () =>
        transcript.value?.state === 'waiting' ||
        transcript.value?.state === 'working',
);

const load = async () => {
    try {
        ({ transcript: transcript.value, runs: runs.value } =
            await transcriptOf(props.file.ref_id));
    } catch (error) {
        toast.error((error as Error).message);
    }
};

// A run not yet measured against the truth as it now stands
const measuring = computed(() => {
    const truthAt = transcript.value?.truth_at;

    return (
        !!truthAt &&
        runs.value.some(
            (run) =>
                !run.measured_at ||
                Date.parse(run.measured_at) < Date.parse(truthAt),
        )
    );
});

// While it works, or is measured, it is asked again every two seconds
const polling = useIntervalFn(load, 2000, { immediate: false });

watch(
    () => going.value || measuring.value,
    (now) => (now && open.value ? polling.resume() : polling.pause()),
);

watch(
    open,
    async (isOpen) => {
        if (!isOpen) {
            polling.pause();

            return;
        }

        loading.value = true;
        await load();
        loading.value = false;

        if (going.value || measuring.value) {
            polling.resume();
        }
    },
    { immediate: true },
);

// "[00:01:05] the words" into where it starts and what is said
type Line = {
    // As it is written: "[00:01:05]"
    stamp: string | null;
    // As it is shown: "01:05"
    at: string | null;
    seconds: number | null;
    words: string;
};

const lines = computed<Line[]>(() =>
    (transcript.value?.text ?? '')
        .split('\n')
        .filter((line) => line.trim() !== '')
        .map((line) => {
            const found = line.match(/^\[(\d\d):(\d\d):(\d\d)\]\s*(.*)$/);

            return found
                ? {
                      stamp: `[${found[1]}:${found[2]}:${found[3]}]`,
                      at: `${found[1]}:${found[2]}:${found[3]}`.replace(
                          /^00:/,
                          '',
                      ),
                      seconds: +found[1] * 3600 + +found[2] * 60 + +found[3],
                      words: found[4],
                  }
                : { stamp: null, at: null, seconds: null, words: line };
        }),
);

// ------------------------------------------------------------ Listening
const player = ref<InstanceType<typeof SoundPlayer> | null>(null);
const heard = ref(0);
const text = ref<HTMLDivElement | null>(null);

// The piece being heard: the last to begin by now -- none before it plays
const current = computed(() => {
    let at = -1;

    if (heard.value <= 0) {
        return at;
    }

    lines.value.forEach((line, index) => {
        if (line.seconds !== null && line.seconds <= heard.value + 0.25) {
            at = index;
        }
    });

    return at;
});

const lineAt = (index: number) =>
    text.value?.querySelector<HTMLElement>(`[data-line="${index}"]`) ?? null;

// Kept in sight as it moves on -- unless the reader has scrolled away from
// the piece before, to read somewhere else
watch(current, async (index, before) => {
    const box = text.value?.getBoundingClientRect();
    const was = lineAt(before)?.getBoundingClientRect();
    const following =
        !box || !was || (was.bottom > box.top && was.top < box.bottom);

    await nextTick();

    if (following) {
        lineAt(index)?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    }
});

const playFrom = (seconds: number | null) => {
    if (seconds !== null) {
        player.value?.playFrom(seconds);
    }
};

const length = computed(() => {
    const ms = transcript.value?.duration_ms;

    if (!ms) {
        return null;
    }

    const s = Math.round(ms / 1000);

    return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
});

// Heard afresh, as a new run: the ground truth stays, and it is measured against it
const again = async () => {
    try {
        transcript.value = await transcribe(props.file.ref_id);
        polling.resume();
        router.reload({ only: ['files'] });
    } catch (error) {
        toast.error((error as Error).message);
    }
};

const copy = async () => {
    await copyToClipboard(transcript.value?.text ?? '');
    toast.success('Copied the transcript.');
};

// ------------------------------------------------------------ Putting it right
// A copy of the pieces to change, kept to the dialog until saved
const editing = ref(false);
const draft = ref<Line[]>([]);
const storing = ref(false);
// Gone over to the end, so it can be relied on as the truth
const checked = ref(false);
const wasChecked = computed(() => !!transcript.value?.truth_checked_at);

const changed = computed(
    () =>
        editing.value &&
        (checked.value !== wasChecked.value ||
            draft.value.some(
                (line, at) => line.words !== lines.value[at]?.words,
            )),
);

// The first time, even unchanged: what was heard is taken as the truth
const savable = computed(() => changed.value || !transcript.value?.truth_at);

// Each box as tall as its words
const grow = (box: HTMLTextAreaElement) => {
    box.style.height = 'auto';
    box.style.height = `${box.scrollHeight}px`;
};

const boxAt = (index: number) =>
    text.value?.querySelector<HTMLTextAreaElement>(
        `[data-line="${index}"] textarea`,
    ) ?? null;

const startEditing = async () => {
    draft.value = lines.value.map((line) => ({ ...line }));
    checked.value = wasChecked.value;
    view.value = 'words';
    editing.value = true;
    await nextTick();
    text.value?.querySelectorAll('textarea').forEach(grow);
    boxAt(Math.max(0, current.value))?.focus();
};

// Enter goes on to the next piece rather than breaking this one in two
const next = (index: number) => {
    const box = boxAt(index + 1);

    box?.focus();
    box?.setSelectionRange(box.value.length, box.value.length);
};

const saveEdits = async () => {
    storing.value = true;

    try {
        transcript.value = await saveTranscript(
            props.file.ref_id,
            draft.value
                .map((line) =>
                    line.stamp ? `${line.stamp} ${line.words}` : line.words,
                )
                .join('\n'),
            checked.value,
        );
        editing.value = false;
        toast.success('Kept as its ground truth.');
        await load();
    } catch (error) {
        toast.error((error as Error).message);
    } finally {
        storing.value = false;
    }
};

// Closing with corrections not yet kept: kept open, and said why
const setOpen = (isOpen: boolean) => {
    if (!isOpen && changed.value) {
        toast.info('Save your corrections, or cancel them, first.');

        return;
    }

    if (!isOpen) {
        editing.value = false;
    }

    open.value = isOpen;
};

// A .txt file: a line a piece after where it starts, or the words alone
const download = async (times: boolean) => {
    try {
        await deliver(
            await fetchExport(
                transcriptText.url(props.file.ref_id, {
                    query: { times: times ? 1 : 0 },
                }),
                `${props.file.name.replace(/\.[^.]+$/, '')}.txt`,
                'text/plain',
                'Couldn’t make the text file.',
                true,
            ),
            'download',
        );
    } catch (error) {
        toast.error((error as Error).message);
    }
};

// Each piece after where it starts, or the words alone, to read on
const keepAsNote = async (times: boolean) => {
    saving.value = true;

    try {
        const note = await transcriptToNote(props.file.ref_id, times);
        savedNote.value = note;
        toast.success(`Saved as “${note.title}”.`, {
            action: { label: 'Open', onClick: () => router.visit(note.url) },
        });
    } catch (error) {
        toast.error((error as Error).message);
    } finally {
        saving.value = false;
    }
};
</script>

<template>
    <Dialog :open="open" @update:open="setOpen">
        <DialogContent class="flex max-h-[90dvh] flex-col sm:max-w-2xl">
            <DialogHeader>
                <DialogTitle class="truncate pr-6">{{ file.name }}</DialogTitle>
                <DialogDescription>
                    <template v-if="transcript?.state === 'done'">
                        What it says{{
                            transcript.language &&
                            transcript.language !== 'auto'
                                ? `, in ${transcript.language.toUpperCase()}`
                                : ''
                        }}{{ length ? ` · ${length} long` : ''
                        }}{{
                            transcript.truth_checked_at
                                ? ' · ground truth, checked'
                                : transcript.truth_at
                                  ? ' · ground truth, being put right'
                                  : ''
                        }}
                    </template>
                    <template v-else-if="transcript?.state === 'waiting'">
                        Waiting its turn to be transcribed…
                    </template>
                    <template v-else-if="transcript?.state === 'working'">
                        Transcribing: {{ transcript.progress }}%
                    </template>
                    <template v-else-if="transcript?.state === 'failed'">
                        Couldn’t transcribe it: {{ transcript.error }}
                    </template>
                    <template v-else-if="canTranscribe"
                        >Not transcribed yet.</template
                    >
                    <template v-else>A recording.</template>
                </DialogDescription>
            </DialogHeader>

            <SoundPlayer
                ref="player"
                :src="file.url"
                class="shrink-0"
                @timeupdate="heard = $event"
            />

            <SegmentTabs
                v-if="transcript?.state === 'done' && runs.length && !editing"
                v-model="view"
                :options="[
                    {
                        value: 'words',
                        label: 'Words',
                        test: 'transcript-words',
                    },
                    {
                        value: 'accuracy',
                        label: 'Accuracy',
                        test: 'transcript-accuracy',
                    },
                ]"
                label="Show"
                class="shrink-0 self-start"
            />

            <TranscriptAccuracy
                v-if="view === 'accuracy' && !editing"
                :file-ref="file.ref_id"
                :runs="runs"
                :truth="!!transcript?.truth_at"
                :checked="!!transcript?.truth_checked_at"
                :measuring="measuring"
            />

            <div
                v-else-if="going"
                class="bg-muted h-1.5 shrink-0 overflow-hidden rounded-full"
                data-test="transcript-progress"
            >
                <div
                    class="bg-primary h-full transition-[width]"
                    :style="{ width: `${transcript?.progress ?? 0}%` }"
                ></div>
            </div>

            <template v-if="view === 'accuracy' && !editing"></template>
            <!-- Kept from whoever can only look, until checked to the end -->
            <p
                v-else-if="transcript?.held"
                class="text-muted-foreground py-6 text-center text-sm"
                data-test="transcript-held"
            >
                {{
                    transcript.held_by
                        ? `Being checked by ${transcript.held_by}.`
                        : 'Being checked.'
                }}
                Its words show here once they are checked to the end.
            </p>
            <div
                v-else-if="loading"
                class="text-muted-foreground flex justify-center py-8"
            >
                <Spinner />
            </div>

            <div
                v-else-if="lines.length"
                ref="text"
                class="-mx-2 min-h-0 flex-1 overflow-y-auto px-2 text-sm leading-relaxed"
                data-test="transcript-text"
            >
                <!-- Put right: each piece's words in a box, its time still
                     playing from there, to listen as you correct -->
                <template v-if="editing">
                    <div
                        v-for="(line, at) in draft"
                        :key="at"
                        class="flex gap-3 rounded-md px-1 py-0.5"
                        :class="{ 'bg-sky-500/10': at === current }"
                        :data-line="at"
                        data-test="transcript-edit-line"
                    >
                        <button
                            v-if="line.seconds !== null"
                            type="button"
                            class="hover:text-foreground w-12 shrink-0 cursor-pointer self-start rounded font-mono text-xs leading-8 tabular-nums"
                            :class="
                                at === current
                                    ? 'text-sky-600 dark:text-sky-400'
                                    : 'text-muted-foreground'
                            "
                            :aria-label="`Play from ${line.at}`"
                            @click="playFrom(line.seconds)"
                        >
                            {{ line.at }}
                        </button>
                        <textarea
                            v-model="line.words"
                            rows="1"
                            :aria-label="`Words at ${line.at ?? 'the start'}`"
                            class="border-input focus-visible:border-ring focus-visible:ring-ring/50 min-w-0 flex-1 resize-none rounded-md border bg-transparent px-2 py-1 leading-relaxed outline-none focus-visible:ring-[3px]"
                            @input="grow($event.target as HTMLTextAreaElement)"
                            @keydown.enter.exact.prevent="next(at)"
                        />
                    </div>
                </template>
                <template v-for="(line, at) in lines" v-else :key="at">
                    <button
                        v-if="line.seconds !== null"
                        type="button"
                        class="hover:bg-accent flex w-full cursor-pointer gap-3 rounded-md px-1 py-0.5 text-left"
                        :class="{
                            'text-foreground bg-sky-500/10': at === current,
                        }"
                        :data-line="at"
                        :aria-current="at === current ? 'true' : undefined"
                        data-test="transcript-line"
                        @click="playFrom(line.seconds)"
                    >
                        <span
                            class="w-12 shrink-0 font-mono text-xs leading-6 tabular-nums"
                            :class="
                                at === current
                                    ? 'text-sky-600 dark:text-sky-400'
                                    : 'text-muted-foreground'
                            "
                            >{{ line.at }}</span
                        >
                        <span class="min-w-0 flex-1">{{ line.words }}</span>
                    </button>
                    <p v-else class="px-1 py-0.5">{{ line.words }}</p>
                </template>
            </div>

            <p
                v-else-if="transcript?.state === 'done'"
                class="text-muted-foreground py-6 text-center text-sm"
            >
                Nobody says anything in it.
            </p>

            <DialogFooter
                v-if="editing"
                class="shrink-0 gap-2 sm:items-center sm:justify-between"
            >
                <label class="flex items-center gap-2 text-sm">
                    <Switch v-model="checked" data-test="transcript-checked" />
                    Checked to the end
                </label>
                <div class="flex gap-2">
                    <Button
                        variant="outline"
                        :disabled="storing"
                        @click="editing = false"
                    >
                        Cancel
                    </Button>
                    <Button
                        :disabled="storing || !savable"
                        data-test="transcript-save"
                        @click="saveEdits"
                    >
                        Save
                    </Button>
                </div>
            </DialogFooter>

            <DialogFooter v-else class="shrink-0 gap-2 sm:justify-between">
                <Button
                    v-if="
                        editable &&
                        canTranscribe &&
                        (transcript === null || !going)
                    "
                    variant="ghost"
                    data-test="transcribe-again"
                    @click="again"
                >
                    <RotateCcw />
                    {{ transcript ? 'Transcribe again' : 'Transcribe' }}
                </Button>
                <span v-else></span>
                <div
                    v-if="transcript?.state === 'done' && lines.length"
                    class="flex gap-2"
                >
                    <!-- On a phone, room for the rest: Copy is its picture alone -->
                    <Button variant="outline" aria-label="Copy" @click="copy">
                        <Copy /><span class="hidden sm:inline">Copy</span>
                    </Button>
                    <Button
                        v-if="editable"
                        variant="outline"
                        data-test="transcript-edit"
                        @click="startEditing"
                    >
                        <Pencil /> Edit
                    </Button>
                    <DropdownMenu>
                        <DropdownMenuTrigger as-child>
                            <Button
                                :disabled="saving"
                                data-test="transcript-export"
                            >
                                <FileDown /> Export <ChevronDown />
                            </Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end" class="w-56">
                            <template v-if="!transcript.truth_checked_at">
                                <DropdownMenuLabel
                                    class="text-muted-foreground text-xs font-normal"
                                    data-test="transcript-note-unchecked"
                                >
                                    Not checked to the end yet: mistakes go out
                                    with it.
                                </DropdownMenuLabel>
                                <DropdownMenuSeparator />
                            </template>
                            <DropdownMenuLabel
                                class="text-muted-foreground text-xs"
                                >Text file (.txt)</DropdownMenuLabel
                            >
                            <DropdownMenuItem
                                data-test="transcript-text-words"
                                @select="download(false)"
                            >
                                <FileDown /> Words only
                            </DropdownMenuItem>
                            <DropdownMenuItem
                                data-test="transcript-text-times"
                                @select="download(true)"
                            >
                                <FileDown /> With times
                            </DropdownMenuItem>
                            <template v-if="editable">
                                <DropdownMenuSeparator />
                                <DropdownMenuLabel
                                    class="text-muted-foreground text-xs"
                                    >Note</DropdownMenuLabel
                                >
                                <DropdownMenuItem v-if="savedNote" as-child>
                                    <Link
                                        :href="savedNote.url"
                                        data-test="transcript-note-open"
                                    >
                                        <FileText /> Open the note
                                    </Link>
                                </DropdownMenuItem>
                                <template v-else>
                                    <DropdownMenuItem
                                        data-test="transcript-note-words"
                                        @select="keepAsNote(false)"
                                    >
                                        <FileText /> Words only
                                    </DropdownMenuItem>
                                    <DropdownMenuItem
                                        data-test="transcript-note-times"
                                        @select="keepAsNote(true)"
                                    >
                                        <FileText /> With times
                                    </DropdownMenuItem>
                                </template>
                            </template>
                        </DropdownMenuContent>
                    </DropdownMenu>
                </div>
            </DialogFooter>
        </DialogContent>
    </Dialog>
</template>
