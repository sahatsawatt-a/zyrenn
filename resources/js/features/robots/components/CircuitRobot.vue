<script setup lang="ts">
import { Bot, Link2, X } from '@lucide/vue';
import { computed, onBeforeUnmount, ref, shallowRef, watch } from 'vue';
import Tip from '@/components/common/Tip.vue';
import { Button } from '@/components/ui/button';
import type { Item } from '@/features/boards/model/items';
import { boardOf, isBoard } from '@/features/circuits/boards';
import { useCircuitTwin } from '@/features/circuits/twin';
import DesignPickerDialog from '@/features/designs/components/DesignPickerDialog.vue';
import type { Components } from '@/features/designs/engine/build';
import { evaluateDesign } from '@/features/designs/lang/evaluate';
import { parseDesign } from '@/features/designs/lang/parse';
import { designSource } from '@/features/designs/lib/designs';
import type { DesignChoice } from '@/features/designs/lib/designs';
import TicketPick from '@/features/tickets/components/TicketPick.vue';
import RobotView from '../RobotView.vue';
import {
    jointsFromCircuit,
    pairsOf,
    robotLineOf,
    withRobotLine,
} from '../twin';
import { useRobot } from '../useRobot';
import { WORLDS } from '../worlds';
import type { WorldKey } from '../worlds';

// A circuit's robot (#146): the design its sketch drives, named in the
// sketch's own text ("// robot: <ref>"), shown in the physics beside the
// breadboard. While the sketch runs, each servo and motor moves its joint;
// each sensor on the breadboard reads what the robot's sensor of that kind
// sees -- an HC-SR04 the distance to the wall, a line sensor the tape.
const props = defineProps<{ items: Item[]; editable: boolean }>();
const emit = defineEmits<{ sketch: [id: string, text: string] }>();

// The boards a sketch runs on
const unos = computed(() =>
    props.items.filter(
        (item) => isBoard(item.symbol) && boardOf(item.symbol).sketch,
    ),
);
/** The Uno whose sketch names a robot, and what it says. */
const linked = computed(() => {
    for (const uno of unos.value) {
        const line = robotLineOf(uno.notes ?? '');

        if (line) {
            return { uno, ...line };
        }
    }

    return null;
});

const picking = ref(false);
const shown = ref(false);
const link = (design: DesignChoice) => {
    const uno = unos.value[0];

    if (uno) {
        emit(
            'sketch',
            uno.id,
            withRobotLine(uno.notes ?? '', { ref: design.ref_id, said: {} }),
        );
        shown.value = true;
    }
};
const unlink = () => {
    if (linked.value) {
        emit(
            'sketch',
            linked.value.uno.id,
            withRobotLine(linked.value.uno.notes ?? '', null),
        );
        shown.value = false;
    }
};

// ---- the design, loaded and tried ----

const source = ref('');
const title = ref('');
const components = shallowRef<Components>({});
const problem = ref('');

watch(
    () => linked.value?.ref,
    async (ref) => {
        source.value = '';
        problem.value = '';

        if (!ref) {
            return;
        }

        try {
            const design = await designSource(ref);
            source.value = design.source;
            title.value = design.title;
            components.value = design.components;
        } catch (error) {
            problem.value = (error as Error).message;
        }
    },
    { immediate: true },
);

const read = computed(() => parseDesign(source.value));
const worked = computed(() => evaluateDesign(read.value));
const on = computed(() => shown.value && !!source.value);
const robot = useRobot(read, worked, components, on);

// ---- paired with the circuit ----

const twin = useCircuitTwin(() => props.items);
const pairs = computed(() =>
    pairsOf(twin.parts.value, robot.rig.value, linked.value?.said ?? {}),
);

const stopFrames = twin.onFrame((actuators) => {
    if (on.value) {
        robot.setJoints(
            jointsFromCircuit(pairs.value, actuators, robot.rig.value),
        );
    }
});

// What the robot senses, fed to the breadboard's sensors
watch(robot.sensors, (now) => {
    if (!on.value) {
        return;
    }

    for (const pair of pairs.value) {
        const value = pair.to ? now[pair.to] : undefined;

        if (value === undefined) {
            continue;
        }

        if (pair.kind === 'distance') {
            const sensor = robot.rig.value.sensors.find(
                (each) => each.name === pair.to,
            );
            twin.setWorld(pair.id, {
                distance: value >= (sensor?.to ?? 400) ? null : value,
            });
        } else if (pair.kind === 'line') {
            twin.setWorld(pair.id, { line: value });
        } else if (pair.kind === 'light') {
            twin.setWorld(pair.id, { light: value });
        }
    }
});

// Shut, the breadboard's sensors are their own again
watch(on, (now) => !now && twin.clearWorld());
onBeforeUnmount(() => {
    stopFrames();
    twin.clearWorld();
});

/** A part paired with another joint or sensor, written into the sketch's robot line. */
/** A pick that pairs a part by itself: a Select item can't be empty. */
const AUTO = '-auto-';

const pairWith = (part: string, to: string) => {
    const now = linked.value;

    if (!now) {
        return;
    }

    const said = { ...now.said };

    if (to && to !== AUTO) {
        said[part] = to;
    } else {
        delete said[part];
    }

    emit(
        'sketch',
        now.uno.id,
        withRobotLine(now.uno.notes ?? '', { ref: now.ref, said }),
    );
};
const choicesFor = (kind: string) => [
    { value: AUTO, label: 'Paired by itself' },
    ...(kind === 'servo' || kind === 'motor'
        ? robot.rig.value.joints.map((joint) => ({
              value: joint.name,
              label: joint.name,
          }))
        : robot.rig.value.sensors.map((sensor) => ({
              value: sensor.name,
              label: sensor.name,
          }))),
];

const WORLD_OPTIONS = Object.values(WORLDS).map((world) => ({
    value: world.key,
    label: world.label,
}));
</script>

<template>
    <div v-if="unos.length" class="space-y-2" data-test="circuit-robot">
        <div class="flex items-center gap-1.5">
            <Button
                v-if="linked"
                variant="outline"
                size="sm"
                class="gap-1.5"
                :aria-pressed="shown"
                data-test="circuit-robot-show"
                @click="shown = !shown"
            >
                <Bot class="size-4" /> {{ shown ? 'Hide' : 'Show' }} the robot
            </Button>
            <Tip
                v-else-if="editable"
                text="A robot design this sketch drives, run in physics beside the breadboard"
            >
                <Button
                    variant="outline"
                    size="sm"
                    class="gap-1.5"
                    data-test="circuit-robot-link"
                    @click="picking = true"
                >
                    <Link2 class="size-4" /> Drive a robot
                </Button>
            </Tip>
            <Tip v-if="linked && editable" text="Stop driving this robot">
                <Button
                    variant="ghost"
                    size="icon-sm"
                    aria-label="Unlink the robot"
                    @click="unlink"
                >
                    <X />
                </Button>
            </Tip>
        </div>

        <Teleport to="body">
            <div
                v-if="shown && linked"
                class="bg-background fixed inset-x-2 bottom-2 z-40 flex h-[60svh] flex-col overflow-hidden rounded-xl border shadow-xl md:inset-x-auto md:right-3 md:bottom-16 md:h-[30rem] md:w-[26rem]"
                role="dialog"
                :aria-label="`${title || 'The robot'}, driven by the sketch`"
                data-test="circuit-robot-panel"
            >
                <div class="flex items-center gap-2 border-b px-3 py-2">
                    <Bot class="size-4" />
                    <span class="min-w-0 flex-1 truncate text-sm font-medium">{{
                        title || 'Robot'
                    }}</span>
                    <TicketPick
                        :model-value="robot.worldKey.value"
                        compact
                        label="World"
                        :options="WORLD_OPTIONS"
                        @update:model-value="
                            robot.worldKey.value = $event as WorldKey
                        "
                    />
                    <Button
                        variant="ghost"
                        size="icon-sm"
                        aria-label="Close"
                        @click="shown = false"
                    >
                        <X />
                    </Button>
                </div>
                <p
                    v-if="problem"
                    class="text-destructive p-3 text-xs"
                    role="alert"
                >
                    {{ problem }}
                </p>
                <RobotView
                    v-else
                    class="min-h-0 flex-1"
                    :robot="robot"
                    :color="read.settings.color"
                />
                <div
                    class="max-h-[40%] space-y-1 overflow-y-auto border-t p-2 text-xs"
                >
                    <p class="text-muted-foreground">
                        {{
                            twin.running.value
                                ? 'The sketch is running: it moves the robot.'
                                : 'Run the sketch to drive it.'
                        }}
                    </p>
                    <div
                        v-for="pair in pairs"
                        :key="pair.id"
                        class="flex items-center gap-2"
                        :data-test="`circuit-robot-pair-${pair.name}`"
                    >
                        <span class="w-14 font-medium">{{ pair.name }}</span>
                        <span class="text-muted-foreground w-16">{{
                            pair.kind
                        }}</span>
                        <TicketPick
                            v-if="editable"
                            :model-value="
                                pair.by === 'said' ? (pair.to ?? AUTO) : AUTO
                            "
                            compact
                            :label="`${pair.name} goes with`"
                            :placeholder="pair.to ?? 'nothing'"
                            :options="choicesFor(pair.kind)"
                            @update:model-value="pairWith(pair.name, $event)"
                        />
                        <span class="ml-auto tabular-nums"
                            >→ {{ pair.to ?? '–' }}</span
                        >
                    </div>
                </div>
            </div>
        </Teleport>

        <DesignPickerDialog
            v-if="editable"
            v-model:open="picking"
            heading="The robot this sketch drives"
            about="A design with joints and sensors. The sketch's servos and motors move it; its sensors feed the breadboard's."
            @pick="link"
        />
    </div>
</template>
