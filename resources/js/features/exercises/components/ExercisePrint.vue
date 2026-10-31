<script setup lang="ts">
import DocView from '@/features/chat/components/DocView.vue';
import type { Doing } from '../lib/exercises';

// An exercise on paper -- a note printed, or made a PDF -- as a note's quiz
// goes: the questions with what to choose from, then their answers and why,
// as App\Support\Exercise\Portable writes them for an export. The answers
// are there only for those who may change it (the server sends `key` to
// them alone).
defineProps<{ doing: Doing }>();
</script>

<template>
    <div class="exercise-print" data-test="exercise-print">
        <p>
            <b>{{ doing.title || 'Exercise' }}</b> -- {{ doing.settings.pass }}%
            to pass
        </p>
        <DocView v-if="doing.intro" :doc="doing.intro" full />
        <ol>
            <li v-for="question in doing.questions" :key="question.id">
                <DocView v-if="question.prompt" :doc="question.prompt" full />
                <ul v-if="question.options">
                    <li v-for="option in question.options" :key="option.id">
                        <DocView v-if="option.text" :doc="option.text" full />
                    </li>
                </ul>
                <ul v-else-if="question.kind === 'truefalse'">
                    <li>True</li>
                    <li>False</li>
                </ul>
                <p v-else-if="question.unit">(in {{ question.unit }})</p>
                <ul v-else-if="question.items">
                    <li v-for="item in question.items" :key="item.id">
                        <DocView v-if="item.text" :doc="item.text" full />
                    </li>
                </ul>
                <div v-else-if="question.lefts" class="exercise-print-pairs">
                    <ul>
                        <li v-for="left in question.lefts" :key="left.id">
                            <DocView v-if="left.text" :doc="left.text" full />
                        </li>
                    </ul>
                    <ul>
                        <li v-for="right in question.rights" :key="right.id">
                            <DocView v-if="right.text" :doc="right.text" full />
                        </li>
                    </ul>
                </div>
            </li>
        </ol>
        <template v-if="doing.key && doing.questions.length">
            <p><b>Answers</b></p>
            <ol>
                <li v-for="question in doing.questions" :key="question.id">
                    <!-- A model answer is Markdown of its own -->
                    <DocView
                        v-if="doing.key[question.id]?.model"
                        :doc="doing.key[question.id]!.model!"
                        full
                    />
                    <b v-else>{{ doing.key[question.id]?.words }}</b>
                    <DocView
                        v-if="doing.key[question.id]?.why"
                        :doc="doing.key[question.id]!.why!"
                        full
                    />
                </li>
            </ol>
        </template>
    </div>
</template>

<style scoped>
.exercise-print ol {
    padding-left: 1.5rem;
    list-style: decimal;
}

.exercise-print ul {
    padding-left: 1.25rem;
    list-style: disc;
}

.exercise-print-pairs {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 1rem;
}
</style>
