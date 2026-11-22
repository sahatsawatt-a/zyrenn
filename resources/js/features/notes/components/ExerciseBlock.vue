<script setup lang="ts">
import { NodeViewWrapper } from '@tiptap/vue-3';
import type { NodeViewProps } from '@tiptap/vue-3';
import { ClipboardCheck, ExternalLink } from '@lucide/vue';
import {
    computed,
    defineAsyncComponent,
    onBeforeUnmount,
    ref,
    watch,
} from 'vue';
import ExercisePrint from '@/features/exercises/components/ExercisePrint.vue';
import {
    readFence,
    signedIn,
    throughLink,
    writeFence,
} from '@/features/exercises/lib/exercises';
import type { Doing } from '@/features/exercises/lib/exercises';
import { caretAfterBlock } from '@/features/notes/lib/links';
import { publicNote } from '@/features/notes/lib/publicNote';
import { holdPrint } from '@/lib/printReady';
import { show as exercisePage } from '@/routes/exercises';

// One of the Exercises app's exercises, done in the note: a ```exercise
// fence naming it -- "ref: k3x9m2p7qa", and its title for whoever reads the
// Markdown (App\Support\Note\NoteExercises reads the same lines). Checked on
// the server and kept as a try, as on its own page; through the note's
// public link it is checked and nothing kept. On paper, its questions and,
// for those who may change it, the answers after them.
const props = defineProps<NodeViewProps>();

// Doing it comes with the block, fetched beside the exercise itself; no
// note without an exercise pays for it (hidden in print, where
// ExercisePrint shows the questions)
const loadRunner = () =>
    import('@/features/exercises/components/ExerciseRunner.vue');
const ExerciseRunner = defineAsyncComponent(loadRunner);
void loadRunner();
const ExercisePickerDialog = defineAsyncComponent(
    () => import('@/features/exercises/components/ExercisePickerDialog.vue'),
);

// The PDF printer waits for the exercise to come
const releasePrint = holdPrint();
onBeforeUnmount(releasePrint);

const kept = computed(() => readFence(props.node.textContent));
const editable = computed(() => props.editor.isEditable);

const doer = computed(() =>
    kept.value
        ? publicNote.value
            ? throughLink(publicNote.value, kept.value.ref)
            : signedIn(kept.value.ref)
        : null,
);

const doing = ref<Doing | null>(null);
const problem = ref('');

watch(
    doer,
    async (now) => {
        doing.value = null;
        problem.value = '';

        if (!now) {
            releasePrint();

            return;
        }

        try {
            doing.value = await now.load();
        } catch (thrown) {
            problem.value =
                thrown instanceof Error
                    ? thrown.message
                    : 'This exercise couldn’t be loaded.';
        } finally {
            releasePrint();
        }
    },
    { immediate: true },
);

/** Writes the exercise into the fence, which is what is saved. */
const write = (ref: string, title: string) => {
    const from = props.getPos();

    if (typeof from !== 'number') {
        return;
    }

    props.editor
        .chain()
        .focus()
        .insertContentAt(
            { from: from + 1, to: from + props.node.nodeSize - 1 },
            writeFence(ref, title),
        )
        .run();
    // The caret out of its hidden text, on the line after it
    caretAfterBlock(props.editor, from);
};

const choosing = ref(false);

const picked = (exercise: { ref_id: string; title: string }) =>
    write(exercise.ref_id, exercise.title);

const href = computed(() =>
    kept.value ? exercisePage.url(kept.value.ref) : '',
);
// One with no questions yet -- just made -- is written on its own page
const writeHref = computed(() =>
    kept.value
        ? exercisePage.url(kept.value.ref, { query: { tab: 'edit' } })
        : '',
);
</script>

<template>
    <NodeViewWrapper class="exercise-block" data-test="exercise-block">
        <div class="exercise-toolbar" contenteditable="false">
            <ClipboardCheck class="size-3.5 shrink-0" />
            <span class="exercise-kind">Exercise</span>
            <span class="ml-auto flex items-center gap-1">
                <button
                    v-if="kept && editable"
                    type="button"
                    data-test="exercise-block-change"
                    @click="choosing = true"
                >
                    Change
                </button>
                <a
                    v-if="kept && !publicNote"
                    :href="href"
                    class="inline-flex items-center gap-1"
                    data-test="exercise-block-open"
                    >Open <ExternalLink class="size-3"
                /></a>
            </span>
        </div>

        <div contenteditable="false" @mousedown.stop>
            <a
                v-if="doing && doing.editable && !doing.questions.length"
                :href="writeHref"
                class="exercise-message exercise-write"
                data-test="exercise-block-write"
                >No questions yet: write them in Exercises</a
            >
            <ExerciseRunner
                v-else-if="doing && doer"
                :doing="doing"
                :doer="doer"
                @reloaded="doing = $event"
            />
            <div
                v-else-if="problem"
                class="exercise-message"
                data-test="exercise-block-problem"
            >
                {{ problem
                }}<template v-if="kept?.title"> ({{ kept.title }})</template>
            </div>
            <div v-else-if="!kept" class="exercise-message">
                <button
                    v-if="editable"
                    type="button"
                    class="exercise-choose"
                    data-test="exercise-block-choose"
                    @click="choosing = true"
                >
                    Choose or make an exercise
                </button>
                <p v-else>No exercise chosen.</p>
            </div>
            <div v-else class="exercise-message">Loading…</div>
        </div>

        <!-- Printed, or in a PDF: the questions, then their answers -->
        <ExercisePrint
            v-if="doing"
            class="exercise-block-print"
            contenteditable="false"
            :doing="doing"
        />

        <ExercisePickerDialog
            v-if="editable && choosing"
            v-model:open="choosing"
            @pick="picked"
        />

        <!-- The fence's own text: what it names, kept out of sight -->
        <pre class="exercise-source"><code /></pre>
    </NodeViewWrapper>
</template>

<style scoped>
.exercise-block {
    margin: 1rem 0;
}

.exercise-toolbar {
    display: flex;
    align-items: center;
    gap: 0.25rem;
    margin-bottom: 0.25rem;
    font-size: 0.75rem;
    color: var(--muted-foreground);
}

.exercise-toolbar button,
.exercise-toolbar a {
    padding: 0.125rem 0.5rem;
    border-radius: var(--radius-sm);
}

.exercise-toolbar button:hover,
.exercise-toolbar a:hover {
    color: var(--foreground);
    background-color: var(--muted);
}

.exercise-kind {
    font-weight: 500;
}

.exercise-message {
    display: grid;
    place-items: center;
    padding: 1.25rem;
    font-size: 0.875rem;
    color: var(--muted-foreground);
    border: 1px dashed var(--border);
    border-radius: 0.875rem;
}

.exercise-choose {
    padding: 0.5rem 0.875rem;
    font-weight: 500;
    color: var(--foreground);
    border: 1px solid var(--border);
    border-radius: 0.5rem;
    background-color: var(--card);
}

.exercise-write {
    color: var(--foreground);
    text-decoration: underline;
    text-underline-offset: 2px;
}

.exercise-choose:hover {
    background-color: var(--muted);
}

.exercise-source {
    display: none;
}

.exercise-block-print {
    display: none;
}

@media print {
    .exercise-block > :not(.exercise-block-print) {
        display: none !important;
    }

    .exercise-block-print {
        display: block;
    }
}
</style>
