<script setup lang="ts">
import { Play, RotateCcw, Square } from '@lucide/vue';
import {
    computed,
    defineAsyncComponent,
    onBeforeUnmount,
    ref,
    shallowRef,
    watch,
} from 'vue';
import { Button } from '@/components/ui/button';
import type { Bodies } from '../bodies';
import type { Challenge, Outcome } from '../challenge';
import { TICK, Trial } from '../challenge';
import type { Placed } from '../physics';
import type { Workspace } from '../program/types';
import type { Rig } from '../rig';
import RobotView from '../RobotView.vue';
import type { RobotShown } from '../RobotView.vue';
import { WORLDS } from '../worlds';

const ProgramBlocks = defineAsyncComponent(
    () => import('../program/components/ProgramBlocks.vue'),
);

// A robot challenge to try (#165): the task, the blocks it allows, and Run --
// the program played in the physics a tick at a time, judged as it goes, and
// what came of it said. The same ticks as the server's own run, so what is
// seen here is what is marked there.
const props = withDefaults(
    defineProps<{
        challenge: Challenge;
        /** Blocks to begin with: a try kept before, or the challenge's own. */
        blocks?: Workspace | null;
        editable?: boolean;
        /** A program that does it, to show (the examples page only). */
        answer?: (() => Workspace) | null;
    }>(),
    { blocks: null, editable: true, answer: null },
);
const emit = defineEmits<{
    change: [blocks: Workspace];
    tried: [outcome: Outcome, blocks: Workspace];
}>();

const blocks = ref<Workspace>(props.blocks ?? props.challenge.start ?? {});
const trial = shallowRef<Trial | null>(null);
const outcome = ref<Outcome | null>(null);
const running = ref(false);
const time = ref(0);
const preparing = ref(true);

// What the view draws: the trial's robot, where the physics has it
const rig = shallowRef<Rig | null>(null);
const bodies = shallowRef<Bodies | null>(null);
const placed = shallowRef<Map<string, Placed>>(new Map());
const things = shallowRef<Placed[]>([]);
const joints = ref<Record<string, number>>({});
const sensors = ref<Record<string, number>>({});
const world = computed(() => WORLDS[props.challenge.world]);
const shown = computed<RobotShown | null>(() =>
    rig.value
        ? {
              rig: computed(() => rig.value!),
              bodies,
              placed,
              things,
              rays: shallowRef([]),
              world,
              joints,
              sensors,
              reachTip: () => null,
          }
        : null,
);

const look = (on: Trial) => {
    placed.value = on.physics.placed();
    things.value = on.physics.things();
    joints.value = on.physics.joints();
    sensors.value = on.physics.sensors();
};

let frame = 0;
let last = 0;

const stop = () => {
    cancelAnimationFrame(frame);
    running.value = false;
};

/** A fresh world with the robot at its start, for this program. */
const make = async (program: Workspace | null) => {
    stop();
    trial.value?.dispose();
    const made = await Trial.make(props.challenge, program);
    trial.value = made;
    rig.value = made.rig;
    bodies.value = made.bodies;
    time.value = 0;
    look(made);

    return made;
};

const reset = async () => {
    preparing.value = true;
    outcome.value = null;

    try {
        await make(null);
    } finally {
        preparing.value = false;
    }
};

const run = async () => {
    const made = await make(blocks.value);
    outcome.value = made.outcome;

    if (made.outcome) {
        emit('tried', made.outcome, blocks.value);

        return;
    }

    running.value = true;
    last = 0;
    const step = (now: number) => {
        // As many ticks as the time since the last frame, a few at most: the same ticks whatever the screen
        const ticks = last
            ? Math.max(1, Math.min(4, Math.round((now - last) / 1000 / TICK)))
            : 1;
        last = now;

        for (let i = 0; i < ticks && !made.outcome; i++) {
            made.tick();
        }

        time.value = made.time;
        look(made);

        if (made.outcome) {
            outcome.value = made.outcome;
            running.value = false;
            emit('tried', made.outcome, blocks.value);

            return;
        }

        frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
};

const showAnswer = () => {
    if (props.answer) {
        stop();
        blocks.value = props.answer();
        outcome.value = null;
    }
};

const changed = (next: Workspace) => {
    blocks.value = next;
    emit('change', next);
};

watch(() => props.challenge, reset, { immediate: true });

onBeforeUnmount(() => {
    stop();
    trial.value?.dispose();
});

const current = computed(() =>
    running.value ? (trial.value?.runner?.current ?? null) : null,
);
</script>

<template>
    <!-- Side by side only where there is room for both: an exercise or a
         note gives it far less than the screen, and the program then shows
         whole above the robot -->
    <div class="@container min-h-0">
        <div
            class="grid min-h-0 gap-3 @4xl:grid-cols-2"
            data-test="robot-challenge"
        >
            <div class="flex min-h-0 flex-col gap-2">
                <div class="flex items-start gap-2">
                    <p class="min-w-0 flex-1 text-sm">{{ challenge.task }}</p>
                    <Button
                        v-if="answer"
                        size="sm"
                        variant="ghost"
                        class="shrink-0"
                        :disabled="running"
                        data-test="challenge-answer"
                        @click="showAnswer"
                    >
                        Show an answer
                    </Button>
                </div>
                <ProgramBlocks
                    v-if="rig"
                    :blocks="blocks"
                    :rig="rig"
                    :editable="editable && !running"
                    :running="current"
                    :allowed="challenge.blocks"
                    @change="changed"
                />
            </div>

            <div class="flex min-h-[320px] flex-col gap-2">
                <div class="flex flex-wrap items-center gap-2">
                    <Button
                        v-if="!running"
                        size="sm"
                        :disabled="preparing"
                        data-test="challenge-run"
                        @click="run"
                    >
                        <Play /> Run
                    </Button>
                    <Button
                        v-else
                        size="sm"
                        variant="outline"
                        data-test="challenge-stop"
                        @click="stop"
                    >
                        <Square /> Stop
                    </Button>
                    <Button
                        size="sm"
                        variant="ghost"
                        :disabled="running"
                        aria-label="Back to the start"
                        @click="reset"
                    >
                        <RotateCcw />
                    </Button>
                    <span
                        class="text-muted-foreground ml-auto text-xs tabular-nums"
                        data-test="challenge-time"
                        >{{ time.toFixed(1) }} s of
                        {{ challenge.seconds }} s</span
                    >
                </div>

                <p
                    v-if="outcome"
                    class="rounded-md border px-2.5 py-1.5 text-sm"
                    :class="
                        outcome.passed
                            ? 'border-emerald-500/40 bg-emerald-500/5 text-emerald-800 dark:text-emerald-300'
                            : 'border-amber-500/40 bg-amber-500/5 text-amber-800 dark:text-amber-300'
                    "
                    :data-passed="outcome.passed"
                    data-test="challenge-outcome"
                >
                    <b>{{ outcome.passed ? 'Passed.' : 'Not yet.' }}</b>
                    {{ outcome.story }}
                    <span class="text-muted-foreground tabular-nums">
                        ({{ Math.round(outcome.score * 100) }}% of the
                        marks)</span
                    >
                </p>

                <RobotView
                    v-if="shown"
                    class="min-h-[280px] flex-1 rounded-md border"
                    :robot="shown"
                />
            </div>
        </div>
    </div>
</template>
