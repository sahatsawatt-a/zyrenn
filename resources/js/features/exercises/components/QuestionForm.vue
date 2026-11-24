<script setup lang="ts">
import { ArrowDown, ArrowUp, Check, Plus, X } from '@lucide/vue';
import { computed, ref, useTemplateRef } from 'vue';
import NumberField from '@/components/common/NumberField.vue';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
    SelectValue,
} from '@/components/ui/select';
import { newId, textArea } from '../lib/exercises';
import type { Question } from '../lib/exercises';
import { takesPartial } from '../lib/partialMarks';
import { useDrawnWords } from '../lib/useDrawnWords';
import DrawnWords from './DrawnWords.vue';
import ConditionField from '@/components/formula/ConditionField.vue';
import { exerciseOptions } from '../lib/formulaBox';
import ExerciseFormulaBox from './ExerciseFormulaBox.vue';
import PartialMarksForm from './PartialMarksForm.vue';
import QuestionBlanks from './QuestionBlanks.vue';
import QuestionRobot from './QuestionRobot.vue';
import QuestionValues from './QuestionValues.vue';
import QuestionWordsHelp from './QuestionWordsHelp.vue';

// One question as its writer changes it, each kind with its own fields: the
// options and which are right, true or false, a number with its tolerance
// and unit, the answers taken, an order, pairs, a model answer, how each
// blank is marked -- the blanks themselves written in what it asks. What it asks
// and why come first; points and a hint wait behind "More". Changed in
// place: the editor saves the whole a moment later.
const props = defineProps<{ question: Question; refId: string }>();

const more = ref(
    props.question.points !== 1 ||
        props.question.hint !== '' ||
        !!props.question.topic ||
        !!props.question.partial,
);

const MAX = 12;

// ---- options ----

const addOption = () =>
    props.question.options?.push({ id: newId(), text: '', right: false });

const markRight = (id: string) => {
    for (const option of props.question.options ?? []) {
        option.right =
            props.question.kind === 'choice'
                ? option.id === id
                : option.id === id
                  ? !option.right
                  : option.right;
    }
};

const removeAt = <T>(list: T[] | undefined, at: number) => {
    if (list && list.length > 2) {
        list.splice(at, 1);
    }
};

const moveIn = <T>(list: T[] | undefined, at: number, by: number) => {
    const to = at + by;

    if (!list || to < 0 || to >= list.length) return;

    [list[at], list[to]] = [list[to], list[at]];
};

// ---- its options' order ----

const OPTION_ORDERS = [
    { value: 'follow', label: 'As the exercise says' },
    { value: 'written', label: 'As written' },
    { value: 'shuffled', label: 'Shuffled' },
];

const optionOrder = computed(() =>
    props.question.shuffle === undefined
        ? 'follow'
        : props.question.shuffle
          ? 'shuffled'
          : 'written',
);

const setOptionOrder = (value: unknown) => {
    if (value === 'follow') {
        delete props.question.shuffle;
    } else {
        props.question.shuffle = value === 'shuffled';
    }
};

// ---- values that change each try ----

// Its answer may then be a formula, written as text
const changing = computed(
    () => Object.keys(props.question.vars ?? {}).length > 0,
);

// A true or false answer worked out from them, rather than one of the two
const truthFormula = computed(() =>
    typeof props.question.answer === 'string' ? props.question.answer : '',
);

// Its values' names: for the formula boxes and the chips over its words
const valueNames = computed(() => Object.keys(props.question.vars ?? {}));

// Written in the formula box; nothing written, and it is plain true again
const truthText = computed({
    get: () => truthFormula.value,
    set: (now: string) => {
        props.question.answer = now.trim() ? now : true;
    },
});

const numberFormula = computed({
    get: () => String(props.question.answer ?? ''),
    set: (now: string) => {
        props.question.answer = now;
    },
});

const promptBox = useTemplateRef<HTMLTextAreaElement>('promptBox');
const whyBox = useTemplateRef<HTMLTextAreaElement>('whyBox');

// ---- a number ----

const toleranceKind = (value: unknown) => {
    if (value === 'amount' || value === 'percent') {
        props.question.tolerance_kind = value;
    }
};

// ---- answers taken ----

const addAccepted = () => props.question.accepted?.push('');

// ---- how the words will look ----

const { drawn, unreachable } = useDrawnWords(
    () => props.refId,
    () => {
        const { question } = props;
        const names = Object.keys(question.vars ?? {});
        const one = (key: string, words: unknown) => ({
            key,
            words: typeof words === 'string' ? words : '',
            names,
        });

        return [
            one('prompt', question.prompt),
            one('why', question.why),
            one('hint', question.hint),
            ...(question.kind === 'written'
                ? [one('model', question.answer)]
                : []),
            ...(question.options ?? []).map((option) =>
                one(`option:${option.id}`, option.text),
            ),
            ...(question.items ?? []).map((item) =>
                one(`item:${item.id}`, item.text),
            ),
            ...(question.pairs ?? []).flatMap((pair) => [
                one(`left:${pair.id}`, pair.left),
                one(`right:${pair.id}`, pair.right),
            ]),
        ];
    },
);
</script>

<template>
    <div class="grid gap-3" data-test="question-form">
        <div class="grid gap-1.5">
            <label class="grid gap-1 text-xs font-medium">
                Question
                <textarea
                    ref="promptBox"
                    v-model="question.prompt"
                    rows="2"
                    :class="textArea"
                    :placeholder="
                        question.kind === 'blanks'
                            ? 'Each blank where it goes, with its answer: V = [[I]] × [[R]]'
                            : 'What it asks. Markdown: **bold**, $V = IR$, ![picture](link)'
                    "
                    data-test="question-prompt"
                />
            </label>
            <QuestionWordsHelp
                v-model="question.prompt"
                :box="promptBox"
                :names="valueNames"
                :blanks="question.kind === 'blanks'"
                media
            />
            <DrawnWords :doc="drawn.prompt" data-test="question-drawn-prompt" />
        </div>

        <!-- One right option, or several -->
        <div
            v-if="question.kind === 'choice' || question.kind === 'choices'"
            class="grid gap-1.5"
        >
            <span class="text-xs font-medium"
                >Options
                <span class="text-muted-foreground font-normal">{{
                    question.kind === 'choice'
                        ? '· tick the right one'
                        : '· tick every right one'
                }}</span></span
            >
            <template v-for="(option, at) in question.options" :key="option.id">
                <div
                    class="flex items-center gap-1.5"
                    data-test="question-option"
                >
                    <Button
                        variant="outline"
                        size="icon-sm"
                        :class="
                            option.right
                                ? 'border-success bg-success/15 text-success'
                                : 'text-muted-foreground'
                        "
                        :aria-pressed="option.right"
                        :aria-label="option.right ? 'Right' : 'Mark right'"
                        data-test="question-option-right"
                        @click="markRight(option.id)"
                    >
                        <Check />
                    </Button>
                    <Input
                        v-model="option.text"
                        :placeholder="`Option ${at + 1}`"
                        data-test="question-option-text"
                    />
                    <Button
                        variant="ghost"
                        size="icon-sm"
                        :disabled="(question.options?.length ?? 0) <= 2"
                        aria-label="Remove option"
                        @click="removeAt(question.options, at)"
                    >
                        <X />
                    </Button>
                </div>
                <DrawnWords
                    :doc="drawn[`option:${option.id}`]"
                    class="lg:mx-9.5"
                    data-test="question-drawn-option"
                />
            </template>
            <div class="flex flex-wrap items-center justify-between gap-2">
                <Button
                    v-if="(question.options?.length ?? 0) < MAX"
                    variant="ghost"
                    size="sm"
                    data-test="question-add-option"
                    @click="addOption"
                >
                    <Plus /> Option
                </Button>
                <label
                    class="ml-auto flex items-center gap-2 text-xs font-medium"
                >
                    Their order
                    <Select
                        :model-value="optionOrder"
                        @update:model-value="setOptionOrder"
                    >
                        <SelectTrigger
                            class="w-44"
                            data-test="question-option-order"
                        >
                            <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                            <SelectItem
                                v-for="order in OPTION_ORDERS"
                                :key="order.value"
                                :value="order.value"
                                >{{ order.label }}</SelectItem
                            >
                        </SelectContent>
                    </Select>
                </label>
            </div>
        </div>

        <!-- True or false -->
        <div
            v-else-if="question.kind === 'truefalse'"
            class="flex flex-wrap items-center gap-2"
        >
            <span class="text-xs font-medium">The answer</span>
            <Button
                v-for="truth in [true, false]"
                :key="String(truth)"
                size="sm"
                :variant="question.answer === truth ? 'default' : 'outline'"
                :aria-pressed="question.answer === truth"
                @click="question.answer = truth"
            >
                {{ truth ? 'True' : 'False' }}
            </Button>
            <!-- Or worked out from its values: in plain words, or as a formula -->
            <ConditionField
                v-if="changing"
                v-model="truthText"
                class="min-w-40 flex-1"
                :options="exerciseOptions(valueNames)"
                test="question-truth-condition"
            >
                <ExerciseFormulaBox
                    v-model="truthText"
                    :exercise="refId"
                    :vars="question.vars"
                    :where="question.where"
                    placeholder="Or a formula: V > 12"
                    aria-label="Or a formula"
                    box-test="question-truth-formula"
                    result-test="question-truth-result"
                />
            </ConditionField>
        </div>

        <!-- A number, its tolerance and unit -->
        <div
            v-else-if="question.kind === 'number'"
            class="grid gap-2 sm:grid-cols-[1fr_1fr_auto]"
        >
            <div
                v-if="changing"
                class="grid min-w-0 gap-1 text-xs font-medium sm:col-span-3"
            >
                The answer
                <ExerciseFormulaBox
                    v-model="numberFormula"
                    :exercise="refId"
                    :vars="question.vars"
                    :where="question.where"
                    placeholder="A formula: V / R"
                    aria-label="The answer"
                    box-test="question-number-formula"
                    result-test="question-number-result"
                />
            </div>
            <label v-else class="grid gap-1 text-xs font-medium">
                The answer
                <Input
                    :model-value="String(question.answer ?? 0)"
                    inputmode="decimal"
                    data-test="question-number"
                    @update:model-value="
                        question.answer =
                            Number(String($event).replace(',', '.')) || 0
                    "
                />
            </label>
            <label class="grid gap-1 text-xs font-medium">
                Give or take
                <div class="flex gap-1.5">
                    <NumberField
                        v-model="question.tolerance"
                        label="Tolerance"
                        :min="0"
                        :step="question.tolerance_kind === 'percent' ? 1 : 0.1"
                        compact
                    />
                    <Select
                        :model-value="question.tolerance_kind ?? 'amount'"
                        @update:model-value="toleranceKind"
                    >
                        <SelectTrigger class="w-28">
                            <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                            <SelectItem value="amount">{{
                                question.unit || 'amount'
                            }}</SelectItem>
                            <SelectItem value="percent">%</SelectItem>
                        </SelectContent>
                    </Select>
                </div>
            </label>
            <label class="grid gap-1 text-xs font-medium">
                Unit
                <Input
                    v-model="question.unit"
                    class="w-24"
                    placeholder="V, kΩ, mA"
                    data-test="question-unit"
                />
            </label>
        </div>

        <!-- Words: every answer taken as right -->
        <div v-else-if="question.kind === 'text'" class="grid gap-1.5">
            <span class="text-xs font-medium"
                >Answers taken
                <span class="text-muted-foreground font-normal"
                    >· case, spaces and punctuation don’t count</span
                ></span
            >
            <div
                v-for="(_, at) in question.accepted"
                :key="at"
                class="flex items-center gap-1.5"
            >
                <Input
                    v-model="question.accepted![at]"
                    placeholder="An answer"
                    data-test="question-accepted"
                />
                <Button
                    variant="ghost"
                    size="icon-sm"
                    :disabled="(question.accepted?.length ?? 0) <= 1"
                    aria-label="Remove answer"
                    @click="question.accepted!.splice(at, 1)"
                >
                    <X />
                </Button>
            </div>
            <Button
                v-if="(question.accepted?.length ?? 0) < 20"
                variant="ghost"
                size="sm"
                class="justify-self-start"
                @click="addAccepted"
            >
                <Plus /> Another answer
            </Button>
        </div>

        <!-- Fill in the blanks: each written in the question, marked here -->
        <QuestionBlanks
            v-else-if="question.kind === 'blanks'"
            :question="question"
        />

        <!-- A robot challenge: which, and what of it this question changes -->
        <QuestionRobot
            v-else-if="question.kind === 'robot'"
            :question="question"
        />

        <!-- Written: a model answer the doer checks theirs against -->
        <div v-else-if="question.kind === 'written'" class="grid gap-1.5">
            <label class="grid gap-1 text-xs font-medium">
                <span
                    >Model answer
                    <span class="text-muted-foreground font-normal"
                        >· shown once they check theirs, whatever the setting
                        for answers, and they say whether they had it</span
                    ></span
                >
                <textarea
                    :value="
                        typeof question.answer === 'string'
                            ? question.answer
                            : ''
                    "
                    rows="3"
                    maxlength="5000"
                    :class="textArea"
                    placeholder="What a good answer says. Markdown: **bold**, $V = IR$"
                    data-test="question-model"
                    @input="
                        question.answer = (
                            $event.target as HTMLTextAreaElement
                        ).value
                    "
                />
            </label>
            <DrawnWords :doc="drawn.model" data-test="question-drawn-model" />
        </div>

        <!-- An order: written in the right one, shown shuffled -->
        <div v-else-if="question.kind === 'order'" class="grid gap-1.5">
            <span class="text-xs font-medium"
                >In the right order
                <span class="text-muted-foreground font-normal"
                    >· shown shuffled</span
                ></span
            >
            <template v-for="(item, at) in question.items" :key="item.id">
                <div class="flex items-center gap-1.5">
                    <span class="text-muted-foreground w-4 text-xs">{{
                        at + 1
                    }}</span>
                    <Input
                        v-model="item.text"
                        :placeholder="`Step ${at + 1}`"
                    />
                    <Button
                        variant="ghost"
                        size="icon-sm"
                        :disabled="at === 0"
                        aria-label="Up"
                        @click="moveIn(question.items, at, -1)"
                    >
                        <ArrowUp />
                    </Button>
                    <Button
                        variant="ghost"
                        size="icon-sm"
                        :disabled="at === (question.items?.length ?? 0) - 1"
                        aria-label="Down"
                        @click="moveIn(question.items, at, 1)"
                    >
                        <ArrowDown />
                    </Button>
                    <Button
                        variant="ghost"
                        size="icon-sm"
                        :disabled="(question.items?.length ?? 0) <= 2"
                        aria-label="Remove"
                        @click="removeAt(question.items, at)"
                    >
                        <X />
                    </Button>
                </div>
                <DrawnWords
                    :doc="drawn[`item:${item.id}`]"
                    data-test="question-drawn-item"
                />
            </template>
            <Button
                v-if="(question.items?.length ?? 0) < MAX"
                variant="ghost"
                size="sm"
                class="justify-self-start"
                @click="question.items!.push({ id: newId(), text: '' })"
            >
                <Plus /> Step
            </Button>
        </div>

        <!-- Pairs -->
        <div v-else-if="question.kind === 'match'" class="grid gap-1.5">
            <span class="text-xs font-medium"
                >Pairs
                <span class="text-muted-foreground font-normal"
                    >· the right side is shown shuffled</span
                ></span
            >
            <template v-for="(pair, at) in question.pairs" :key="pair.id">
                <div class="grid grid-cols-[1fr_1fr_auto] items-center gap-1.5">
                    <Input v-model="pair.left" placeholder="This…" />
                    <Input v-model="pair.right" placeholder="…goes with this" />
                    <Button
                        variant="ghost"
                        size="icon-sm"
                        :disabled="(question.pairs?.length ?? 0) <= 2"
                        aria-label="Remove pair"
                        @click="removeAt(question.pairs, at)"
                    >
                        <X />
                    </Button>
                </div>
                <div
                    v-if="drawn[`left:${pair.id}`] || drawn[`right:${pair.id}`]"
                    class="grid grid-cols-2 items-start gap-1.5"
                    data-test="question-drawn-pair"
                >
                    <DrawnWords
                        :doc="drawn[`left:${pair.id}`]"
                        class="col-start-1"
                    />
                    <DrawnWords
                        :doc="drawn[`right:${pair.id}`]"
                        class="col-start-2"
                    />
                </div>
            </template>
            <Button
                v-if="(question.pairs?.length ?? 0) < MAX"
                variant="ghost"
                size="sm"
                class="justify-self-start"
                @click="
                    question.pairs!.push({ id: newId(), left: '', right: '' })
                "
            >
                <Plus /> Pair
            </Button>
        </div>

        <div class="grid gap-1.5">
            <label class="grid gap-1 text-xs font-medium">
                Why
                <textarea
                    ref="whyBox"
                    v-model="question.why"
                    rows="2"
                    :class="textArea"
                    placeholder="Shown once it is answered (unless answers are never shown)"
                    data-test="question-why"
                />
            </label>
            <QuestionWordsHelp
                v-model="question.why"
                :box="whyBox"
                :names="valueNames"
                media
                tests="question-why-words"
            />
            <DrawnWords :doc="drawn.why" data-test="question-drawn-why" />
        </div>

        <p
            v-if="unreachable"
            class="text-muted-foreground text-xs"
            data-test="question-drawn-unreachable"
        >
            The preview can’t update right now. What you type is still saved.
        </p>

        <!-- (judged in the physics, a robot challenge is the same every try) -->
        <QuestionValues
            v-if="question.kind !== 'robot'"
            :question="question"
            :ref-id="refId"
        />

        <button
            v-if="!more"
            type="button"
            class="text-muted-foreground hover:text-foreground justify-self-start text-xs"
            @click="more = true"
        >
            {{
                takesPartial(question)
                    ? 'More: points, part marks, a hint, a topic'
                    : 'More: points, a hint, a topic'
            }}
        </button>
        <div v-else class="grid gap-2 sm:grid-cols-[8rem_1fr]">
            <label class="grid gap-1 text-xs font-medium">
                Points
                <NumberField
                    v-model="question.points"
                    label="Points"
                    :min="0"
                    :max="100"
                    compact
                />
            </label>
            <div class="grid min-w-0 gap-1.5">
                <label class="grid gap-1 text-xs font-medium">
                    Hint
                    <Input
                        v-model="question.hint"
                        placeholder="Shown when asked for, before answering"
                        data-test="question-hint"
                    />
                </label>
                <DrawnWords :doc="drawn.hint" data-test="question-drawn-hint" />
            </div>
            <label class="grid gap-1 text-xs font-medium sm:col-start-2">
                Topic
                <Input
                    :model-value="question.topic ?? ''"
                    placeholder="A lesson or skill: a score for each once handed in"
                    maxlength="80"
                    data-test="question-topic"
                    @update:model-value="question.topic = String($event)"
                />
            </label>
            <PartialMarksForm
                v-if="takesPartial(question)"
                :question="question"
                class="sm:col-span-2"
            />
        </div>
    </div>
</template>
