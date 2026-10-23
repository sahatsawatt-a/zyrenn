<script setup lang="ts">
import { Link, router } from '@inertiajs/vue3';
import { Copy, FileText, RotateCcw } from '@lucide/vue';
import { useIntervalFn } from '@vueuse/core';
import { computed, ref, watch } from 'vue';
import { toast } from 'vue-sonner';
import { Button } from '@/components/ui/button';
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle,
} from '@/components/ui/dialog';
import { Spinner } from '@/components/ui/spinner';
import type { DriveFile, Transcript } from '@/lib/drive';
import { transcribe, transcriptOf, transcriptToNote } from '@/lib/drive';
import { copyToClipboard } from '@/lib/utils';

// A recording's words (#76): how far it has got while it works, the words so
// far as they come, then all of them, each piece after where it starts
const open = defineModel<boolean>('open', { required: true });

const props = defineProps<{
    file: DriveFile;
    // May transcribe again and keep it as a note: an editor of this Drive
    editable: boolean;
}>();

const transcript = ref<Transcript | null>(null);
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
        transcript.value = await transcriptOf(props.file.ref_id);
    } catch (error) {
        toast.error((error as Error).message);
    }
};

// While it works it is asked again every two seconds, and no more once done
const polling = useIntervalFn(load, 2000, { immediate: false });

watch(going, (now) => (now && open.value ? polling.resume() : polling.pause()));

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

        if (going.value) {
            polling.resume();
        }
    },
    { immediate: true },
);

// "[00:01:05] the words" into where it starts and what is said
const lines = computed(() =>
    (transcript.value?.text ?? '')
        .split('\n')
        .filter((line) => line.trim() !== '')
        .map((line) => {
            const found = line.match(/^\[(\d\d:\d\d:\d\d)\]\s*(.*)$/);

            return found
                ? { at: found[1].replace(/^00:/, ''), words: found[2] }
                : { at: null, words: line };
        }),
);

const length = computed(() => {
    const ms = transcript.value?.duration_ms;

    if (!ms) {
        return null;
    }

    const s = Math.round(ms / 1000);

    return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
});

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

const keepAsNote = async () => {
    saving.value = true;

    try {
        savedNote.value = await transcriptToNote(props.file.ref_id);
        toast.success(`Saved as “${savedNote.value.title}”.`);
    } catch (error) {
        toast.error((error as Error).message);
    } finally {
        saving.value = false;
    }
};
</script>

<template>
    <Dialog v-model:open="open">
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
                        }}{{ length ? ` · ${length} long` : '' }}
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
                    <template v-else>Not transcribed yet.</template>
                </DialogDescription>
            </DialogHeader>

            <div
                v-if="going"
                class="bg-muted h-1.5 shrink-0 overflow-hidden rounded-full"
                data-test="transcript-progress"
            >
                <div
                    class="bg-primary h-full transition-[width]"
                    :style="{ width: `${transcript?.progress ?? 0}%` }"
                ></div>
            </div>

            <div
                v-if="loading"
                class="text-muted-foreground flex justify-center py-8"
            >
                <Spinner />
            </div>

            <div
                v-else-if="lines.length"
                class="-mx-2 min-h-0 flex-1 overflow-y-auto px-2 text-sm leading-relaxed"
                data-test="transcript-text"
            >
                <p
                    v-for="(line, at) in lines"
                    :key="at"
                    class="flex gap-3 py-0.5"
                >
                    <span
                        v-if="line.at"
                        class="text-muted-foreground w-12 shrink-0 font-mono text-xs leading-6 tabular-nums"
                        >{{ line.at }}</span
                    >
                    <span class="min-w-0 flex-1">{{ line.words }}</span>
                </p>
            </div>

            <p
                v-else-if="transcript?.state === 'done'"
                class="text-muted-foreground py-6 text-center text-sm"
            >
                Nobody says anything in it.
            </p>

            <DialogFooter class="shrink-0 gap-2 sm:justify-between">
                <Button
                    v-if="editable && (transcript === null || !going)"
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
                    <Button variant="outline" @click="copy">
                        <Copy /> Copy
                    </Button>
                    <Button v-if="savedNote" as-child>
                        <Link
                            :href="savedNote.url"
                            data-test="transcript-note-open"
                        >
                            <FileText /> Open the note
                        </Link>
                    </Button>
                    <Button
                        v-else-if="editable"
                        :disabled="saving"
                        data-test="transcript-note"
                        @click="keepAsNote"
                    >
                        <FileText /> Save as a note
                    </Button>
                </div>
            </DialogFooter>
        </DialogContent>
    </Dialog>
</template>
