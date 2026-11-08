<script setup lang="ts">
import {
    ArrowDown,
    ArrowUp,
    ChevronDown,
    Plus,
    Settings2,
    Trash2,
    TriangleAlert,
} from '@lucide/vue';
import { computed, reactive, ref, watch } from 'vue';
import DeleteDialog from '@/components/common/DeleteDialog.vue';
import DateTimeField from '@/components/common/DateTimeField.vue';
import NumberField from '@/components/common/NumberField.vue';
import { Button } from '@/components/ui/button';
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Input } from '@/components/ui/input';
import {
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
    SelectValue,
} from '@/components/ui/select';
import { Switch } from '@/components/ui/switch';
import { sameness, useRevisionedSave } from '@/composables/useRevisionedSave';
import DocView from '@/features/chat/components/DocView.vue';
import { blankQuestion, KINDS, saveExercise } from '../lib/exercises';
import type {
    Question,
    QuestionKind,
    Reveal,
    Settings,
    StaleExercise,
} from '../lib/exercises';
import { useDrawnWords } from '../lib/useDrawnWords';
import DrawnWords from './DrawnWords.vue';
import QuestionForm from './QuestionForm.vue';

// An exercise as its owners and editors change it: its title and intro, its
// settings behind a click, and its questions -- each folded to a line until
// opened, moved with arrows, added by kind. It saves itself a moment after
// each change, with a check for someone else's newer save
// (useRevisionedSave); a question still being written is kept as a draft,
// and says what it lacks, until it is whole.
const props = defineProps<{
    refId: string;
    title: string;
    intro: string;
    questions: Question[];
    settings: Settings;
    revision: number;
}>();

const emit = defineEmits<{
    // Saved: the page may want to load what doing it looks like now
    saved: [];
}>();

const copy = <T>(value: T): T => JSON.parse(JSON.stringify(value));

const plan = reactive({
    title: props.title,
    intro: props.intro,
    questions: copy(props.questions),
    settings: copy(props.settings),
});

// What each draft lacks, by question id, as the server said on the last save
const drafts = ref<Record<string, string>>(
    Object.fromEntries(
        props.questions
            .filter((question) => (question as { draft?: string }).draft)
            .map((question) => [
                question.id,
                (question as { draft?: string }).draft!,
            ]),
    ),
);

const held = () =>
    sameness({
        title: plan.title,
        intro: plan.intro,
        questions: plan.questions.map(withoutDraft),
        settings: plan.settings,
    });

function withoutDraft(question: Question): Question {
    const { draft: _draft, ...rest } = question as Question & {
        draft?: string;
    };

    return rest;
}

const saving = useRevisionedSave<
    StaleExercise,
    { revision: number; questions: Question[] }
>({
    firstRevision: props.revision,
    editable: true,
    send: async (revision, keepalive) => {
        const outcome = await saveExercise(
            props.refId,
            {
                title: plan.title,
                intro: plan.intro,
                questions: plan.questions.map(withoutDraft),
                settings: plan.settings,
                revision,
            },
            keepalive,
        );

        return outcome;
    },
    saved: (answer) => {
        drafts.value = Object.fromEntries(
            answer.questions
                .filter((question) => (question as { draft?: string }).draft)
                .map((question) => [
                    question.id,
                    (question as { draft?: string }).draft!,
                ]),
        );
        emit('saved');
    },
    apply: (theirs) => {
        plan.title = theirs.title;
        plan.intro = theirs.intro;
        plan.questions = copy(theirs.questions);
        plan.settings = copy(theirs.settings);
    },
    held,
    heldIn: (theirs) =>
        sameness({
            title: theirs.title,
            intro: theirs.intro,
            questions: theirs.questions.map(withoutDraft),
            settings: theirs.settings,
        }),
});

watch(plan, saving.changed, { deep: true });

// ---- questions ----

// The one open to change; the rest are a line each
const open = ref<string | null>(null);

const add = (kind: QuestionKind) => {
    const question = blankQuestion(kind);
    plan.questions.push(question);
    open.value = question.id;
};

const move = (at: number, by: number) => {
    const to = at + by;

    if (to < 0 || to >= plan.questions.length) return;

    const [moving] = plan.questions.splice(at, 1);
    plan.questions.splice(to, 0, moving);
};

const deleting = ref<Question | null>(null);
const deleteOpen = computed({
    get: () => deleting.value !== null,
    set: (now: boolean) => {
        if (!now) deleting.value = null;
    },
});

const remove = () => {
    plan.questions = plan.questions.filter(
        (question) => question.id !== deleting.value?.id,
    );
    deleting.value = null;
};

const kindLabel = (kind: QuestionKind) =>
    KINDS.find((one) => one.value === kind)?.label ?? kind;

const firstLine = (question: Question) =>
    question.prompt.split('\n')[0].trim() || 'Not written yet';

// The intro and each folded question's line, drawn
const { drawn } = useDrawnWords(
    () => props.refId,
    () => [
        { key: 'intro', words: plan.intro },
        ...plan.questions.map((question) => ({
            key: `line:${question.id}`,
            words: question.prompt.split('\n')[0],
            names: Object.keys(question.vars ?? {}),
        })),
    ],
);

// ---- settings ----

const settingsOpen = ref(false);

const REVEALS: { value: Reveal; label: string }[] = [
    { value: 'each', label: 'As each is answered' },
    { value: 'end', label: 'Once handed in' },
    { value: 'never', label: 'Never' },
];

const reveal = (value: unknown) => {
    if (value === 'each' || value === 'end' || value === 'never') {
        plan.settings.reveal = value;

        // Answers that never show leave nothing to pick
        if (value === 'never') {
            plan.settings.choose = false;
        }
    }
};

// A bank: each try asks only some of its questions
const drawing = computed({
    get: () => (plan.settings.draw ?? null) !== null,
    set: (on: boolean) =>
        (plan.settings.draw = on
            ? Math.max(1, Math.min(15, plan.questions.length - 1))
            : null),
});

const limited = computed({
    get: () => plan.settings.attempts !== null,
    set: (on: boolean) => (plan.settings.attempts = on ? 1 : null),
});

const timed = computed({
    get: () => plan.settings.minutes !== null,
    set: (on: boolean) => (plan.settings.minutes = on ? 30 : null),
});

// As the field writes it, in their own zone; kept with the zone said
const localMoment = (iso: string | null) => {
    if (!iso) {
        return null;
    }

    const at = new Date(iso);
    const tens = (value: number) => String(value).padStart(2, '0');

    return `${at.getFullYear()}-${tens(at.getMonth() + 1)}-${tens(at.getDate())}T${tens(at.getHours())}:${tens(at.getMinutes())}`;
};

const kept = (local: string | null) =>
    local ? new Date(local).toISOString() : null;

const closesFirst = computed(
    () =>
        plan.settings.opens_at !== null &&
        plan.settings.closes_at !== null &&
        new Date(plan.settings.closes_at) <= new Date(plan.settings.opens_at),
);

const status = computed(
    () =>
        ({
            saved: 'Saved',
            saving: 'Saving…',
            unsaved: 'Not saved yet',
            error: saving.saveError.value || 'Not saved',
            conflict: 'Changed elsewhere',
        })[saving.status.value],
);

defineExpose({
    flush: () => saving.flush(),
    canCatchUp: saving.canCatchUp,
    catchUp: saving.catchUp,
    conflict: saving.conflict,
    takeTheirs: saving.takeTheirs,
    keepMine: saving.keepMine,
});

const textArea =
    'bg-background dark:bg-input/30 w-full rounded-md border px-3 py-2 text-sm';
</script>

<template>
    <div class="grid gap-4" data-test="exercise-editor">
        <div class="flex items-center gap-2">
            <Input
                v-model="plan.title"
                class="text-base font-semibold"
                placeholder="Title"
                aria-label="Title"
                data-test="exercise-title"
            />
            <span
                class="text-muted-foreground shrink-0 text-xs"
                :class="{ 'text-destructive': saving.status.value === 'error' }"
                data-test="exercise-save-status"
                >{{ status }}</span
            >
        </div>

        <div class="grid gap-1.5">
            <label class="grid gap-1 text-xs font-medium">
                Intro
                <textarea
                    v-model="plan.intro"
                    rows="2"
                    :class="textArea"
                    placeholder="Said before the questions (Markdown)"
                    data-test="exercise-intro"
                />
            </label>
            <DrawnWords :doc="drawn.intro" data-test="exercise-drawn-intro" />
        </div>

        <!-- Settings, behind a click (min-w-0 here and on each question:
             their one-line summaries would widen the page on a phone) -->
        <div class="min-w-0 rounded-lg border">
            <button
                type="button"
                class="flex w-full items-center gap-2 px-3 py-2 text-left text-sm"
                :aria-expanded="settingsOpen"
                data-test="exercise-settings"
                @click="settingsOpen = !settingsOpen"
            >
                <Settings2 class="text-muted-foreground size-4" />
                <span class="font-medium">Settings</span>
                <span class="text-muted-foreground min-w-0 truncate text-xs">
                    {{ plan.settings.pass }}% to pass ·
                    {{
                        plan.settings.attempts
                            ? `${plan.settings.attempts} ${plan.settings.attempts === 1 ? 'try' : 'tries'}`
                            : 'any number of tries'
                    }}
                    <template v-if="plan.settings.draw"
                        >· {{ plan.settings.draw }} of
                        {{ plan.questions.length }} each try</template
                    >
                    · answers
                    {{
                        REVEALS.find(
                            (one) => one.value === plan.settings.reveal,
                        )?.label.toLowerCase()
                    }}
                </span>
                <ChevronDown
                    class="ml-auto size-4 shrink-0 transition-transform"
                    :class="{ '-rotate-90': !settingsOpen }"
                />
            </button>
            <div
                v-if="settingsOpen"
                class="grid gap-3 border-t px-3 py-3 sm:grid-cols-2"
            >
                <label class="grid gap-1 text-xs font-medium">
                    Pass mark
                    <NumberField
                        v-model="plan.settings.pass"
                        label="Pass mark"
                        :min="0"
                        :max="100"
                        unit="%"
                        compact
                    />
                </label>
                <label class="grid gap-1 text-xs font-medium">
                    Answers shown
                    <Select
                        :model-value="plan.settings.reveal"
                        @update:model-value="reveal"
                    >
                        <SelectTrigger
                            class="w-full"
                            data-test="exercise-reveal"
                        >
                            <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                            <SelectItem
                                v-for="one in REVEALS"
                                :key="one.value"
                                :value="one.value"
                                >{{ one.label }}</SelectItem
                            >
                        </SelectContent>
                    </Select>
                </label>
                <label
                    v-if="plan.settings.reveal !== 'never'"
                    class="flex items-center gap-2 text-xs font-medium"
                >
                    <Switch
                        :model-value="!!plan.settings.choose"
                        data-test="exercise-choose-setting"
                        @update:model-value="plan.settings.choose = $event"
                    />
                    They pick: after each question or at the end
                </label>
                <div class="grid gap-1 text-xs font-medium">
                    <label class="flex items-center gap-2">
                        <Switch v-model="limited" />
                        Limit the tries
                    </label>
                    <NumberField
                        v-if="limited"
                        :model-value="plan.settings.attempts"
                        label="Tries"
                        :min="1"
                        :max="100"
                        unit="tries"
                        compact
                        @update:model-value="
                            plan.settings.attempts = $event ?? 1
                        "
                    />
                </div>
                <div class="grid gap-1 text-xs font-medium">
                    <label class="flex items-center gap-2">
                        <Switch v-model="timed" data-test="exercise-timed" />
                        Time each try
                    </label>
                    <NumberField
                        v-if="timed"
                        :model-value="plan.settings.minutes"
                        label="Minutes for each try"
                        :min="1"
                        :max="1440"
                        unit="min"
                        compact
                        data-test="exercise-minutes"
                        @update:model-value="
                            plan.settings.minutes = $event ?? 1
                        "
                    />
                </div>
                <div class="grid gap-1 text-xs font-medium">
                    Opens
                    <DateTimeField
                        :model-value="localMoment(plan.settings.opens_at)"
                        kind="datetime"
                        label="Opens"
                        placeholder="Any time"
                        data-test="exercise-opens"
                        @update:model-value="
                            plan.settings.opens_at = kept($event)
                        "
                    />
                </div>
                <div class="grid gap-1 text-xs font-medium">
                    Closes
                    <DateTimeField
                        :model-value="localMoment(plan.settings.closes_at)"
                        kind="datetime"
                        label="Closes"
                        placeholder="Never"
                        data-test="exercise-closes"
                        @update:model-value="
                            plan.settings.closes_at = kept($event)
                        "
                    />
                    <span
                        v-if="closesFirst"
                        class="text-destructive font-normal"
                        data-test="exercise-closes-first"
                        >It closes before it opens, so nobody could do it.</span
                    >
                </div>
                <label class="flex items-center gap-2 text-xs font-medium">
                    <Switch
                        v-model="plan.settings.shuffle"
                        data-test="exercise-shuffle"
                    />
                    Shuffle the order of questions
                </label>
                <label class="flex items-center gap-2 text-xs font-medium">
                    <Switch
                        v-model="plan.settings.shuffle_options"
                        data-test="exercise-shuffle-options"
                    />
                    Shuffle each question’s options
                </label>
                <div class="grid gap-1 text-xs font-medium">
                    <label class="flex items-center gap-2">
                        <Switch
                            v-model="drawing"
                            data-test="exercise-draw-on"
                        />
                        Ask some of the questions each try
                    </label>
                    <NumberField
                        v-if="drawing"
                        :model-value="plan.settings.draw ?? null"
                        label="Questions each try"
                        :min="1"
                        :max="200"
                        :unit="`of ${plan.questions.length}`"
                        compact
                        data-test="exercise-draw"
                        @update:model-value="plan.settings.draw = $event ?? 1"
                    />
                    <span
                        v-if="drawing"
                        class="text-muted-foreground font-normal"
                        >Drawn afresh for each try. Scores count only the
                        questions it asked.</span
                    >
                    <label
                        v-if="drawing"
                        class="flex items-center gap-2 font-normal"
                    >
                        <Switch
                            :model-value="!!plan.settings.draw_even"
                            data-test="exercise-draw-even"
                            @update:model-value="
                                plan.settings.draw_even = $event
                            "
                        />
                        Evenly from each topic
                    </label>
                </div>
            </div>
        </div>

        <!-- The questions -->
        <ol class="grid gap-2">
            <li
                v-for="(question, at) in plan.questions"
                :key="question.id"
                class="min-w-0 rounded-lg border"
                :class="{ 'border-amber-500/60': drafts[question.id] }"
                data-test="exercise-editor-question"
            >
                <div class="flex items-center gap-1 px-2 py-1.5">
                    <button
                        type="button"
                        class="flex min-w-0 flex-1 items-center gap-2 px-1 py-1 text-left text-sm"
                        :aria-expanded="open === question.id"
                        @click="
                            open = open === question.id ? null : question.id
                        "
                    >
                        <span
                            class="bg-muted text-muted-foreground grid size-6 shrink-0 place-items-center rounded text-xs"
                            >{{ at + 1 }}</span
                        >
                        <span
                            class="min-w-0 truncate [&_.chat-doc]:contents [&_img]:inline [&_img]:max-h-5 [&_li]:inline [&_ol]:inline [&_p]:inline [&_ul]:inline"
                            data-test="exercise-question-line"
                        >
                            <DocView
                                v-if="drawn[`line:${question.id}`]"
                                :doc="drawn[`line:${question.id}`]"
                                full
                            />
                            <template v-else>{{
                                firstLine(question)
                            }}</template>
                        </span>
                        <span
                            class="text-muted-foreground hidden shrink-0 text-xs sm:inline"
                            >{{ kindLabel(question.kind) }}</span
                        >
                    </button>
                    <Button
                        variant="ghost"
                        size="icon-sm"
                        :disabled="at === 0"
                        aria-label="Move up"
                        @click="move(at, -1)"
                    >
                        <ArrowUp />
                    </Button>
                    <Button
                        variant="ghost"
                        size="icon-sm"
                        :disabled="at === plan.questions.length - 1"
                        aria-label="Move down"
                        @click="move(at, 1)"
                    >
                        <ArrowDown />
                    </Button>
                    <Button
                        variant="ghost"
                        size="icon-sm"
                        aria-label="Delete question"
                        data-test="exercise-delete-question"
                        @click="deleting = question"
                    >
                        <Trash2 />
                    </Button>
                </div>
                <p
                    v-if="drafts[question.id]"
                    class="flex items-center gap-1.5 px-3 pb-2 text-xs text-amber-700 dark:text-amber-400"
                    data-test="exercise-draft"
                >
                    <TriangleAlert class="size-3.5 shrink-0" />
                    Left out until it is whole: {{ drafts[question.id] }}
                </p>
                <div v-if="open === question.id" class="border-t px-3 py-3">
                    <QuestionForm :question="question" :ref-id="refId" />
                </div>
            </li>
        </ol>

        <DropdownMenu>
            <DropdownMenuTrigger as-child>
                <Button
                    variant="outline"
                    class="justify-self-start"
                    data-test="exercise-add-question"
                >
                    <Plus /> Question
                </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start">
                <DropdownMenuItem
                    v-for="kind in KINDS"
                    :key="kind.value"
                    :data-test="`exercise-add-${kind.value}`"
                    @select="add(kind.value)"
                >
                    <div class="grid">
                        <span>{{ kind.label }}</span>
                        <span class="text-muted-foreground text-xs">{{
                            kind.about
                        }}</span>
                    </div>
                </DropdownMenuItem>
            </DropdownMenuContent>
        </DropdownMenu>

        <DeleteDialog
            v-model:open="deleteOpen"
            :name="deleting ? firstLine(deleting) : ''"
            description="Tries already handed in keep their scores."
            @confirm="remove"
        />
    </div>
</template>
