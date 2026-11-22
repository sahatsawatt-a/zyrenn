<script setup lang="ts">
import { Bot, X } from '@lucide/vue';
import { computed, onBeforeUnmount, watch } from 'vue';
import { Button } from '@/components/ui/button';
import type { Item } from '@/features/boards/model/items';
import { useCircuitTwin } from '@/features/circuits/twin';
import type { Components } from '@/features/designs/engine/build';
import { evaluateDesign } from '@/features/designs/lang/evaluate';
import { parseDesign } from '@/features/designs/lang/parse';
import TicketPick from '@/features/tickets/components/TicketPick.vue';
import RobotView from '../RobotView.vue';
import { jointsFromCircuit, pairsOf, withRobotLine } from '../twin';
import { useRobot } from '../useRobot';
import { WORLDS } from '../worlds';
import type { WorldKey } from '../worlds';

// A circuit's robot, run (#146): the design in the physics beside the
// breadboard, its joints moved by the sketch's servos and motors, its sensors
// feeding the breadboard's. CircuitRobot fetches this -- the physics, three.js
// -- the first time the robot is shown, and keeps it after, as it was.
const props = defineProps<{
    items: Item[];
    editable: boolean;
    // The Uno whose sketch names the robot, and what its line says
    linked: { uno: Item; ref: string; said: Record<string, string> } | null;
    shown: boolean;
    // The design, as CircuitRobot fetched it
    source: string;
    title: string;
    components: Components;
    problem: string;
}>();
const emit = defineEmits<{
    sketch: [id: string, text: string];
    close: [];
}>();

const read = computed(() => parseDesign(props.source));
const worked = computed(() => evaluateDesign(read.value));
const on = computed(() => props.shown && !!props.source);
const robot = useRobot(
    read,
    worked,
    computed(() => props.components),
    on,
);

// ---- paired with the circuit ----

const twin = useCircuitTwin(() => props.items);
const pairs = computed(() =>
    pairsOf(twin.parts.value, robot.rig.value, props.linked?.said ?? {}),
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
    const now = props.linked;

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
                    @click="emit('close')"
                >
                    <X />
                </Button>
            </div>
            <p v-if="problem" class="text-destructive p-3 text-xs" role="alert">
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
</template>
