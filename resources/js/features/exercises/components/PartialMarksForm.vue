<script setup lang="ts">
import { Plus, X } from '@lucide/vue';
import { computed } from 'vue';
import NumberField from '@/components/common/NumberField.vue';
import { Button } from '@/components/ui/button';
import { Switch } from '@/components/ui/switch';
import type { Question } from '../lib/exercises';
import {
    MAX_BANDS,
    addsUp,
    evenShare,
    nextBand,
    partialFor,
} from '../lib/partialMarks';

// Part of a question's points for an answer not wholly right, as its writer
// sets it: off, it is all or nothing, as every question was. Several choices
// give points for each right one, less a penalty for each wrong one; a number
// a share of its points within a band round the answer; a match points for
// each pair, and blanks for each blank. The server marks it
// (App\Support\Exercise\PartialMarks).
const props = defineProps<{ question: Question }>();

const on = computed({
    get: () => !!props.question.partial,
    set: (value: boolean) => {
        if (value) {
            props.question.partial = partialFor(props.question);
        } else {
            delete props.question.partial;
        }
    },
});

const each = computed({
    get: () => props.question.partial?.each ?? null,
    set: (value: number | null) => {
        if (props.question.partial) props.question.partial.each = value;
    },
});

const unit = computed(() =>
    props.question.tolerance_kind === 'percent'
        ? '%'
        : props.question.unit || '',
);

const addBand = () => {
    const partial = props.question.partial;

    if (partial && (partial.bands?.length ?? 0) < MAX_BANDS) {
        partial.bands = [...(partial.bands ?? []), nextBand(props.question)];
    }
};

const removeBand = (at: number) => props.question.partial?.bands?.splice(at, 1);

const note = computed(() => addsUp(props.question));
</script>

<template>
    <div class="grid gap-2" data-test="question-partial">
        <label class="flex items-center gap-2 text-xs font-medium">
            <Switch v-model="on" data-test="question-partial-on" />
            Part marks
            <span class="text-muted-foreground font-normal">{{
                on
                    ? ''
                    : question.kind === 'robot'
                      ? '· points for how far its best program got'
                      : question.kind === 'number'
                        ? '· some points for a near answer'
                        : question.kind === 'match'
                          ? '· points for each pair right'
                          : question.kind === 'blanks'
                            ? '· points for each blank right'
                            : '· points for each right choice'
            }}</span>
        </label>

        <p
            v-if="question.partial && question.kind === 'robot'"
            class="text-muted-foreground text-xs"
        >
            Its points times how far its best program got: half way round the
            line, half its points. Passed, all of them.
        </p>
        <template v-else-if="question.partial">
            <!-- Several choices, or pairs: so much each -->
            <div
                v-if="question.kind !== 'number'"
                class="grid gap-2 sm:grid-cols-2"
            >
                <label class="grid gap-1 text-xs font-medium">
                    {{
                        question.kind === 'match'
                            ? 'Each pair right earns'
                            : question.kind === 'blanks'
                              ? 'Each blank right earns'
                              : 'Each right choice earns'
                    }}
                    <NumberField
                        v-model="each"
                        label="Points each"
                        :min="0"
                        :max="100"
                        :step="0.5"
                        nullable
                        :placeholder="String(evenShare(question))"
                        unit="points"
                        compact
                        class="w-full"
                        data-test="question-partial-each"
                    />
                </label>
                <label
                    v-if="question.kind === 'choices'"
                    class="grid gap-1 text-xs font-medium"
                >
                    Each wrong choice takes off
                    <NumberField
                        v-model="question.partial.penalty"
                        label="Points taken off"
                        :min="0"
                        :max="100"
                        :step="0.5"
                        unit="points"
                        compact
                        class="w-full"
                        data-test="question-partial-penalty"
                    />
                </label>
            </div>
            <p
                v-if="note"
                class="text-muted-foreground text-xs"
                data-test="question-partial-note"
            >
                {{ note }}
            </p>
            <p
                v-else-if="question.kind !== 'number'"
                class="text-muted-foreground text-xs"
            >
                Left empty, its points are shared evenly.
                {{
                    question.kind === 'choices'
                        ? 'Never below 0 for the question.'
                        : ''
                }}
                Every one right earns all its points.
            </p>

            <!-- A number: bands round the answer -->
            <template v-else-if="question.kind === 'number'">
                <!-- On a phone two rows, the remove button on the first -->
                <div
                    v-for="(band, at) in question.partial.bands"
                    :key="at"
                    class="grid grid-cols-[3rem_minmax(0,1fr)_auto] items-center gap-1.5 text-xs sm:flex"
                    data-test="question-partial-band"
                >
                    <span class="font-medium">Within</span>
                    <NumberField
                        v-model="band.within"
                        label="Within"
                        :min="0"
                        :step="question.tolerance_kind === 'percent' ? 1 : 0.1"
                        :unit="unit"
                        compact
                        class="w-full sm:w-32"
                        data-test="question-partial-within"
                    />
                    <Button
                        variant="ghost"
                        size="icon-sm"
                        class="sm:order-last"
                        :disabled="(question.partial.bands?.length ?? 0) <= 1"
                        aria-label="Remove band"
                        @click="removeBand(at)"
                    >
                        <X />
                    </Button>
                    <span class="font-medium">earns</span>
                    <NumberField
                        v-model="band.share"
                        label="Share of the points"
                        :min="1"
                        :max="99"
                        unit="%"
                        compact
                        class="w-full sm:w-28"
                        data-test="question-partial-share"
                    />
                </div>
                <div class="flex flex-wrap items-center gap-2">
                    <Button
                        v-if="(question.partial.bands?.length ?? 0) < MAX_BANDS"
                        variant="ghost"
                        size="sm"
                        data-test="question-partial-add-band"
                        @click="addBand"
                    >
                        <Plus /> Band
                    </Button>
                    <span class="text-muted-foreground text-xs"
                        >Within its tolerance earns all of it. Each wider band
                        earns less.</span
                    >
                </div>
            </template>
        </template>
    </div>
</template>
