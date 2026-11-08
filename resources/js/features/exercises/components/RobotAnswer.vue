<script setup lang="ts">
import { Check, LoaderCircle, Send, X } from '@lucide/vue';
import { useIntervalFn } from '@vueuse/core';
import { computed, ref, watch } from 'vue';
import { Button } from '@/components/ui/button';
import { challengeOf } from '@/features/notes/lib/challenge';
import ChallengeView from '@/features/robots/components/ChallengeView.vue';
import type { Workspace } from '@/features/robots/program/types';
import type { RobotTry, ShownQuestion } from '../lib/exercises';

// A robot challenge as a question (#165): the task and the blocks it allows,
// tried here as often as they like (Run), and a program handed in -- run
// again on the server, in the same physics and ticks, and judged there. Each
// handed in is a try; its best is what the question comes to.
const props = defineProps<{
    question: ShownQuestion;
    tries: RobotTry[];
    // The last program handed in, to go on from
    blocks: Workspace | null;
    locked: boolean;
    busy: boolean;
    // Kept on the server, so it can be judged there
    canHandIn: boolean;
    most: number;
}>();

const emit = defineEmits<{ handIn: [blocks: Workspace] }>();

const challenge = computed(() =>
    challengeOf({
        from: props.question.challenge?.from ?? 'stop',
        title: props.question.challenge?.title ?? '',
        task: props.question.challenge?.task ?? '',
        seconds: props.question.challenge?.seconds ?? null,
        within: props.question.challenge?.within ?? null,
    }),
);
const written = ref<Workspace | null>(props.blocks);

watch(
    () => props.question.id,
    () => (written.value = props.blocks),
);

const checking = computed(() => props.tries.some((each) => each.checking));

// How long one being run has waited, said as it goes
const now = ref(Date.now());
useIntervalFn(() => checking.value && (now.value = Date.now()), 1000);
const waited = (at: string) =>
    Math.max(0, Math.round((now.value - new Date(at).getTime()) / 1000));
const full = computed(() => props.tries.length >= props.most);
const best = computed(() =>
    props.tries
        .map((each) => each.outcome)
        .filter((outcome) => outcome && !outcome.failed)
        .reduce<RobotTry['outcome']>(
            (top, outcome) =>
                !top ||
                Number(outcome!.passed) * 2 + outcome!.score >
                    Number(top.passed) * 2 + top.score
                    ? outcome
                    : top,
            null,
        ),
);

const handIn = () => {
    const blocks = written.value ?? challenge.value.start ?? {};

    emit('handIn', blocks as Workspace);
};

const time = (at: string) =>
    at
        ? new Date(at).toLocaleTimeString(undefined, {
              hour: '2-digit',
              minute: '2-digit',
          })
        : '';
</script>

<template>
    <div class="grid gap-3" data-test="robot-question">
        <ChallengeView
            :challenge="challenge"
            :blocks="blocks"
            :editable="!locked"
            @change="written = $event"
        />

        <div class="flex flex-wrap items-center gap-2">
            <Button
                v-if="canHandIn"
                :disabled="locked || busy || checking || full"
                data-test="robot-hand-in"
                @click="handIn"
            >
                <LoaderCircle v-if="checking" class="animate-spin" />
                <Send v-else />
                {{
                    checking
                        ? 'Being run on the server…'
                        : 'Hand in this program'
                }}
            </Button>
            <span class="text-muted-foreground text-xs">
                {{
                    !canHandIn
                        ? 'Through this link nothing is kept: try it here with Run. Open the exercise itself to hand a program in.'
                        : full
                          ? `That is all ${most} programs this try takes.`
                          : `Run tries it here. Handed in, it is run again on the server and judged there: the best of up to ${most} counts.`
                }}
            </span>
        </div>

        <div v-if="tries.length" class="grid gap-1.5" data-test="robot-tries">
            <p
                v-if="best"
                class="text-sm font-medium"
                data-test="robot-best"
                :data-passed="best.passed"
            >
                {{
                    best.passed
                        ? 'Passed.'
                        : `Best so far: ${Math.round(best.score * 100)}% of the way.`
                }}
            </p>
            <ol class="grid gap-1 text-sm">
                <li
                    v-for="(each, at) in tries"
                    :key="at"
                    class="flex items-start gap-2 rounded-md border px-2 py-1.5"
                    data-test="robot-try"
                    :data-checking="each.checking"
                    :data-passed="each.outcome?.passed ?? null"
                >
                    <span class="text-muted-foreground w-12 shrink-0 text-xs">
                        #{{ at + 1 }} {{ time(each.at) }}
                    </span>
                    <LoaderCircle
                        v-if="each.checking"
                        class="size-4 shrink-0 animate-spin"
                    />
                    <Check
                        v-else-if="each.outcome?.passed"
                        class="size-4 shrink-0 text-emerald-600"
                    />
                    <X v-else class="text-destructive size-4 shrink-0" />
                    <span class="min-w-0">
                        {{
                            each.checking
                                ? waited(each.at) < 60
                                    ? `Being run on the server… ${waited(each.at)} s`
                                    : `Waiting its turn on the server… ${Math.floor(waited(each.at) / 60)} min`
                                : (each.outcome?.story ?? '')
                        }}
                    </span>
                </li>
            </ol>
        </div>
    </div>
</template>
