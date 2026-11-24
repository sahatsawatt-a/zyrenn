<script setup lang="ts">
import NumberField from '@/components/common/NumberField.vue';
import { Input } from '@/components/ui/input';
import {
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
    SelectValue,
} from '@/components/ui/select';
import { ROBOT_CHALLENGES, textArea } from '../lib/exercises';
import type { Question, RobotChallenge } from '../lib/exercises';

// A robot challenge question as its writer sets it: which challenge, and
// what of it this question changes -- its title, time, how near the wall a
// stop must be, its task. Changed in place, as the rest of the question is.
const props = defineProps<{ question: Question }>();

// ---- a robot challenge: which, and what of it this question changes ----
const setChallenge = (key: keyof RobotChallenge, value: unknown) => {
    const now: Record<string, unknown> = {
        ...(props.question.challenge ?? { from: 'stop' }),
    };

    if (value === '' || value === null || value === undefined) {
        delete now[key];
    } else {
        now[key] = value;
    }

    // Only a stop is within so many cm of the wall
    if (now.from !== 'stop') {
        delete now.within;
    }

    props.question.challenge = now as RobotChallenge;
};
</script>

<template>
    <div
        class="grid gap-2 sm:grid-cols-2"
        data-test="question-robot"
    >
        <label class="grid gap-1 text-xs font-medium sm:col-span-2">
            <span
                >Challenge
                <span class="text-muted-foreground font-normal"
                    >· a program handed in is run in the physics on the server
                    and judged there</span
                ></span
            >
            <Select
                :model-value="question.challenge?.from ?? 'stop'"
                @update:model-value="setChallenge('from', String($event))"
            >
                <SelectTrigger data-test="question-robot-from">
                    <SelectValue />
                </SelectTrigger>
                <SelectContent>
                    <SelectItem
                        v-for="each in ROBOT_CHALLENGES"
                        :key="each.key"
                        :value="each.key"
                        >{{ each.title }}</SelectItem
                    >
                </SelectContent>
            </Select>
        </label>
        <label class="grid gap-1 text-xs font-medium">
            Its title
            <Input
                :model-value="question.challenge?.title ?? ''"
                placeholder="The challenge's own"
                maxlength="120"
                data-test="question-robot-title"
                @update:model-value="setChallenge('title', String($event))"
            />
        </label>
        <label class="grid gap-1 text-xs font-medium">
            Seconds it has
            <NumberField
                :model-value="question.challenge?.seconds ?? null"
                label="Seconds"
                :min="5"
                :max="300"
                nullable
                placeholder="The challenge's own"
                unit="s"
                compact
                class="w-full"
                @update:model-value="setChallenge('seconds', $event)"
            />
        </label>
        <label
            v-if="(question.challenge?.from ?? 'stop') === 'stop'"
            class="grid gap-1 text-xs font-medium"
        >
            Stopped within
            <NumberField
                :model-value="question.challenge?.within ?? null"
                label="Within"
                :min="1"
                :max="50"
                nullable
                placeholder="5"
                unit="cm"
                compact
                class="w-full"
                data-test="question-robot-within"
                @update:model-value="setChallenge('within', $event)"
            />
        </label>
        <label class="grid gap-1 text-xs font-medium sm:col-span-2">
            Its task
            <textarea
                :value="question.challenge?.task ?? ''"
                rows="2"
                maxlength="1000"
                :class="textArea"
                placeholder="The challenge's own: what the robot is to do"
                @input="
                    setChallenge(
                        'task',
                        ($event.target as HTMLTextAreaElement).value,
                    )
                "
            />
        </label>
    </div>
</template>
