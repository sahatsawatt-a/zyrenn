<script setup lang="ts">
import { AudioLines, Copy } from '@lucide/vue';
import { computed, ref } from 'vue';
import { toast } from 'vue-sonner';
import { Button } from '@/components/ui/button';
import {
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
    SelectValue,
} from '@/components/ui/select';
import { Spinner } from '@/components/ui/spinner';
import type { Heard, LabPick } from '@/features/lab/api';
import { transcribeLive } from '@/features/lab/api';
import LabFile from '@/features/lab/components/LabFile.vue';
import { copyToClipboard } from '@/lib/utils';

// Whisper, plainly: a recording made into words as you watch, each piece
// after where it starts -- a click on that plays it from there
const recording = ref<LabPick | null>(null);
const language = ref('auto');
const busy = ref(false);
const problem = ref<string | null>(null);
const progress = ref(0);
const lines = ref<{ at: string; words: string }[]>([]);
const heard = ref<Heard | null>(null);
const player = ref<HTMLMediaElement | null>(null);

const LANGUAGES = [
    { value: 'auto', label: 'Tell by itself' },
    { value: 'th', label: 'Thai' },
    { value: 'en', label: 'English' },
];

const clock = (ms: number) => {
    const s = Math.floor(ms / 1000);
    const h = Math.floor(s / 3600);
    const mm = String(Math.floor((s % 3600) / 60)).padStart(h ? 2 : 1, '0');

    return `${h ? `${h}:` : ''}${mm}:${String(s % 60).padStart(2, '0')}`;
};

const seconds = (at: string) =>
    at.split(':').reduce((sum, part) => sum * 60 + Number(part), 0);

const transcribe = async () => {
    if (!recording.value) {
        return;
    }

    busy.value = true;
    problem.value = null;
    progress.value = 0;
    lines.value = [];
    heard.value = null;

    try {
        await transcribeLive(recording.value, language.value, (line) => {
            if (line.type === 'progress') {
                progress.value = line.pct;
            } else if (line.type === 'segment') {
                lines.value.push({ at: line.t, words: line.text });
            } else if (line.type === 'result') {
                heard.value = line;
                progress.value = 100;
                // The finished pieces, with their exact starts
                lines.value = line.segments
                    .filter((segment) => segment.text)
                    .map((segment) => ({
                        at: clock(segment.from ?? 0),
                        words: segment.text,
                    }));
            } else {
                problem.value = line.message;
            }
        });
    } catch (error) {
        problem.value = (error as Error).message;
    } finally {
        busy.value = false;
    }
};

const playFrom = (at: string) => {
    if (player.value) {
        player.value.currentTime = seconds(at);
        void player.value.play();
    }
};

// The model's file name as people know it: ggml-pathumma-large-q5_0 is Pathumma
const modelName = (model: string | null) => {
    if (!model) {
        return null;
    }

    if (model.includes('pathumma')) {
        return 'by Pathumma (Thai)';
    }

    return model.includes('turbo')
        ? 'by Whisper turbo'
        : `by ${model.replace(/^ggml-/, '')}`;
};

const about = computed(() => {
    const done = heard.value;

    if (!done) {
        return null;
    }

    return [
        done.language ? `Heard ${done.language.toUpperCase()}` : null,
        done.duration_ms ? `${clock(done.duration_ms)} of sound` : null,
        modelName(done.model),
        `took ${(done.ms / 1000).toFixed(1)} s on the ${done.backend === 'cuda' ? 'GPU' : 'CPU'}`,
    ]
        .filter(Boolean)
        .join(' · ');
});

const copy = async () => {
    await copyToClipboard(heard.value?.text ?? '');
    toast.success('Copied the words.');
};
</script>

<template>
    <div class="flex flex-col gap-5">
        <p class="text-muted-foreground text-sm">
            Whisper turns speech into words, on this machine (whisper.cpp): Thai
            by NECTEC's Pathumma, made for Thai, everything else by
            large-v3-turbo. Silence is skipped; it can tell the language by
            itself.
        </p>

        <div class="grid items-end gap-4 sm:grid-cols-[1fr_auto]">
            <LabFile
                v-model="recording"
                label="A recording"
                accept="audio/*,video/*"
                :kinds="['audio', 'video']"
            />
            <div class="flex flex-col gap-1.5">
                <p class="text-sm font-medium">Language</p>
                <Select v-model="language">
                    <SelectTrigger class="w-full sm:w-44" aria-label="Language">
                        <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                        <SelectItem
                            v-for="option in LANGUAGES"
                            :key="option.value"
                            :value="option.value"
                            >{{ option.label }}</SelectItem
                        >
                    </SelectContent>
                </Select>
            </div>
        </div>

        <video
            v-if="recording && recording.kind === 'video'"
            ref="player"
            :src="recording.url"
            controls
            class="max-h-64 w-full rounded-xl bg-black"
        />
        <audio
            v-else-if="recording"
            ref="player"
            :src="recording.url"
            controls
            class="w-full"
        />

        <div class="flex items-center gap-3">
            <Button
                :disabled="!recording || busy"
                data-test="lab-transcribe"
                @click="transcribe"
            >
                <Spinner v-if="busy" />
                <AudioLines v-else />
                Transcribe
            </Button>
            <p v-if="problem" class="text-destructive text-sm">{{ problem }}</p>
        </div>

        <div
            v-if="busy"
            class="bg-muted h-1.5 overflow-hidden rounded-full"
            data-test="lab-progress"
        >
            <div
                class="bg-primary h-full transition-[width]"
                :style="{ width: `${progress}%` }"
            ></div>
        </div>

        <div v-if="lines.length" class="flex flex-col gap-2">
            <div class="flex flex-wrap items-center justify-between gap-2">
                <p class="text-muted-foreground text-xs">
                    {{ about ?? `Transcribing: ${progress}%` }}
                </p>
                <Button v-if="heard" variant="ghost" size="sm" @click="copy">
                    <Copy /> Copy
                </Button>
            </div>
            <div
                class="max-h-[60dvh] overflow-y-auto rounded-xl border p-3 text-sm leading-relaxed"
                data-test="lab-words"
            >
                <p
                    v-for="(line, at) in lines"
                    :key="at"
                    class="flex gap-3 py-0.5"
                >
                    <button
                        type="button"
                        class="text-muted-foreground hover:text-primary w-14 shrink-0 text-left font-mono text-xs leading-6 tabular-nums"
                        :aria-label="`Play from ${line.at}`"
                        @click="playFrom(line.at)"
                    >
                        {{ line.at.replace(/^00:/, '') }}
                    </button>
                    <span class="min-w-0 flex-1">{{ line.words }}</span>
                </p>
            </div>
        </div>
    </div>
</template>
