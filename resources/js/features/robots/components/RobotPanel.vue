<script setup lang="ts">
import { Link } from '@inertiajs/vue3';
import { RotateCcw } from '@lucide/vue';
import { computed, ref } from 'vue';
import FoldSection from '@/components/common/FoldSection.vue';
import Tip from '@/components/common/Tip.vue';
import { Button } from '@/components/ui/button';
import TicketPick from '@/features/tickets/components/TicketPick.vue';
import type { Worked } from '@/features/designs/lang/evaluate';
import { parseDesign } from '@/features/designs/lang/parse';
import { undriven } from '@/features/designs/lang/robotDrives';
import {
    setBase,
    setRobotLine,
    writeJoint,
} from '@/features/designs/lang/robotEdit';
import RobotProgram from '@/features/robots/program/components/RobotProgram.vue';
import { robots_demo as examples } from '@/routes';
import type { Robot, RobotMode } from '../useRobot';
import { WORLDS } from '../worlds';
import type { WorldKey } from '../worlds';
import RobotAdd from './RobotAdd.vue';
import RobotDrive from './RobotDrive.vue';
import RobotHands from './RobotHands.vue';
import RobotJointEdit from './RobotJointEdit.vue';
import RobotJoints from './RobotJoints.vue';
import RobotMoves from './RobotMoves.vue';
import RobotSensors from './RobotSensors.vue';
import RobotTarget from './RobotTarget.vue';
import RobotTip from './RobotTip.vue';

// A design tried as a robot (#144, #145), beside its 3D: posed by its joints
// alone or run in the physics, in a world picked; its joints set by sliders,
// a car driven by keys, its moves played and keyed; what its sensors read.
// Joints and sensors can be added here; everything lands in its text.
const props = defineProps<{
    robot: Robot;
    worked: Worked;
    source: string;
    units: string;
    editable: boolean;
}>();
const emit = defineEmits<{ write: [source: string] }>();

const MODES: { value: RobotMode; label: string; tip: string }[] = [
    {
        value: 'physics',
        label: 'Physics',
        tip: 'Gravity, motors no stronger than they are, a floor and walls',
    },
    {
        value: 'pose',
        label: 'Pose',
        tip: 'Only the joints, nothing to push against',
    },
];
const WORLD_OPTIONS = Object.values(WORLDS).map((world) => ({
    value: world.key,
    label: world.label,
}));

const hasWheels = computed(() =>
    props.robot.rig.value.joints.some((joint) => joint.kind === 'wheel'),
);
const base = computed(() => props.robot.rig.value.base);
const BASES = [
    { value: 'fixed', label: 'Bolted down (an arm)' },
    { value: 'free', label: 'Free to roll (a car)' },
];

// What only moves on the screen (#166): a joint nothing real moves
const read = computed(() => parseDesign(props.source));
const loose = computed(() =>
    undriven(read.value).map((warning) => ({
        ...warning,
        joint: read.value.robot.joints.find(
            (joint) => joint.line === warning.line,
        ),
    })),
);
/** A joint said to be moved by hand: "motor none", so nothing is missing. */
const byHand = (name: string) => {
    const joint = read.value.robot.joints.find((each) => each.name === name);

    if (joint) {
        emit(
            'write',
            setRobotLine(
                props.source,
                name,
                writeJoint({ ...joint, motor: 'none' }),
            ),
        );
    }
};

const jointsOpen = ref(true);
const movesOpen = ref(true);
const sensorsOpen = ref(true);
const addOpen = ref(false);
const targetOpen = ref(false);
const tipOpen = ref(true);
const handsOpen = ref(false);
const moves = ref<InstanceType<typeof RobotMoves> | null>(null);
// An arm, or one that could be: a joint that isn't a wheel
const armLike = computed(() =>
    props.robot.rig.value.joints.some((joint) => joint.kind !== 'wheel'),
);
const keyTip = () => {
    movesOpen.value = true;
    moves.value?.keyNow();
};
</script>

<template>
    <div class="space-y-3" data-test="robot-panel">
        <div class="flex flex-wrap items-center gap-1.5">
            <div
                class="bg-muted flex rounded-md p-0.5"
                role="radiogroup"
                aria-label="How it moves"
            >
                <Tip v-for="each in MODES" :key="each.value" :text="each.tip">
                    <button
                        type="button"
                        role="radio"
                        class="rounded px-2.5 py-1 text-xs"
                        :class="
                            robot.mode.value === each.value
                                ? 'bg-background shadow-sm'
                                : 'text-muted-foreground'
                        "
                        :aria-checked="robot.mode.value === each.value"
                        :data-test="`robot-mode-${each.value}`"
                        @click="robot.mode.value = each.value"
                    >
                        {{ each.label }}
                    </button>
                </Tip>
            </div>
            <TicketPick
                v-if="robot.mode.value === 'physics'"
                :model-value="robot.worldKey.value"
                compact
                label="World"
                :options="WORLD_OPTIONS"
                data-test="robot-world"
                @update:model-value="robot.worldKey.value = $event as WorldKey"
            />
            <Tip text="Back where it started">
                <Button
                    variant="ghost"
                    size="icon-sm"
                    class="ml-auto"
                    aria-label="Start again"
                    data-test="robot-reset"
                    @click="robot.reset()"
                >
                    <RotateCcw />
                </Button>
            </Tip>
        </div>
        <p
            v-if="robot.problem.value"
            class="text-destructive text-xs"
            role="alert"
        >
            {{ robot.problem.value }}
        </p>

        <ul
            v-if="loose.length"
            class="space-y-1.5 rounded-md border border-amber-500/40 bg-amber-500/5 p-2 text-xs"
            data-test="robot-undriven"
        >
            <li
                v-for="warning in loose"
                :key="warning.line"
                class="flex items-start gap-2"
            >
                <span
                    class="min-w-0 flex-1 text-amber-800 dark:text-amber-300"
                    >{{ warning.message }}</span
                >
                <Button
                    v-if="editable && warning.joint"
                    size="sm"
                    variant="ghost"
                    class="h-6 shrink-0 px-2 text-xs"
                    :data-test="`robot-by-hand-${warning.joint.name}`"
                    @click="byHand(warning.joint.name)"
                >
                    Moved by hand
                </Button>
            </li>
        </ul>

        <RobotDrive v-if="hasWheels" :robot="robot" />

        <FoldSection
            v-model:open="jointsOpen"
            title="Joints"
            :hint="`${robot.rig.value.joints.length}`"
        >
            <RobotJoints :robot="robot" :units="units" />
            <RobotJointEdit
                v-if="editable"
                class="mt-2"
                :source="source"
                :units="units"
                @write="emit('write', $event)"
            />
        </FoldSection>

        <FoldSection
            v-if="robot.rig.value.tips.length || (editable && armLike)"
            v-model:open="tipOpen"
            title="Tip"
            :hint="
                robot.rig.value.tips.length
                    ? 'type or drag where it goes'
                    : 'move the arm by its end'
            "
        >
            <RobotTip
                :robot="robot"
                :source="source"
                :units="units"
                :editable="editable"
                @write="emit('write', $event)"
                @key="keyTip"
            />
        </FoldSection>

        <FoldSection
            v-if="robot.rig.value.tips.length"
            v-model:open="handsOpen"
            title="Drive by hand"
            hint="the camera follows your hand; a pinch grips"
        >
            <RobotHands
                v-if="handsOpen"
                :robot="robot"
                :source="source"
                :units="units"
                :editable="editable"
                @write="emit('write', $event)"
            />
        </FoldSection>

        <FoldSection
            v-if="robot.rig.value.moves.length || editable"
            v-model:open="movesOpen"
            title="Moves"
            :hint="`${robot.rig.value.moves.length} · keys in time`"
        >
            <RobotMoves
                ref="moves"
                :robot="robot"
                :source="source"
                :editable="editable"
                @write="emit('write', $event)"
            />
        </FoldSection>

        <FoldSection
            v-if="robot.rig.value.sensors.length"
            v-model:open="sensorsOpen"
            title="Sensors"
            :hint="`${robot.rig.value.sensors.length}`"
        >
            <RobotSensors :robot="robot" />
        </FoldSection>

        <RobotProgram :robot="robot" :editable="editable" />

        <FoldSection
            v-model:open="targetOpen"
            title="Drive the real one"
            hint="a thing over MQTT, or a board on USB"
        >
            <RobotTarget :robot="robot" />
        </FoldSection>

        <slot />

        <FoldSection
            v-if="editable"
            v-model:open="addOpen"
            title="Make it move"
            hint="joints, sensors, bolted or free"
        >
            <div class="space-y-3">
                <TicketPick
                    :model-value="base"
                    compact
                    label="Its base"
                    :options="BASES"
                    data-test="robot-base"
                    @update:model-value="
                        emit(
                            'write',
                            setBase(source, $event as 'fixed' | 'free'),
                        )
                    "
                />
                <RobotAdd
                    :robot="robot"
                    :worked="worked"
                    :source="source"
                    @write="emit('write', $event)"
                />
            </div>
        </FoldSection>

        <p class="text-muted-foreground text-xs">
            Not sure where to start?
            <Link :href="examples()" class="underline">See the examples</Link>:
            an arm, a car, a line follower.
        </p>
    </div>
</template>
