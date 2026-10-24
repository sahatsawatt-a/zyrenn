<script setup lang="ts">
import { NodeViewContent, NodeViewWrapper, nodeViewProps } from '@tiptap/vue-3';
import { Check, ListChecks, RotateCcw, X } from '@lucide/vue';
import { computed, ref, watch } from 'vue';
import { useSourceEditing } from '@/features/notes/lib/useSourceEditing';
import { parseQuiz, scoreOf } from '@/features/notes/quiz/quiz';
import type { Mark } from '@/features/notes/quiz/quiz';
import { bestOf, keepScore } from '@/features/notes/quiz/scores';

// A quiz in a note, from its own text (features/notes/quiz): a choice is
// marked as it is chosen, right or not, and says why; a written answer is
// compared with the one given, and the reader says whether they had it.
// When the last is answered, their score goes to the server, which keeps
// their best. Printed, it is the questions, then their answers after them.
const props = defineProps(nodeViewProps);

const {
    editing,
    start: startEditing,
    finish: finishEditing,
} = useSourceEditing(props);

const source = computed(() => props.node.textContent);
const read = computed(() => parseQuiz(source.value));
const quiz = computed(() => (read.value.ok ? read.value.quiz : null));

type Answer = {
    // A choice: the option chosen
    chosen: number | null;
    // A written question: what was written, whether the answer is shown, and
    // whether they say they had it
    typed: string;
    shown: boolean;
    had: boolean | null;
};

const fresh = (): Answer[] =>
    (quiz.value?.questions ?? []).map(() => ({
        chosen: null,
        typed: '',
        shown: false,
        had: null,
    }));

const answers = ref<Answer[]>(fresh());

// Another quiz written in its place starts again
watch(
    () => JSON.stringify(quiz.value),
    () => (answers.value = fresh()),
);

const marks = computed<Mark[]>(() =>
    (quiz.value?.questions ?? []).map((question, at) => {
        const answer = answers.value[at];

        if (!answer) {
            return null;
        }

        return question.options.length
            ? answer.chosen === null
                ? null
                : question.options[answer.chosen].right
            : answer.had;
    }),
);

const score = computed(() =>
    quiz.value ? scoreOf(quiz.value, marks.value) : null,
);
const best = computed(() =>
    quiz.value ? bestOf(quiz.value.title) : undefined,
);

// Each try that is finished is kept; the server keeps the best of them
watch(
    () => score.value && score.value.answered === score.value.total,
    (finished) => {
        if (finished && quiz.value && score.value) {
            void keepScore(quiz.value.title, {
                right: score.value.right,
                total: score.value.total,
                passed: score.value.passed,
            });
        }
    },
);

const choose = (at: number, option: number) => {
    if (answers.value[at].chosen === null) {
        answers.value[at].chosen = option;
    }
};

const optionClass = (at: number, option: number) => {
    const answer = answers.value[at];
    const right = quiz.value?.questions[at].options[option].right;

    return answer.chosen === null
        ? ''
        : right
          ? 'quiz-right'
          : answer.chosen === option
            ? 'quiz-wrong'
            : '';
};

const restart = () => (answers.value = fresh());
</script>

<template>
    <node-view-wrapper class="quiz-block" data-test="quiz">
        <div class="quiz-toolbar" contenteditable="false">
            <span class="quiz-kind"><ListChecks class="size-3.5" /> Quiz</span>
            <button
                v-if="editor.isEditable"
                type="button"
                class="quiz-edit"
                data-test="quiz-edit"
                @click="editing ? finishEditing() : startEditing()"
            >
                {{ editing ? 'Done' : 'Edit' }}
            </button>
        </div>

        <!-- Its text: shown while the cursor is inside it -->
        <pre
            v-show="editing"
            class="quiz-source"
            spellcheck="false"
        ><node-view-content as="code" /></pre>

        <pre
            v-if="!read.ok"
            class="quiz-error"
            contenteditable="false"
            data-test="quiz-error"
            >{{ read.error }}</pre>

        <div
            v-if="quiz && score"
            class="quiz"
            contenteditable="false"
            aria-live="polite"
            @mousedown.stop
        >
            <div class="quiz-head">
                <b>{{ quiz.title }}</b>
                <span class="quiz-score" data-test="quiz-score">
                    <span class="quiz-meter" aria-hidden="true"
                        ><i
                            :style="{
                                width: `${(score.right / score.total) * 100}%`,
                            }"
                    /></span>
                    <span
                        >{{ score.right }} of {{ score.total }} right<template
                            v-if="score.answered < score.total"
                        >
                            · {{ score.total - score.answered }} to go</template
                        ></span
                    >
                    <template v-if="score.answered === score.total">
                        <span
                            v-if="score.passed"
                            class="quiz-passed"
                            data-test="quiz-passed"
                            >Passed</span
                        >
                        <span v-else
                            >{{ quiz.pass - score.right }} more to pass</span
                        >
                    </template>
                </span>
            </div>

            <div
                v-for="(question, at) in quiz.questions"
                :key="at"
                class="quiz-question"
                :data-question="at + 1"
            >
                <div class="quiz-asked">
                    <span
                        class="quiz-number"
                        :class="{
                            'quiz-number-right': marks[at] === true,
                            'quiz-number-wrong': marks[at] === false,
                        }"
                    >
                        <Check v-if="marks[at] === true" class="size-3.5" />
                        <X v-else-if="marks[at] === false" class="size-3.5" />
                        <template v-else>{{ at + 1 }}</template>
                    </span>
                    <span>{{ question.text }}</span>
                </div>

                <div class="quiz-body">
                    <!-- A choice: marked as soon as one is chosen -->
                    <template v-if="question.options.length">
                        <div
                            class="quiz-options"
                            role="radiogroup"
                            :aria-label="`Question ${at + 1}`"
                        >
                            <button
                                v-for="(option, index) in question.options"
                                :key="index"
                                type="button"
                                role="radio"
                                class="quiz-option"
                                :class="optionClass(at, index)"
                                :aria-checked="answers[at].chosen === index"
                                :disabled="answers[at].chosen !== null"
                                @click="choose(at, index)"
                            >
                                <span class="quiz-mark">
                                    <Check
                                        v-if="
                                            optionClass(at, index) ===
                                            'quiz-right'
                                        "
                                        class="size-3"
                                    />
                                    <X
                                        v-else-if="
                                            optionClass(at, index) ===
                                            'quiz-wrong'
                                        "
                                        class="size-3"
                                    />
                                </span>
                                {{ option.text }}
                            </button>
                        </div>
                        <template v-if="answers[at].chosen !== null">
                            <p
                                class="quiz-verdict"
                                :class="marks[at] ? 'quiz-ok' : 'quiz-no'"
                            >
                                {{ marks[at] ? 'Right.' : 'Not quite.' }}
                            </p>
                            <div v-if="question.why" class="quiz-why">
                                <p
                                    v-for="(part, n) in question.why.split(
                                        '\n',
                                    )"
                                    :key="n"
                                >
                                    {{ part }}
                                </p>
                            </div>
                        </template>
                    </template>

                    <!-- Written: shown, then marked by the reader -->
                    <template v-else>
                        <textarea
                            v-model="answers[at].typed"
                            class="quiz-typed"
                            placeholder="Your answer…"
                            :aria-label="`Your answer to question ${at + 1}`"
                            :readonly="answers[at].shown"
                        />
                        <template v-if="answers[at].shown">
                            <p class="quiz-why">
                                <b>Answer:</b> {{ question.answer }}
                            </p>
                            <div v-if="question.why" class="quiz-why">
                                <p
                                    v-for="(part, n) in question.why.split(
                                        '\n',
                                    )"
                                    :key="n"
                                >
                                    {{ part }}
                                </p>
                            </div>
                            <div class="quiz-row">
                                <span class="quiz-hint">Did you have it?</span>
                                <button
                                    type="button"
                                    class="quiz-button quiz-had"
                                    :aria-pressed="answers[at].had === true"
                                    @click="answers[at].had = true"
                                >
                                    I got it
                                </button>
                                <button
                                    type="button"
                                    class="quiz-button quiz-had-not"
                                    :aria-pressed="answers[at].had === false"
                                    @click="answers[at].had = false"
                                >
                                    Not yet
                                </button>
                            </div>
                        </template>
                        <div v-else class="quiz-row">
                            <button
                                type="button"
                                class="quiz-button quiz-show"
                                @click="answers[at].shown = true"
                            >
                                Show answer
                            </button>
                            <span class="quiz-hint"
                                >Write it first; you mark yourself.</span
                            >
                        </div>
                    </template>
                </div>
            </div>

            <div class="quiz-foot">
                <span class="quiz-hint" data-test="quiz-best">
                    <template v-if="best && best.total === score.total"
                        >Your best: {{ best.best }} of {{ best.total
                        }}{{ best.passed ? ' · passed' : '' }}</template
                    >
                    <template v-else
                        >Your best score is kept with the note, for you
                        alone.</template
                    >
                </span>
                <button
                    type="button"
                    class="quiz-button"
                    data-test="quiz-again"
                    @click="restart"
                >
                    <RotateCcw class="size-3.5" /> Try again
                </button>
            </div>
        </div>

        <!-- Printed, or in a PDF: the questions, then their answers -->
        <div v-if="quiz" class="quiz-print" contenteditable="false">
            <p>
                <b>{{ quiz.title }}</b> -- {{ quiz.pass }} of
                {{ quiz.questions.length }} right to pass
            </p>
            <ol>
                <li v-for="(question, at) in quiz.questions" :key="at">
                    {{ question.text }}
                    <ul v-if="question.options.length">
                        <li
                            v-for="(option, index) in question.options"
                            :key="index"
                        >
                            {{ option.text }}
                        </li>
                    </ul>
                </li>
            </ol>
            <p><b>Answers</b></p>
            <ol>
                <li v-for="(question, at) in quiz.questions" :key="at">
                    <b>{{
                        question.options.length
                            ? question.options
                                  .filter((option) => option.right)
                                  .map((option) => option.text)
                                  .join('; ')
                            : question.answer
                    }}</b
                    ><template v-if="question.why">
                        -- {{ question.why }}</template
                    >
                </li>
            </ol>
        </div>
    </node-view-wrapper>
</template>

<style scoped>
.quiz-block {
    margin: 1rem 0;
}

.quiz-toolbar {
    display: flex;
    align-items: center;
    justify-content: space-between;
    margin-bottom: 0.25rem;
    font-size: 0.75rem;
    color: var(--muted-foreground);
}

.quiz-kind {
    display: inline-flex;
    align-items: center;
    gap: 0.25rem;
    font-weight: 500;
}

.quiz-edit {
    padding: 0.125rem 0.5rem;
    border-radius: var(--radius-sm);
}

.quiz-edit:hover {
    color: var(--foreground);
    background-color: var(--muted);
}

.quiz-source,
.quiz-error {
    margin: 0 0 0.5rem;
    padding: 0.75rem;
    font-size: 0.8125rem;
    white-space: pre-wrap;
    border: 1px solid var(--border);
    border-radius: var(--radius-lg);
    background-color: var(--muted);
}

.quiz-error {
    color: var(--destructive-on-surface);
}

.quiz {
    overflow: hidden;
    border: 1px solid var(--border);
    border-radius: 0.875rem;
    background-color: var(--card);
}

.quiz-head {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.75rem;
    padding: 0.75rem 1rem;
    border-bottom: 1px solid var(--border);
    font-size: 0.875rem;
}

.quiz-score {
    display: flex;
    align-items: center;
    gap: 0.625rem;
    margin-left: auto;
    font-size: 0.8125rem;
    color: var(--muted-foreground);
    font-variant-numeric: tabular-nums;
}

.quiz-meter {
    width: 5.5rem;
    height: 0.375rem;
    overflow: hidden;
    border-radius: 0.375rem;
    background-color: var(--muted);
}

.quiz-meter i {
    display: block;
    height: 100%;
    border-radius: 0.375rem;
    background-color: var(--success);
    transition: width 0.25s;
}

.quiz-passed,
.quiz-ok {
    font-weight: 600;
    color: var(--success);
}

.quiz-no {
    font-weight: 600;
    color: var(--destructive-on-surface);
}

.quiz-question {
    display: grid;
    gap: 0.625rem;
    padding: 1rem;
    border-bottom: 1px solid var(--border);
}

.quiz-asked {
    display: grid;
    grid-template-columns: 1.625rem minmax(0, 1fr);
    gap: 0.625rem;
    align-items: baseline;
    font-weight: 500;
}

.quiz-number {
    display: grid;
    place-items: center;
    width: 1.5rem;
    height: 1.5rem;
    font-size: 0.75rem;
    color: var(--muted-foreground);
    border-radius: 0.375rem;
    background-color: var(--muted);
}

.quiz-number-right {
    color: var(--success);
    background-color: color-mix(in oklch, var(--success) 14%, transparent);
}

.quiz-number-wrong {
    color: var(--destructive-on-surface);
    background-color: color-mix(in oklch, var(--destructive) 14%, transparent);
}

.quiz-body {
    display: grid;
    gap: 0.5rem;
    margin-left: 2.25rem;
}

/* A phone has no room to spare beside the number */
@media (max-width: 480px) {
    .quiz-body {
        margin-left: 0;
    }
}

.quiz-options {
    display: grid;
    gap: 0.375rem;
}

.quiz-option {
    display: flex;
    align-items: center;
    gap: 0.625rem;
    padding: 0.5625rem 0.75rem;
    font-size: 0.875rem;
    text-align: left;
    border: 1px solid var(--border);
    border-radius: 0.625rem;
    background-color: var(--card);
    transition:
        background-color 0.15s,
        border-color 0.15s;
}

.quiz-option:hover:not(:disabled) {
    background-color: var(--muted);
}

.quiz-option:disabled {
    cursor: default;
}

.quiz-mark {
    display: grid;
    place-items: center;
    flex: none;
    width: 1.125rem;
    height: 1.125rem;
    border: 1.5px solid var(--muted-foreground);
    border-radius: 50%;
}

.quiz-option.quiz-right {
    border-color: var(--success);
    background-color: color-mix(in oklch, var(--success) 12%, transparent);
}

.quiz-option.quiz-right .quiz-mark {
    color: var(--card);
    border-color: var(--success);
    background-color: var(--success);
}

.quiz-option.quiz-wrong {
    border-color: var(--destructive);
    background-color: color-mix(in oklch, var(--destructive) 12%, transparent);
}

.quiz-option.quiz-wrong .quiz-mark {
    color: var(--card);
    border-color: var(--destructive);
    background-color: var(--destructive);
}

.quiz-verdict {
    font-size: 0.84375rem;
}

.quiz-why {
    padding: 0.5625rem 0.75rem;
    font-size: 0.875rem;
    border-radius: 0.625rem;
    background-color: var(--muted);
}

/* Each "> " line of it a paragraph, a little apart -- in the quiz's own
   size, not a note's paragraph's */
.quiz-why p {
    margin: 0 !important;
    font-size: inherit;
    line-height: 1.55;
}

.quiz-why p + p {
    margin-top: 0.5rem !important;
}

.quiz-typed {
    width: 100%;
    min-height: 4rem;
    padding: 0.5625rem 0.75rem;
    font-size: 0.875rem;
    resize: vertical;
    border: 1px solid var(--border);
    border-radius: 0.625rem;
    background-color: var(--card);
}

.quiz-row {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.5rem;
}

.quiz-button {
    display: inline-flex;
    align-items: center;
    gap: 0.375rem;
    height: 2rem;
    padding: 0 0.75rem;
    font-size: 0.8125rem;
    font-weight: 500;
    border: 1px solid var(--border);
    border-radius: 0.5rem;
    background-color: var(--card);
}

.quiz-button:hover {
    background-color: var(--muted);
}

.quiz-show {
    color: var(--primary-foreground);
    border-color: var(--primary);
    background-color: var(--primary);
}

.quiz-show:hover {
    background-color: color-mix(in oklch, var(--primary) 88%, black);
}

.quiz-had {
    color: var(--success);
    border-color: var(--success);
}

.quiz-had[aria-pressed='true'] {
    color: var(--card);
    background-color: var(--success);
}

.quiz-had-not {
    color: var(--destructive-on-surface);
    border-color: var(--destructive);
}

.quiz-had-not[aria-pressed='true'] {
    color: var(--card);
    background-color: var(--destructive);
}

.quiz-hint {
    font-size: 0.78125rem;
    color: var(--muted-foreground);
}

.quiz-foot {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.625rem;
    padding: 0.75rem 1rem;
    background-color: var(--muted);
}

.quiz-foot .quiz-hint {
    flex: 1;
    min-width: 0;
}

.quiz-print {
    display: none;
}

@media print {
    .quiz,
    .quiz-toolbar,
    .quiz-source {
        display: none !important;
    }

    .quiz-print {
        display: block;
    }

    .quiz-print ol {
        padding-left: 1.5rem;
        list-style: decimal;
    }

    .quiz-print ul {
        padding-left: 1.25rem;
        list-style: disc;
    }
}
</style>
