<script setup lang="ts">
import { computed } from 'vue';
import { points } from '../lib/partialMarks';
import type { Mark, ShownQuestion } from '../lib/exercises';

// Once an exercise is handed in, how each topic went, weakest first, below
// its questions; a topic under the pass mark said in red.
const props = defineProps<{
    questions: ShownQuestion[];
    markOf: (question: ShownQuestion) => Mark | undefined;
    handedIn: boolean;
    pass: number;
}>();

// Handed in: how each topic went, weakest first -- when its questions say
// what they are about, and are about more than one thing
const byTopic = computed(() => {
    if (!props.handedIn) return [];

    const topics = new Map<
        string,
        { topic: string; hundredths: number; total: number }
    >();

    for (const question of props.questions) {
        if (!question.topic) continue;

        const one = topics.get(question.topic) ?? {
            topic: question.topic,
            hundredths: 0,
            total: 0,
        };
        one.hundredths += Math.round(
            (props.markOf(question)?.points ?? 0) * 100,
        );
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
</script>

<template>
    <div
        v-if="byTopic.length"
        class="grid gap-1 border-t px-4 py-3 text-sm"
        data-test="exercise-topics"
    >
        <span class="text-muted-foreground text-xs font-medium">By topic</span>
        <div
            v-for="one in byTopic"
            :key="one.topic"
            class="flex items-baseline gap-2"
            data-test="exercise-topic"
        >
            <span class="min-w-0 flex-1 truncate">{{ one.topic }}</span>
            <span
                class="shrink-0 tabular-nums"
                :class="{ 'text-destructive': one.percent < pass }"
                >{{ points(one.scored) }} of {{ one.total }} ·
                {{ one.percent }}%</span
            >
        </div>
    </div>
</template>
