<script setup lang="ts">
import { Download, LoaderCircle } from '@lucide/vue';
import { computed, onMounted, ref, useTemplateRef } from 'vue';
import { Button } from '@/components/ui/button';
import { csv } from '@/routes/exercises/results';
import { loadResults } from '../lib/exercises';
import type { Results } from '../lib/exercises';
import { points } from '../lib/partialMarks';
import ExerciseRegrade from './ExerciseRegrade.vue';
import RegradeHistory from './RegradeHistory.vue';

// How everyone has done, for the exercise's owners and editors: each
// person's best and how many tries they handed in -- a guest who did it
// through its shared link by the name they gave -- and how many had each
// question right in their best try -- the hard ones show at a glance.
const props = defineProps<{ refId: string }>();

const results = ref<Results | null>(null);
const problem = ref('');

const load = async () => {
    try {
        results.value = await loadResults(props.refId);
    } catch (thrown) {
        problem.value =
            thrown instanceof Error ? thrown.message : 'Couldn’t load them.';
    }
};

onMounted(load);

// Regraded: the scores again, and the record of regrades with it
const regrades =
    useTemplateRef<InstanceType<typeof RegradeHistory>>('regrades');
const regraded = async () => {
    await Promise.all([load(), regrades.value?.reload()]);
};

const when = (iso: string | null) =>
    iso
        ? new Date(iso).toLocaleDateString(undefined, { dateStyle: 'medium' })
        : '';

const share = (right: number, of: number) =>
    of ? Math.round((right * 100) / of) : 0;

// How each topic went, over everyone's best tries: its questions' right
// answers of those asked, weakest first -- when they are about more than one
const byTopic = computed(() => {
    const topics = new Map<
        string,
        { topic: string; right: number; of: number }
    >();

    for (const question of results.value?.questions ?? []) {
        if (!question.topic) continue;

        const one = topics.get(question.topic) ?? {
            topic: question.topic,
            right: 0,
            of: 0,
        };
        one.right += question.right;
        one.of += question.of;
        topics.set(question.topic, one);
    }

    return topics.size < 2
        ? []
        : [...topics.values()].sort(
              (a, b) => share(a.right, a.of) - share(b.right, b.of),
          );
});

const passed = computed(
    () =>
        results.value?.people.filter((person) => person.best.passed).length ??
        0,
);
</script>

<template>
    <div class="grid gap-6" data-test="exercise-results">
        <p v-if="problem" class="text-destructive text-sm">{{ problem }}</p>
        <p
            v-else-if="!results"
            class="text-muted-foreground flex items-center gap-2 text-sm"
        >
            <LoaderCircle class="size-4 animate-spin" /> Looking…
        </p>
        <p
            v-else-if="!results.people.length"
            class="text-muted-foreground text-sm"
        >
            Nobody has handed it in yet.
        </p>

        <template v-else>
            <p
                class="text-muted-foreground flex flex-wrap items-center justify-between gap-2 text-sm"
            >
                <span>
                    {{ results.people.length }}
                    {{ results.people.length === 1 ? 'person' : 'people' }} ·
                    {{ passed }} passed · {{ results.attempts }}
                    {{ results.attempts === 1 ? 'try' : 'tries' }}
                </span>
                <span class="flex flex-wrap gap-2">
                    <ExerciseRegrade :ref-id="refId" @regraded="regraded" />
                    <Button
                        as="a"
                        size="sm"
                        variant="outline"
                        :href="csv.url(refId)"
                        download
                        data-test="exercise-results-csv"
                    >
                        <Download /> Spreadsheet
                    </Button>
                </span>
            </p>

            <section class="grid gap-1">
                <h3 class="text-sm font-semibold">People</h3>
                <ul class="divide-y rounded-lg border">
                    <li
                        v-for="person in results.people"
                        :key="person.key"
                        class="flex flex-wrap items-center gap-x-3 gap-y-0.5 px-3 py-2 text-sm"
                        data-test="exercise-result-person"
                    >
                        <span class="flex min-w-0 flex-1 items-center gap-1.5">
                            <span class="truncate font-medium">{{
                                person.name
                            }}</span>
                            <span
                                v-if="person.guest"
                                class="bg-muted text-muted-foreground shrink-0 rounded-full px-2 py-0.5 text-xs"
                                data-test="exercise-result-guest"
                                >guest</span
                            >
                        </span>
                        <span
                            v-if="results.partial"
                            class="text-muted-foreground tabular-nums"
                            data-test="exercise-result-points"
                            >{{ points(person.best.score) }} of
                            {{ person.best.total }}</span
                        >
                        <span class="tabular-nums"
                            ><template v-if="person.attempts > 1"
                                >best </template
                            >{{ person.best.percent }}%<span
                                v-if="
                                    person.attempts > 1 &&
                                    person.average != null
                                "
                                class="text-muted-foreground"
                                data-test="exercise-result-average"
                            >
                                · avg {{ person.average }}%</span
                            ></span
                        >
                        <span
                            :class="
                                person.best.passed
                                    ? 'text-success'
                                    : 'text-muted-foreground'
                            "
                            >{{
                                person.best.passed ? 'passed' : 'not yet'
                            }}</span
                        >
                        <span
                            class="text-muted-foreground w-full text-xs sm:w-auto"
                            >{{ person.attempts }}
                            {{ person.attempts === 1 ? 'try' : 'tries' }} · last
                            {{ when(person.last_at)
                            }}<span
                                v-if="person.was"
                                data-test="exercise-result-was"
                            >
                                · regraded, was {{ person.was.percent }}%</span
                            ></span
                        >
                    </li>
                </ul>
            </section>

            <section
                v-if="byTopic.length"
                class="grid gap-1"
                data-test="exercise-result-topics"
            >
                <h3 class="text-sm font-semibold">By topic</h3>
                <ul class="divide-y rounded-lg border">
                    <li
                        v-for="one in byTopic"
                        :key="one.topic"
                        class="grid gap-1 px-3 py-2 text-sm"
                        data-test="exercise-result-topic"
                    >
                        <div class="flex items-baseline gap-2">
                            <span class="min-w-0 flex-1 truncate">{{
                                one.topic
                            }}</span>
                            <span class="shrink-0 tabular-nums"
                                >{{ one.right }} of {{ one.of }} ·
                                {{ share(one.right, one.of) }}%</span
                            >
                        </div>
                        <span
                            class="bg-muted h-1.5 overflow-hidden rounded"
                            aria-hidden="true"
                            ><i
                                class="bg-success block h-full"
                                :style="{
                                    width: `${share(one.right, one.of)}%`,
                                }"
                        /></span>
                    </li>
                </ul>
            </section>

            <section class="grid gap-1">
                <h3 class="text-sm font-semibold">Questions</h3>
                <ul class="divide-y rounded-lg border">
                    <li
                        v-for="question in results.questions"
                        :key="question.id"
                        class="grid gap-1 px-3 py-2 text-sm"
                        data-test="exercise-result-question"
                    >
                        <div class="flex items-baseline gap-2">
                            <span
                                class="text-muted-foreground w-5 shrink-0 text-xs"
                                >{{ question.number }}</span
                            >
                            <span class="min-w-0 flex-1 truncate">{{
                                question.prompt
                            }}</span>
                            <span class="shrink-0 tabular-nums"
                                >{{ question.right }} of {{ question.of
                                }}<template v-if="question.partly">
                                    · {{ question.partly }} partly</template
                                ></span
                            >
                        </div>
                        <!-- Fill in the blanks: how many had each right -->
                        <span
                            v-if="question.blanks?.length"
                            class="text-muted-foreground ml-7 text-xs"
                            data-test="exercise-result-blanks"
                            >{{
                                question.blanks
                                    .map(
                                        (blank, at) =>
                                            `blank ${at + 1}: ${blank.right} of ${question.of}`,
                                    )
                                    .join(' · ')
                            }}</span
                        >
                        <span
                            class="bg-muted ml-7 h-1.5 overflow-hidden rounded"
                            aria-hidden="true"
                            ><i
                                class="bg-success block h-full"
                                :style="{
                                    width: `${share(question.right, question.of)}%`,
                                }"
                        /></span>
                    </li>
                </ul>
            </section>

            <RegradeHistory ref="regrades" :ref-id="refId" @changed="load" />
        </template>
    </div>
</template>
