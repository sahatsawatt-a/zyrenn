<script setup lang="ts">
import { computed } from 'vue';
import NumberField from '@/components/common/NumberField.vue';
import {
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
    SelectValue,
} from '@/components/ui/select';
import { blanksIn, settingOf } from '../lib/blanks';
import type { BlankSetting } from '../lib/blanks';
import type { Question } from '../lib/exercises';

// A fill-in-the-blanks question's blanks as its writer marks them: each
// written in what it asks as [[answer]], marked here as words or a number
// give or take. Changed in place, as the rest of the question is.
const props = defineProps<{ question: Question }>();

// ---- blanks, written in the question as [[answer]] ----

const found = computed(() =>
    props.question.kind === 'blanks' ? blanksIn(props.question.prompt) : [],
);

const blank = (at: number) =>
    settingOf(props.question.blanks, found.value[at] ?? [], at);

/** One blank's setting changed: those before it written down as they are. */
const setBlank = (at: number, change: Partial<BlankSetting>) => {
    const settings = found.value.map((answers, one) =>
        settingOf(props.question.blanks, answers, one),
    );
    const now = { ...settings[at], ...change };

    settings[at] =
        now.kind === 'number'
            ? {
                  ...now,
                  tolerance: now.tolerance ?? 0,
                  tolerance_kind: now.tolerance_kind ?? 'amount',
              }
            : { kind: 'text' };
    props.question.blanks = settings;
};
</script>

<template>
    <div
        class="grid gap-1.5"
        data-test="question-blanks"
    >
        <span class="text-xs font-medium"
            >Blanks
            <span class="text-muted-foreground font-normal"
                >· write each in the question as [[answer]], other answers after
                a bar: [[I | current]]. \[[ shows [[</span
            ></span
        >
        <p v-if="!found.length" class="text-muted-foreground text-xs">
            None yet.
        </p>
        <div
            v-for="(answers, at) in found"
            :key="at"
            class="flex flex-wrap items-center gap-1.5"
            data-test="question-blank"
        >
            <span class="text-muted-foreground w-4 text-xs">{{ at + 1 }}</span>
            <span
                class="min-w-0 flex-1 truncate text-sm"
                data-test="question-blank-answers"
                >{{ answers.join(' / ') || 'No answer yet' }}</span
            >
            <Select
                :model-value="blank(at).kind"
                @update:model-value="
                    setBlank(at, {
                        kind: $event === 'number' ? 'number' : 'text',
                    })
                "
            >
                <SelectTrigger
                    class="w-28"
                    aria-label="Marked as"
                    data-test="question-blank-kind"
                >
                    <SelectValue />
                </SelectTrigger>
                <SelectContent>
                    <SelectItem value="text">Words</SelectItem>
                    <SelectItem value="number">Number</SelectItem>
                </SelectContent>
            </Select>
            <span
                v-if="blank(at).kind === 'number'"
                class="flex items-center gap-1.5"
            >
                <NumberField
                    :model-value="blank(at).tolerance ?? 0"
                    label="Give or take"
                    :min="0"
                    :step="blank(at).tolerance_kind === 'percent' ? 1 : 0.1"
                    compact
                    data-test="question-blank-tolerance"
                    @update:model-value="
                        setBlank(at, { tolerance: $event ?? 0 })
                    "
                />
                <Select
                    :model-value="blank(at).tolerance_kind ?? 'amount'"
                    @update:model-value="
                        setBlank(at, {
                            tolerance_kind:
                                $event === 'percent' ? 'percent' : 'amount',
                        })
                    "
                >
                    <SelectTrigger class="w-20" aria-label="Give or take in">
                        <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                        <SelectItem value="amount">±</SelectItem>
                        <SelectItem value="percent">%</SelectItem>
                    </SelectContent>
                </Select>
            </span>
        </div>
    </div>
</template>
