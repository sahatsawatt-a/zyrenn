<script setup lang="ts">
import { useDebounceFn, useIntervalFn } from '@vueuse/core';
import {
    Check,
    ChevronDown,
    Lightbulb,
    RotateCcw,
    Send,
    Target,
    Timer,
    X,
} from '@lucide/vue';
import { computed, defineAsyncComponent, reactive, ref, watch } from 'vue';
import { toast } from 'vue-sonner';
import { Button } from '@/components/ui/button';
import {
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
    SelectValue,
} from '@/components/ui/select';
import DocView from '@/features/chat/components/DocView.vue';
import { ExerciseError } from '../lib/exercises';
import { points } from '../lib/partialMarks';
import type {
    RevealChoice,
    Answer,
    Doc,
    Doer,
    Doing,
    Finished,
    Mark,
    RobotTry,
    ShownQuestion,
    Written,
} from '../lib/exercises';
import BlanksSentence from './BlanksSentence.vue';
import QuestionAnswer from './QuestionAnswer.vue';

// A robot challenge's question, its physics loaded only when there is one
const RobotAnswer = defineAsyncComponent(() => import('./RobotAnswer.vue'));

// Doing an exercise, on its own page or in a note, as a note's quiz is done
// -- its questions numbered, marked right or wrong, a score with a meter --
// but checked on the server, which sends each right answer back only with
// its mark. With answers shown as each is answered, a question is checked
// and kept at once, and the try handed in once all are; otherwise answers
// are kept as they change and the try is handed in at the end. A written
// answer is checked whatever the exercise shows: its model answer comes
// back, the doer says whether they had it, and that stays said. A try is
// started by the first answer, or when timed, by pressing Start: only then
// do the questions come and the clock run, the server's clock, so reloading
// gains nothing. Through a public link nothing is kept.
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
// When answers show: as the try going was started with; before one, as
// they pick where the exercise lets them, else as it says
const chosen = ref<RevealChoice>(
    props.doing.settings.reveal === 'end' ? 'end' : 'each',
);
const tryReveal = ref(props.doing.attempt?.reveal ?? null);
const each = computed(
    () =>
        (tryReveal.value ??
            (settings.value.choose ? chosen.value : settings.value.reveal)) ===
        'each',
);
watch(chosen, (now) => props.doer.choose?.(now), { immediate: true });
const pick = (value: unknown) => {
    if (value === 'each' || value === 'end') {
        chosen.value = value;
    }
};
const ChoiceWords: Record<RevealChoice, string> = {
    each: 'After each question',
    end: 'At the end',
};
const timing = computed(() => props.doing.window);
// Closed, with no try going: it can only be looked at
const closed = computed(
    () => timing.value?.state === 'after' && attemptId.value === null,
);
// Waiting on Start, or on the day it opens: the questions haven't come
const notYet = computed(
    () =>
        (timing.value?.state === 'before' || timing.value?.must_start) &&
        attemptId.value === null &&
        !finished.value,
);

// ---- the clock, counted from what the server says is left ----
const secondsLeft = ref<number | null>(null);
let endsAt = 0;

const setClock = (seconds: number | null | undefined) => {
    secondsLeft.value = seconds ?? null;
    endsAt =
        seconds === null || seconds === undefined
            ? 0
            : performance.now() + seconds * 1000;
};

setClock(props.doing.window?.seconds_left);

useIntervalFn(() => {
    if (secondsLeft.value === null || finished.value) {
        return;
    }

    secondsLeft.value = Math.max(
        0,
        Math.ceil((endsAt - performance.now()) / 1000),
    );

    if (secondsLeft.value === 0 && attemptId.value !== null && !busy.value) {
        toast.info('Time is up, so it’s handed in.');
        void handIn();
    }
}, 500);

const clock = computed(() => {
    const seconds = secondsLeft.value ?? 0;
    const hours = Math.floor(seconds / 3600);
    const minutes = Math.floor((seconds % 3600) / 60);
    const tens = (value: number) => String(value).padStart(2, '0');

    return hours
        ? `${hours}:${tens(minutes)}:${tens(seconds % 60)}`
        : `${minutes}:${tens(seconds % 60)}`;
});

async function startTimed() {
    busy.value = true;

    try {
        const started = await props.doer.start(startsWith());

        attemptId.value = started.attempt.id;
        tryReveal.value = started.attempt.reveal ?? null;
        emit('reloaded', started.doing);
    } catch (thrown) {
        fail(thrown);
    } finally {
        busy.value = false;
    }
}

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
// Robot challenges' programs handed in, as the server has judged them
const robotTries = reactive<Record<string, RobotTry[]>>(
    triesOf(props.doing.attempt?.answers),
);
const result = ref<Finished | null>(null);
const busy = ref(false);
const hints = reactive<Record<string, boolean>>({});

// The page sent the exercise again (another try, or it was changed): start over from it
watch(
    () => props.doing,
    (doing) => {
        attemptId.value = doing.attempt?.id ?? null;
        tryReveal.value = doing.attempt?.reveal ?? null;
        replace(answers, doing.attempt?.answers ?? {});
        replace(marks, doing.attempt?.marks ?? {});
        replace(models, doing.attempt?.models ?? {});
        replace(robotTries, triesOf(doing.attempt?.answers));
        result.value = null;
        setClock(doing.window?.seconds_left);
    },
);

/** The programs kept with a try's answers, by question. */
function triesOf(given: Record<string, Answer> | undefined) {
    return Object.fromEntries(
        Object.entries(given ?? {}).flatMap(([id, answer]) =>
            answer && typeof answer === 'object' && 'tries' in answer
                ? [[id, answer.tries]]
                : [],
        ),
    ) as Record<string, RobotTry[]>;
}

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
    closed.value ||
    said(question) ||
    (each.value && marks[question.id] !== undefined);

// ---- the score ----

const total = computed(() => props.doing.total);
/** A robot challenge with a program judged: answered, its mark coming when handed in. */
const judged = (question: ShownQuestion) =>
    question.kind === 'robot' &&
    (robotTries[question.id] ?? []).some(
        (each) => !each.checking && each.outcome && !each.outcome.failed,
    );
const answered = computed(
    () =>
        props.doing.questions.filter(
            (q) => markOf(q) !== undefined || judged(q),
        ).length,
);
// Part of a point added in hundredths, as the server adds it: 2.01, not 2.0100000000000002
const scored = computed(() =>
    result.value
        ? result.value.attempt.score
        : props.doing.questions.reduce(
              (sum, q) => sum + Math.round((markOf(q)?.points ?? 0) * 100),
              0,
          ) / 100,
);

/** Not wholly right, but given part of its points. */
const partly = (question: ShownQuestion) => {
    const mark = markOf(question);

    return !!mark && !mark.right && mark.points > 0;
};
// Handed in: how each topic went, weakest first -- when its questions say
// what they are about, and are about more than one thing
const byTopic = computed(() => {
    if (!result.value) return [];

    const topics = new Map<
        string,
        { topic: string; hundredths: number; total: number }
    >();

    for (const question of props.doing.questions) {
        if (!question.topic) continue;

        const one = topics.get(question.topic) ?? {
            topic: question.topic,
            hundredths: 0,
            total: 0,
        };
        one.hundredths += Math.round((markOf(question)?.points ?? 0) * 100);
        one.total += question.points;
        topics.set(question.topic, one);
    }

    if (topics.size < 2) return [];

    return [...topics.values()]
        .map((one) => ({
            topic: one.topic,
            scored: one.hundredths / 100,
            total: one.total,
            percent: one.total ? Math.floor(one.hundredths / one.total) : 100,
        }))
        .sort((a, b) => a.percent - b.percent);
});

const percent = computed(() =>
    total.value ? Math.floor((scored.value * 100) / total.value) : 100,
);

// ---- answering ----

/** What a new try is started with: when its answers show, where it is theirs to say. */
const startsWith = () => (settings.value.choose ? chosen.value : undefined);

// Before a try has begun, they may say when its answers show
const choosing = computed(
    () =>
        !!settings.value.choose &&
        attemptId.value === null &&
        !finished.value &&
        !closed.value &&
        !spent.value &&
        timing.value?.state !== 'before' &&
        !Object.keys(answers).length,
);

/** A try to keep answers in: the one going, or a new one. */
async function ensureAttempt(): Promise<number | null> {
    if (!props.doer.kept || attemptId.value !== null) {
        return attemptId.value;
    }

    const started = await props.doer.start(startsWith());
    attemptId.value = started.attempt.id;
    tryReveal.value = started.attempt.reveal ?? null;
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

// Kept as they change, when nothing is said until the end -- but not once
// it is being handed in, which sends every answer itself
const keepLater = new Map<string, () => void>();
let handingIn = false;
const keep = (question: ShownQuestion) => {
    if (!props.doer.kept) return;

    if (!keepLater.has(question.id)) {
        keepLater.set(
            question.id,
            useDebounceFn(async () => {
                if (handingIn || finished.value) return;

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

// ---- robot challenges: a program handed in, run on the server ----

/** The last program handed in for a question, to go on from. */
const lastBlocks = (question: ShownQuestion) =>
    (robotTries[question.id]?.findLast((each) => each.blocks)?.blocks ??
        null) as Record<string, never> | null;

async function handInProgram(
    question: ShownQuestion,
    blocks: Record<string, unknown>,
) {
    if (busy.value) return;

    busy.value = true;

    try {
        const attempt = await ensureAttempt();
        const kept = (await props.doer.answer(
            attempt,
            question.id,
            { blocks } as unknown as Answer,
            answers,
            question.asked,
        )) as unknown as { tries: RobotTry[] };
        // Kept with the blocks handed in, to go on from
        const tries = kept.tries.map((each, at) =>
            at === kept.tries.length - 1 ? { ...each, blocks } : each,
        );

        robotTries[question.id] = tries;
        answers[question.id] = { tries };
    } catch (thrown) {
        fail(thrown);
    } finally {
        busy.value = false;
    }
}

// While a program is being run, asked again every two seconds what came of it
const beingRun = computed(() =>
    Object.keys(robotTries).filter((id) =>
        robotTries[id].some((each) => each.checking),
    ),
);

useIntervalFn(async () => {
    if (!beingRun.value.length || !props.doer.tries) return;

    for (const id of beingRun.value) {
        try {
            const now = await props.doer.tries(attemptId.value, id);
            const had = robotTries[id] ?? [];

            robotTries[id] = now.tries.map((each, at) => ({
                ...each,
                blocks: had[at]?.blocks,
            }));
            answers[id] = { tries: robotTries[id] };
        } catch {
            // Asked again in a moment
        }
    }
}, 2000);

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
    handingIn = true;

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
        // Handed in, it is finished; not, they may go on
        handingIn = false;
    }
}

// Handed in: the ones not wholly right, to practise again on their own --
// where tries and time aren't limited, as practice isn't a try at it
const missed = computed(() =>
    result.value &&
    props.doer.kept &&
    settings.value.attempts === null &&
    !settings.value.minutes
        ? props.doing.questions
              .filter(
                  (q) =>
                      (result.value!.marks[q.id] as Mark | undefined)?.right ===
                      false,
              )
              .map((q) => q.id)
        : [],
);

/** The ones missed, as a short try of their own. */
async function practiseMissed() {
    busy.value = true;

    try {
        const started = await props.doer.start(startsWith(), missed.value);
        emit('reloaded', started.doing);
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
// Tries at it, practice left out: an average of one is only the best again
const tried = computed(
    () => mine.value?.attempts.filter((one) => !one.practice).length ?? 0,
);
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
            <span
                v-if="!notYet"
                class="exercise-score"
                data-test="exercise-score"
            >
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

        <!-- When answers show, picked before the first answer -->
        <div
            v-if="choosing"
            class="text-muted-foreground flex flex-wrap items-center gap-2 border-b px-4 py-2 text-xs"
        >
            Answers
            <Select :model-value="chosen" @update:model-value="pick">
                <SelectTrigger
                    class="h-7 w-auto text-xs"
                    aria-label="When answers show"
                    data-test="exercise-choose"
                >
                    <SelectValue />
                </SelectTrigger>
                <SelectContent>
                    <SelectItem
                        v-for="(words, value) in ChoiceWords"
                        :key="value"
                        :value="value"
                        >{{ words }}</SelectItem
                    >
                </SelectContent>
            </Select>
        </div>

        <!-- The time left, kept in sight as they scroll -->
        <p
            v-if="secondsLeft !== null && attemptId !== null && !finished"
            class="bg-background sticky top-0 z-10 flex items-center gap-2 border-b px-4 py-2 text-sm font-medium tabular-nums"
            :class="{ 'text-destructive': secondsLeft <= 60 }"
            role="timer"
            data-test="exercise-clock"
        >
            <Timer class="size-4 shrink-0" /> {{ clock }} left
        </p>

        <div
            v-if="notYet || closed"
            class="grid justify-items-center gap-3 px-4 py-6 text-center text-sm"
            data-test="exercise-waiting"
        >
            <p v-if="timing?.state === 'before'">
                Opens {{ when(timing.opens_at) }}.
            </p>
            <p v-else-if="closed">
                Closed {{ when(timing?.closes_at ?? null) }}.
            </p>
            <p v-else-if="!doer.kept">
                This one is timed, so it can’t be done from this link.
            </p>
            <template v-else>
                <p>
                    You’ll have {{ timing?.minutes }}
                    {{ timing?.minutes === 1 ? 'minute' : 'minutes' }} from when
                    you start. The questions show then.
                    <template v-if="timing?.closes_at">
                        It closes {{ when(timing.closes_at) }}.
                    </template>
                </p>
                <Button
                    size="sm"
                    :disabled="busy || left === 0"
                    data-test="exercise-start"
                    @click="startTimed"
                >
                    <Timer /> Start
                </Button>
                <p v-if="left === 0" class="text-muted-foreground text-xs">
                    You have used every try this exercise allows.
                </p>
            </template>
            <p
                v-if="timing?.state === 'before' && timing.closes_at"
                class="text-muted-foreground text-xs"
            >
                It closes {{ when(timing.closes_at) }}.
            </p>
        </div>

        <p
            v-else-if="!doing.questions.length"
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
                            markOf(question)?.right === false &&
                            !partly(question),
                        'exercise-number-part': partly(question),
                    }"
                >
                    <Check
                        v-if="markOf(question)?.right === true"
                        class="size-3.5"
                    />
                    <X
                        v-else-if="
                            markOf(question)?.right === false &&
                            !partly(question)
                        "
                        class="size-3.5"
                    />
                    <template v-else>{{ at + 1 }}</template>
                </span>
                <div class="min-w-0">
                    <!-- Fill in the blanks: answered in the words themselves -->
                    <BlanksSentence
                        v-if="question.kind === 'blanks'"
                        :question="question"
                        :answer="answers[question.id]"
                        :mark="markOf(question)"
                        :locked="locked(question)"
                        :checks="each"
                        @answer="answer(question, $event)"
                        @check="check(question)"
                    />
                    <DocView
                        v-else-if="question.prompt"
                        :doc="question.prompt"
                        full
                    />
                    <span
                        v-if="partly(question)"
                        class="text-muted-foreground text-xs font-normal"
                        data-test="exercise-part-points"
                        >{{ points(markOf(question)!.points) }} of
                        {{ question.points }}
                        {{ question.points === 1 ? 'point' : 'points' }}</span
                    >
                    <span
                        v-else-if="question.points !== 1"
                        class="text-muted-foreground text-xs font-normal"
                        >{{ question.points }} points</span
                    >
                    <span
                        v-if="question.penalty && !markOf(question)"
                        class="text-muted-foreground text-xs font-normal"
                        data-test="exercise-penalty"
                        >{{ question.points !== 1 ? ' · ' : '' }}each wrong
                        choice takes off {{ points(question.penalty) }}</span
                    >
                </div>
            </div>

            <div class="exercise-body">
                <RobotAnswer
                    v-if="question.kind === 'robot'"
                    :question="question"
                    :tries="robotTries[question.id] ?? []"
                    :blocks="lastBlocks(question)"
                    :locked="locked(question)"
                    :busy="busy"
                    :can-hand-in="doer.kept"
                    :most="10"
                    @hand-in="handInProgram(question, $event)"
                />
                <QuestionAnswer
                    v-else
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

        <!-- Handed in: how each topic went, weakest first -->
        <div
            v-if="byTopic.length"
            class="grid gap-1 border-t px-4 py-3 text-sm"
            data-test="exercise-topics"
        >
            <span class="text-muted-foreground text-xs font-medium"
                >By topic</span
            >
            <div
                v-for="one in byTopic"
                :key="one.topic"
                class="flex items-baseline gap-2"
                data-test="exercise-topic"
            >
                <span class="min-w-0 flex-1 truncate">{{ one.topic }}</span>
                <span
                    class="shrink-0 tabular-nums"
                    :class="{ 'text-destructive': one.percent < settings.pass }"
                    >{{ points(one.scored) }} of {{ one.total }} ·
                    {{ one.percent }}%</span
                >
            </div>
        </div>

        <div class="exercise-foot">
            <span class="exercise-hint" data-test="exercise-best">
                <template v-if="result">
                    {{ points(result.attempt.score) }} of
                    {{ result.attempt.total }} ·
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
                    }}<span
                        v-if="tried > 1 && mine.average != null"
                        data-test="exercise-average"
                    >
                        · average {{ mine.average }}%</span
                    ><span
                        v-if="mine.best.regraded_at"
                        data-test="exercise-regraded"
                    >
                        · regraded {{ when(mine.best.regraded_at) }}</span
                    >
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
                v-if="
                    !finished &&
                    !spent &&
                    !closed &&
                    !notYet &&
                    (!each || answered > 0)
                "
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
                v-if="finished && left !== 0 && timing?.state !== 'after'"
                size="sm"
                variant="outline"
                :disabled="busy"
                data-test="exercise-again"
                @click="again"
            >
                <RotateCcw /> Try again
            </Button>
            <Button
                v-if="missed.length && timing?.state !== 'after'"
                size="sm"
                variant="outline"
                :disabled="busy"
                data-test="exercise-practise-missed"
                @click="practiseMissed"
            >
                <Target /> Practise the {{ missed.length }} I missed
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
                    <span
                        v-if="one.practice"
                        class="text-muted-foreground"
                        data-test="exercise-try-practice"
                        >practice</span
                    >
                    <span v-else-if="one.passed" class="text-success"
                        >passed</span
                    >
                    <span
                        v-if="one.regraded_at"
                        class="text-muted-foreground"
                        data-test="exercise-try-regraded"
                        >regraded</span
                    >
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

/* Part of its points: amber, Tailwind's 700 on light and 400 on dark */
.exercise-number-part {
    color: oklch(0.555 0.163 49);
    background-color: color-mix(
        in oklch,
        oklch(0.769 0.188 70) 18%,
        transparent
    );
}

:global(.dark) .exercise-number-part {
    color: oklch(0.828 0.189 84);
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
