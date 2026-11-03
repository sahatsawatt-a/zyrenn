<script setup lang="ts">
import { useDebounceFn } from '@vueuse/core';
import { Check, ChevronDown, Lightbulb, RotateCcw, Send, X } from '@lucide/vue';
import { computed, reactive, ref, watch } from 'vue';
import { toast } from 'vue-sonner';
import { Button } from '@/components/ui/button';
import DocView from '@/features/chat/components/DocView.vue';
import { ExerciseError } from '../lib/exercises';
import type {
    Answer,
    Doc,
    Doer,
    Doing,
    Finished,
    Mark,
    ShownQuestion,
    Written,
} from '../lib/exercises';
import QuestionAnswer from './QuestionAnswer.vue';

// Doing an exercise, on its own page or in a note, as a note's quiz is done
// -- its questions numbered, marked right or wrong, a score with a meter --
// but checked on the server, which sends each right answer back only with
// its mark. With answers shown as each is answered, a question is checked
// and kept at once, and the try handed in once all are; otherwise answers
// are kept as they change and the try is handed in at the end. A written
// answer is checked whatever the exercise shows: its model answer comes
// back, the doer says whether they had it, and that stays said. A try is
// started by the first answer. Through a public link nothing is kept.
const props = withDefaults(
    defineProps<{
        doing: Doing;
        doer: Doer;
        // Its title in its head: not on its own page, which has it above
        titled?: boolean;
    }>(),
    { titled: true },
);

const emit = defineEmits<{
    // Handed in: the page may want to say so elsewhere (its tries)
    finished: [result: Finished];
    // The exercise as it is now, sent again for a new try
    reloaded: [doing: Doing];
}>();

const settings = computed(() => props.doing.settings);
const each = computed(() => settings.value.reveal === 'each');

const attemptId = ref<number | null>(props.doing.attempt?.id ?? null);
const answers = reactive<Record<string, Answer>>({
    ...props.doing.attempt?.answers,
});
const marks = reactive<Record<string, Mark>>({
    ...props.doing.attempt?.marks,
});
// Written questions' model answers, as the server sent them
const models = reactive<Record<string, Doc>>({
    ...props.doing.attempt?.models,
});
const result = ref<Finished | null>(null);
const busy = ref(false);
const hints = reactive<Record<string, boolean>>({});

// The page sent the exercise again (another try, or it was changed): start over from it
watch(
    () => props.doing,
    (doing) => {
        attemptId.value = doing.attempt?.id ?? null;
        replace(answers, doing.attempt?.answers ?? {});
        replace(marks, doing.attempt?.marks ?? {});
        replace(models, doing.attempt?.models ?? {});
        result.value = null;
    },
);

function replace<T>(target: Record<string, T>, from: Record<string, T>) {
    Object.keys(target).forEach((key) => delete target[key]);
    Object.assign(target, from);
}

const mine = ref(props.doing.mine);
watch(
    () => props.doing.mine,
    (now) => (mine.value = now),
);

const left = computed(() => mine.value?.left ?? null);
const finished = computed(() => result.value !== null);
// Used every try, and none going: it can only be looked at
const spent = computed(
    () => !finished.value && attemptId.value === null && left.value === 0,
);

const markOf = (question: ShownQuestion): Mark | undefined =>
    (result.value?.marks[question.id] as Mark | undefined) ??
    marks[question.id];

/** A written answer they have said they had, or not: said, whatever the exercise shows. */
const said = (question: ShownQuestion) =>
    question.kind === 'written' &&
    question.id in models &&
    typeof (answers[question.id] as Written | undefined)?.had === 'boolean';

/** A written question's model answer: sent once checked, or with its mark at the end. */
const modelOf = (question: ShownQuestion): Doc | undefined =>
    question.id in models
        ? models[question.id]
        : markOf(question)?.solution?.model;

const locked = (question: ShownQuestion) =>
    busy.value ||
    finished.value ||
    spent.value ||
    said(question) ||
    (each.value && marks[question.id] !== undefined);

// ---- the score ----

const total = computed(() => props.doing.total);
const answered = computed(
    () => props.doing.questions.filter((q) => markOf(q) !== undefined).length,
);
const scored = computed(() =>
    result.value
        ? result.value.attempt.score
        : props.doing.questions.reduce(
              (sum, q) => sum + (markOf(q)?.points ?? 0),
              0,
          ),
);
const percent = computed(() =>
    total.value ? Math.floor((scored.value * 100) / total.value) : 100,
);

// ---- answering ----

/** A try to keep answers in: the one going, or a new one. */
async function ensureAttempt(): Promise<number | null> {
    if (!props.doer.kept || attemptId.value !== null) {
        return attemptId.value;
    }

    const started = await props.doer.start();
    attemptId.value = started.attempt.id;
    mine.value = started.doing.mine;

    return attemptId.value;
}

/**
 * The question changed since this page was sent it: nothing was kept, so it is
 * loaded again and they answer what is there now.
 */
const loadAgain = async (thrown: ExerciseError) => {
    toast.info(thrown.message);

    try {
        emit('reloaded', await props.doer.load());
    } catch (again) {
        toast.error(
            again instanceof Error ? again.message : 'That didn’t go through.',
        );
    }
};

const fail = (thrown: unknown) => {
    if (
        thrown instanceof ExerciseError &&
        thrown.status === 409 &&
        (thrown.answer as { changed?: boolean } | null)?.changed
    ) {
        return loadAgain(thrown);
    }

    toast.error(
        thrown instanceof Error ? thrown.message : 'That didn’t go through.',
    );
};

/** Checked now: marked, with the right answer and why. */
async function check(question: ShownQuestion) {
    const answer = answers[question.id];

    if (answer === undefined || busy.value) return;

    busy.value = true;

    try {
        const attempt = await ensureAttempt();
        const mark = await props.doer.answer(
            attempt,
            question.id,
            answer,
            answers,
            question.asked,
        );

        if ('right' in mark) {
            marks[question.id] = mark;
        } else if ('asks' in mark) {
            models[question.id] = mark.model;
        }
    } catch (thrown) {
        // Not said after all: they may say again
        if (question.kind === 'written' && question.id in models) {
            answers[question.id] = {
                text: (answer as Written).text,
            };
        }

        fail(thrown);
    } finally {
        busy.value = false;
    }

    // All answered: handed in, so the score is kept
    if (
        each.value &&
        props.doing.questions.every((q) => marks[q.id] !== undefined)
    ) {
        await handIn();
    }
}

// Kept as they change, when nothing is said until the end
const keepLater = new Map<string, () => void>();
const keep = (question: ShownQuestion) => {
    if (!props.doer.kept) return;

    if (!keepLater.has(question.id)) {
        keepLater.set(
            question.id,
            useDebounceFn(async () => {
                try {
                    const attempt = await ensureAttempt();
                    await props.doer.answer(
                        attempt,
                        question.id,
                        answers[question.id],
                        answers,
                        question.asked,
                    );
                } catch (thrown) {
                    fail(thrown);
                }
            }, 500),
        );
    }

    keepLater.get(question.id)!();
};

const answer = (question: ShownQuestion, given: Answer) => {
    answers[question.id] = given;

    // A written answer goes only when checked: kept as it is typed, its
    // model answer would come back before they had written it
    if (!each.value && question.kind !== 'written') {
        keep(question);
    }
};

const unanswered = computed(
    () =>
        props.doing.questions.filter((q) => answers[q.id] === undefined).length,
);

async function handIn() {
    if (busy.value || finished.value) return;

    // An order left as it came is that order
    for (const question of props.doing.questions) {
        if (question.kind === 'order' && answers[question.id] === undefined) {
            answers[question.id] = (question.items ?? []).map((i) => i.id);
        }
    }

    busy.value = true;

    try {
        const attempt = await ensureAttempt();

        // What was waiting to be kept goes first
        if (props.doer.kept && !each.value) {
            await Promise.all(
                props.doing.questions
                    // Written ones went when checked
                    .filter(
                        (q) =>
                            answers[q.id] !== undefined && q.kind !== 'written',
                    )
                    .map((q) =>
                        props.doer.answer(
                            attempt,
                            q.id,
                            answers[q.id],
                            answers,
                            q.asked,
                        ),
                    ),
            );
        }

        const done = await props.doer.finish(
            attempt,
            answers,
            Object.fromEntries(
                props.doing.questions.flatMap((q) =>
                    q.asked ? [[q.id, q.asked]] : [],
                ),
            ),
        );
        result.value = done;

        if (done.mine) {
            mine.value = done.mine;
        }

        emit('finished', done);
    } catch (thrown) {
        fail(thrown);
    } finally {
        busy.value = false;
    }
}

/** Another try: the exercise sent again, in the order the new try shows it. */
async function again() {
    busy.value = true;

    try {
        emit('reloaded', await props.doer.load());
    } catch (thrown) {
        fail(thrown);
    } finally {
        busy.value = false;
    }
}

const triesOpen = ref(false);
const when = (iso: string | null) =>
    iso
        ? new Date(iso).toLocaleString(undefined, {
              dateStyle: 'medium',
              timeStyle: 'short',
          })
        : '';
</script>

<template>
    <div class="exercise" data-test="exercise-runner" aria-live="polite">
        <div class="exercise-head">
            <b v-if="titled" class="min-w-0 truncate">{{
                doing.title || 'Exercise'
            }}</b>
            <span class="exercise-score" data-test="exercise-score">
                <span class="exercise-meter" aria-hidden="true"
                    ><i
                        :style="{
                            width: `${total ? (scored / total) * 100 : 0}%`,
                        }"
                /></span>
                <span v-if="result || each"
                    >{{ scored }} of {{ total }}
                    {{ total === 1 ? 'point' : 'points' }}</span
                >
                <span v-else
                    >{{ doing.questions.length - unanswered }} of
                    {{ doing.questions.length }} answered</span
                >
                <template v-if="result">
                    <span
                        v-if="result.attempt.passed"
                        class="exercise-passed"
                        data-test="exercise-passed"
                        >Passed</span
                    >
                    <span v-else data-test="exercise-not-passed"
                        >{{ settings.pass }}% to pass</span
                    >
                </template>
                <span v-else-if="each && answered < doing.questions.length"
                    >· {{ doing.questions.length - answered }} to go</span
                >
            </span>
        </div>

        <div v-if="doing.intro" class="exercise-intro">
            <DocView :doc="doing.intro" full />
        </div>

        <p
            v-if="!doing.questions.length"
            class="text-muted-foreground px-4 py-6 text-center text-sm"
        >
            No questions yet.
        </p>

        <div
            v-for="(question, at) in doing.questions"
            :key="question.id"
            class="exercise-question"
            :data-question="at + 1"
            data-test="exercise-question"
        >
            <div class="exercise-asked">
                <span
                    class="exercise-number"
                    :class="{
                        'exercise-number-right':
                            markOf(question)?.right === true,
                        'exercise-number-wrong':
                            markOf(question)?.right === false,
                    }"
                >
                    <Check
                        v-if="markOf(question)?.right === true"
                        class="size-3.5"
                    />
                    <X
                        v-else-if="markOf(question)?.right === false"
                        class="size-3.5"
                    />
                    <template v-else>{{ at + 1 }}</template>
                </span>
                <div class="min-w-0">
                    <DocView
                        v-if="question.prompt"
                        :doc="question.prompt"
                        full
                    />
                    <span
                        v-if="question.points !== 1"
                        class="text-muted-foreground text-xs font-normal"
                        >{{ question.points }} points</span
                    >
                </div>
            </div>

            <div class="exercise-body">
                <QuestionAnswer
                    :question="question"
                    :answer="answers[question.id]"
                    :mark="markOf(question)"
                    :locked="locked(question)"
                    :checks="each"
                    :busy="busy"
                    :model="modelOf(question)"
                    @answer="answer(question, $event)"
                    @check="check(question)"
                />

                <template v-if="markOf(question)">
                    <div
                        v-if="markOf(question)!.solution?.why"
                        class="exercise-why"
                        data-test="exercise-why"
                    >
                        <DocView :doc="markOf(question)!.solution!.why!" full />
                    </div>
                </template>

                <div
                    v-else-if="question.hint && !finished"
                    class="flex flex-col items-start gap-1"
                >
                    <button
                        type="button"
                        class="text-muted-foreground hover:text-foreground inline-flex items-center gap-1 text-xs"
                        :aria-expanded="!!hints[question.id]"
                        data-test="exercise-hint"
                        @click="hints[question.id] = !hints[question.id]"
                    >
                        <Lightbulb class="size-3.5" /> Hint
                    </button>
                    <div v-if="hints[question.id]" class="exercise-why">
                        <DocView :doc="question.hint" full />
                    </div>
                </div>
            </div>
        </div>

        <div class="exercise-foot">
            <span class="exercise-hint" data-test="exercise-best">
                <template v-if="result">
                    {{ result.attempt.score }} of {{ result.attempt.total }} ·
                    {{ result.attempt.percent }}%<template
                        v-if="settings.reveal === 'never'"
                    >
                        · the answers aren’t shown</template
                    >
                </template>
                <template v-else-if="spent">
                    You have used every try ({{ settings.attempts }}).
                </template>
                <template v-else-if="mine?.best">
                    Your best: {{ mine.best.percent }}%{{
                        mine.best.passed ? ' · passed' : ''
                    }}
                </template>
                <template v-else-if="!doer.kept">
                    Checked as you go; nothing is kept.
                </template>
                <template v-else>
                    {{ settings.pass }}% to pass<template
                        v-if="settings.attempts"
                    >
                        · {{ settings.attempts }}
                        {{
                            settings.attempts === 1 ? 'try' : 'tries'
                        }}</template
                    >
                </template>
            </span>

            <Button
                v-if="!finished && !spent && (!each || answered > 0)"
                size="sm"
                :variant="each ? 'outline' : 'default'"
                :disabled="
                    busy || (!each && unanswered === doing.questions.length)
                "
                data-test="exercise-hand-in"
                @click="handIn"
            >
                <Send /> Hand in
            </Button>
            <Button
                v-if="finished && left !== 0"
                size="sm"
                variant="outline"
                :disabled="busy"
                data-test="exercise-again"
                @click="again"
            >
                <RotateCcw /> Try again
            </Button>
        </div>

        <!-- Their own tries, behind a click -->
        <div v-if="mine && mine.attempts.length" class="exercise-tries">
            <button
                type="button"
                class="text-muted-foreground hover:text-foreground flex items-center gap-1 text-xs"
                :aria-expanded="triesOpen"
                data-test="exercise-tries"
                @click="triesOpen = !triesOpen"
            >
                <ChevronDown
                    class="size-3.5 transition-transform"
                    :class="{ '-rotate-90': !triesOpen }"
                />
                Your tries ({{ mine.attempts.length }})
            </button>
            <ul v-if="triesOpen" class="mt-1 grid gap-0.5 text-xs">
                <li
                    v-for="one in mine.attempts"
                    :key="one.id ?? 0"
                    class="flex gap-2"
                >
                    <span class="tabular-nums">{{ one.percent }}%</span>
                    <span v-if="one.passed" class="text-success">passed</span>
                    <span class="text-muted-foreground ml-auto">{{
                        when(one.finished_at)
                    }}</span>
                </li>
            </ul>
        </div>
    </div>
</template>

<style scoped>
.exercise {
    overflow: hidden;
    border: 1px solid var(--border);
    border-radius: 0.875rem;
    background-color: var(--card);
}

.exercise-head {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.75rem;
    padding: 0.75rem 1rem;
    border-bottom: 1px solid var(--border);
    font-size: 0.875rem;
}

.exercise-score {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.625rem;
    margin-left: auto;
    font-size: 0.8125rem;
    color: var(--muted-foreground);
    font-variant-numeric: tabular-nums;
}

.exercise-meter {
    width: 5.5rem;
    height: 0.375rem;
    overflow: hidden;
    border-radius: 0.375rem;
    background-color: var(--muted);
}

.exercise-meter i {
    display: block;
    height: 100%;
    border-radius: 0.375rem;
    background-color: var(--success);
    transition: width 0.25s;
}

.exercise-passed {
    font-weight: 600;
    color: var(--success);
}

.exercise-intro {
    padding: 0.75rem 1rem;
    font-size: 0.875rem;
    border-bottom: 1px solid var(--border);
}

.exercise-question {
    display: grid;
    gap: 0.625rem;
    padding: 1rem;
    border-bottom: 1px solid var(--border);
}

.exercise-asked {
    display: grid;
    grid-template-columns: 1.625rem minmax(0, 1fr);
    gap: 0.625rem;
    align-items: baseline;
    font-weight: 500;
}

.exercise-number {
    display: grid;
    place-items: center;
    width: 1.5rem;
    height: 1.5rem;
    font-size: 0.75rem;
    color: var(--muted-foreground);
    border-radius: 0.375rem;
    background-color: var(--muted);
}

.exercise-number-right {
    color: var(--success);
    background-color: color-mix(in oklch, var(--success) 14%, transparent);
}

.exercise-number-wrong {
    color: var(--destructive-on-surface);
    background-color: color-mix(in oklch, var(--destructive) 14%, transparent);
}

.exercise-body {
    display: grid;
    gap: 0.5rem;
    margin-left: 2.25rem;
}

/* A phone has no room to spare beside the number */
@media (max-width: 480px) {
    .exercise-body {
        margin-left: 0;
    }
}

.exercise-why {
    padding: 0.5625rem 0.75rem;
    font-size: 0.875rem;
    border-radius: 0.625rem;
    background-color: var(--muted);
}

.exercise-foot {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.625rem;
    padding: 0.75rem 1rem;
    background-color: var(--muted);
}

.exercise-hint {
    flex: 1;
    min-width: 0;
    font-size: 0.78125rem;
    color: var(--muted-foreground);
}

.exercise-tries {
    padding: 0.5rem 1rem 0.75rem;
    background-color: var(--muted);
}
</style>
