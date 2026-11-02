<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { toast } from 'vue-sonner';
import { Spinner } from '@/components/ui/spinner';
import type { TranscriptDiff, TranscriptRun } from '@/lib/drive';
import { transcriptRunOf } from '@/lib/drive';
import { formatRelativeTime } from '@/lib/utils';

// How well each run of speech-to-text heard a recording, against the ground
// truth put right by hand: its error rate -- by letters for Thai, which runs
// its words together, by words otherwise -- and, for the one chosen, what it
// got wrong, word by word, letter by letter.
const props = defineProps<{
    fileRef: string;
    runs: TranscriptRun[];
    // There is a ground truth to measure against, and it was gone over to the end
    truth: boolean;
    checked: boolean;
    // A run is still being measured against the truth as it is now
    measuring: boolean;
}>();

const chosen = ref<number | null>(null);
const diff = ref<TranscriptDiff | null>(null);
const loading = ref(false);

// Thai is measured by letters; anything else by words, with letters beside
const byLetters = (run: TranscriptRun) => run.language === 'th';

const percent = (rate: number | null | undefined) =>
    rate === null || rate === undefined
        ? '–'
        : `${(rate * 100).toFixed(rate < 0.1 ? 1 : 0)}%`;

// "ggml-pathumma-large-q5_0" as "pathumma-large"
const modelName = (model: string | null) =>
    model
        ? model.replace(/^ggml-/, '').replace(/-(q\d.*|f16|f32)$/, '')
        : 'Unknown model';

const pick = async (run: TranscriptRun) => {
    chosen.value = run.id;
    diff.value = null;

    if (!run.measure) {
        return;
    }

    loading.value = true;

    try {
        diff.value = (await transcriptRunOf(props.fileRef, run.id)).diff;
    } catch (error) {
        toast.error((error as Error).message);
    } finally {
        loading.value = false;
    }
};

// The latest measured run, open to begin with; again once it is measured anew
const first = computed(
    () => props.runs.find((run) => run.measure) ?? props.runs[0] ?? null,
);

watch(
    () => [first.value?.id, first.value?.measured_at],
    () => {
        const run =
            props.runs.find((one) => one.id === chosen.value) ?? first.value;

        if (run) {
            void pick(run);
        }
    },
    { immediate: true },
);

const chosenRun = computed(
    () => props.runs.find((run) => run.id === chosen.value) ?? null,
);
</script>

<template>
    <div class="flex min-h-0 flex-1 flex-col gap-3 text-sm">
        <p v-if="!truth" class="text-muted-foreground py-4 text-center">
            Put its words right with Edit: they become its ground truth, and
            each time it is transcribed is measured against them.
        </p>

        <template v-else>
            <p
                v-if="!checked"
                class="text-muted-foreground text-xs"
                data-test="transcript-unchecked"
            >
                The ground truth is not checked to the end yet, so these are
                rough.
            </p>

            <!-- Each run, the latest first -->
            <div class="flex shrink-0 flex-col gap-1">
                <button
                    v-for="run in runs"
                    :key="run.id"
                    type="button"
                    class="hover:bg-accent flex cursor-pointer items-center gap-3 rounded-lg border px-3 py-2 text-left"
                    :class="{
                        'border-primary bg-accent/60': run.id === chosen,
                    }"
                    :aria-pressed="run.id === chosen"
                    data-test="transcript-run"
                    @click="pick(run)"
                >
                    <span class="min-w-0 flex-1">
                        <span class="block truncate font-medium">{{
                            modelName(run.model)
                        }}</span>
                        <span class="text-muted-foreground block text-xs">
                            {{ run.language?.toUpperCase() ?? '' }}
                            {{
                                run.finished_at
                                    ? `· ${formatRelativeTime(run.finished_at)}`
                                    : ''
                            }}
                        </span>
                    </span>
                    <span
                        v-if="run.measure"
                        class="text-right tabular-nums"
                        data-test="transcript-rate"
                    >
                        <span class="block text-base font-semibold">{{
                            percent(
                                byLetters(run)
                                    ? run.measure.cer
                                    : run.measure.wer,
                            )
                        }}</span>
                        <span class="text-muted-foreground block text-xs">
                            {{
                                byLetters(run)
                                    ? `letters wrong · ${percent(run.measure.wer)} words`
                                    : `words wrong · ${percent(run.measure.cer)} letters`
                            }}
                        </span>
                    </span>
                    <Spinner v-else-if="measuring" class="size-4" />
                    <span v-else class="text-muted-foreground text-xs"
                        >Not measured</span
                    >
                </button>
            </div>

            <!-- What the chosen run got wrong -->
            <template v-if="chosenRun?.measure">
                <p class="text-muted-foreground text-xs">
                    {{ chosenRun.measure.char_errors }} of
                    {{ chosenRun.measure.chars }} letters,
                    {{ chosenRun.measure.word_errors }} of
                    {{ chosenRun.measure.words }} words.
                    <span class="diff-gone px-0.5">Not heard</span>,
                    <span class="diff-heard px-0.5">heard instead</span>.
                </p>
                <div
                    v-if="loading"
                    class="text-muted-foreground flex justify-center py-6"
                >
                    <Spinner />
                </div>
                <div
                    v-else-if="diff"
                    class="min-h-0 flex-1 overflow-y-auto rounded-lg border p-3 leading-relaxed whitespace-pre-wrap"
                    data-test="transcript-diff"
                >
                    <span
                        v-for="(part, at) in diff"
                        :key="at"
                        :class="{
                            'diff-gone': part[0] === '-',
                            'diff-heard': part[0] === '+',
                        }"
                        >{{ part[1] }}</span
                    >
                </div>
            </template>
        </template>
    </div>
</template>

<style scoped>
.diff-gone {
    border-radius: 0.2rem;
    background-color: rgb(239 68 68 / 0.15);
    color: rgb(185 28 28);
    text-decoration: line-through;
}
.diff-heard {
    border-radius: 0.2rem;
    background-color: rgb(34 197 94 / 0.15);
    color: rgb(21 128 61);
}
:global(.dark) .diff-gone {
    color: rgb(252 165 165);
}
:global(.dark) .diff-heard {
    color: rgb(134 239 172);
}
</style>
