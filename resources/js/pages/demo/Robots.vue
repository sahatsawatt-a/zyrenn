<script setup lang="ts">
import { Head, Link } from '@inertiajs/vue3';
import {
    Bot,
    Boxes,
    Car,
    CircuitBoard,
    Cog,
    Hand,
    PawPrint,
    Radar,
    RadioTower,
    Route,
    Scale,
    Trophy,
} from '@lucide/vue';
import { computed, ref } from 'vue';
import SegmentTabs from '@/components/common/SegmentTabs.vue';
import { AUTOPILOTS } from '@/features/robots/autopilots';
import { ANSWERS } from '@/features/robots/answers';
import { CHALLENGES } from '@/features/robots/challenges';
import ChallengeView from '@/features/robots/components/ChallengeView.vue';
import RobotExample from '@/features/robots/components/RobotExample.vue';
import { SAMPLES } from '@/features/robots/samples';
import type { WorldKey } from '@/features/robots/worlds';
import { index as circuitsIndex } from '@/routes/circuits';
import { index as thingsIndex } from '@/routes/things';

// Robots, to try (#144-#148): a sample arm and a car, live in physics; the car
// following a line and keeping off walls by a small program; robots that do
// a job (#154) -- pick a block up, walk, balance, sort; then how a circuit's
// sketch drives one and how a real board joins in. Nothing here is kept
// until "Make it yours".

const sample = (key: string) =>
    SAMPLES.find((each) => each.key === key)!.source;
const pilot = (key: string) => AUTOPILOTS.find((each) => each.key === key);

type Example = {
    key: string;
    label: string;
    icon: typeof Bot;
    title: string;
    about: string;
    source?: string;
    world?: WorldKey;
    pilot?: (typeof AUTOPILOTS)[number];
    looping?: boolean;
    pushable?: boolean;
};

const EXAMPLES: Example[] = [
    {
        key: 'arm',
        label: 'Arm',
        icon: Bot,
        title: 'Robot arm',
        about: 'Two servos: drag the sliders, or play "wave". In physics a servo is only as strong as its rating.',
        source: sample('arm'),
        world: 'floor',
    },
    {
        key: 'car',
        label: 'Car',
        icon: Car,
        title: 'Two-wheel car',
        about: 'Drive it with W A S D or the pad. Its sonar ray is drawn in red; walls stop it.',
        source: sample('car'),
        world: 'obstacles',
    },
    {
        key: 'line',
        label: 'Line follower',
        icon: Route,
        title: 'Line-following car',
        about: 'The same car on a taped oval: its two IR sensors steer it round.',
        source: sample('car'),
        world: 'track',
        pilot: pilot('line'),
    },
    {
        key: 'avoid',
        label: 'Avoider',
        icon: Radar,
        title: 'Car that keeps off walls',
        about: 'Ahead until the HC-SR04 sees something within 30 cm, then it turns away.',
        source: sample('car'),
        world: 'obstacles',
        pilot: pilot('avoid'),
    },
    {
        key: 'real_arm',
        label: 'Real arm',
        icon: Cog,
        title: 'SCARA arm from real parts',
        about: 'An MG996R turns the shoulder and an SG90 the elbow, both from the Parts library, at their real torque and speed. Play "draw".',
        source: sample('real_arm'),
        world: 'floor',
    },
    {
        key: 'real_car',
        label: 'Real car',
        icon: Cog,
        title: 'Robot car from real parts',
        about: 'Two TT motors and their wheels, a ball caster, an Uno on brass standoffs, four AA cells and an HC-SR04: following the line by itself.',
        source: sample('real_car'),
        world: 'track',
        pilot: pilot('line'),
    },
    {
        key: 'gripper',
        label: 'Gripper',
        icon: Hand,
        title: 'Pick-and-place arm',
        about: 'Play "stack": its hand turns square to the red block, two fingers close on it and hold it by their grip alone, and it sets it down on the blue one. Reset puts the blocks back.',
        source: sample('gripper'),
        world: 'blocks',
    },
    {
        key: 'walker',
        label: 'Walker',
        icon: PawPrint,
        title: 'Four-legged walker',
        about: 'Eight SG90s, a hip and a knee for each leg. Play "walk" (it loops): a trot, a diagonal pair of legs stepping while the other pair pushes back.',
        source: sample('walker'),
        world: 'floor',
        looping: true,
    },
    {
        key: 'balancer',
        label: 'Balancer',
        icon: Scale,
        title: 'Self-balancing robot',
        about: 'Switch its program off and it falls. On, a PID on the tilt drives the wheels under the lean; push it and it catches itself.',
        source: sample('balancer'),
        world: 'floor',
        pilot: pilot('balance'),
        pushable: true,
    },
    {
        key: 'conveyor',
        label: 'Sorter',
        icon: Boxes,
        title: 'Conveyor and sorter',
        about: 'The rollers carry blocks under a distance sensor: a tall one stops the line and the pusher shoves it off; a short one rides off the end.',
        source: sample('conveyor'),
        world: 'sorting',
        pilot: pilot('sort'),
    },
    {
        key: 'challenges',
        label: 'Challenges',
        icon: Trophy,
        title: 'Robot challenges',
        about: 'A task, the blocks you may use, and Run: the physics says whether it was done, and how far it got.',
    },
    {
        key: 'twin',
        label: 'Its sketch',
        icon: CircuitBoard,
        title: 'Driven by its Arduino sketch',
        about: '',
    },
    {
        key: 'real',
        label: 'The real one',
        icon: RadioTower,
        title: 'The real robot',
        about: '',
    },
];

const chosen = ref('arm');
const challengeKey = ref(CHALLENGES[0].key);
const challenge = computed(() =>
    CHALLENGES.find((each) => each.key === challengeKey.value)!,
);
const CHALLENGE_TABS = CHALLENGES.map((each) => ({
    value: each.key,
    label: each.title,
}));
const example = computed(() =>
    EXAMPLES.find((each) => each.key === chosen.value)!,
);
const TABS = EXAMPLES.map((each) => ({
    value: each.key,
    label: each.label,
    icon: each.icon,
}));
</script>

<template>
    <Head title="Robots: examples" />

    <div
        class="flex h-[calc(100svh-4rem)] flex-col overflow-hidden"
        data-test="robots-examples"
    >
        <div class="space-y-2 border-b p-3">
            <div class="flex flex-wrap items-center gap-2">
                <h1 class="text-lg font-semibold">Robots</h1>
                <SegmentTabs v-model="chosen" label="Example" :options="TABS" />
            </div>
            <p
                class="text-muted-foreground text-sm"
                :data-test="`robots-example-${chosen}`"
            >
                <span class="text-foreground font-medium"
                    >{{ example.title }}.</span
                >
                {{ example.about }}
            </p>
        </div>

        <RobotExample
            v-if="example.source"
            :key="example.key"
            :title="example.title"
            :source="example.source"
            :world="example.world ?? 'floor'"
            :pilot="example.pilot"
            :looping="example.looping"
            :pushable="example.pushable"
        />

        <div
            v-else-if="example.key === 'challenges'"
            class="min-h-0 flex-1 space-y-3 overflow-y-auto p-3"
        >
            <SegmentTabs
                v-model="challengeKey"
                label="Challenge"
                :options="CHALLENGE_TABS"
            />
            <ChallengeView
                :key="challenge.key"
                :challenge="challenge"
                :answer="ANSWERS[challenge.key]"
            />
        </div>

        <div
            v-else-if="example.key === 'twin'"
            class="max-w-2xl space-y-3 overflow-y-auto p-4 text-sm"
        >
            <p>
                Test the real code before you flash it. Wire the robot's parts
                on a breadboard in
                <Link :href="circuitsIndex()" class="underline">Circuits</Link>
                (an Uno, a motor driver for each wheel, an HC-SR04), and put one
                line at the top of the Uno's sketch:
            </p>
            <pre class="bg-muted rounded p-2 font-mono text-xs">
// robot: &lt;the design's ref&gt;</pre>
            <ol class="list-decimal space-y-1 pl-5">
                <li>
                    Press <b>Drive a robot</b> under the Uno and pick the
                    design, or write the line yourself.
                </li>
                <li>
                    <b>Show the robot</b> opens it in physics beside the
                    breadboard. Servos pair with hinges, motors with wheels
                    (left first) and sensors with sensors of their kind; pick
                    another under each part.
                </li>
                <li>
                    Run the sketch. Its pins drive the robot, and the HC-SR04,
                    IR line and light sensors on the breadboard read what the
                    robot sees.
                </li>
                <li>
                    When it works, <b>Upload to a real Uno</b> flashes the same
                    sketch over USB (Chrome or Edge).
                </li>
            </ol>
        </div>

        <div v-else class="max-w-2xl space-y-3 overflow-y-auto p-4 text-sm">
            <p>
                A board on Wi-Fi (an ESP32) joins as a
                <Link :href="thingsIndex()" class="underline">Thing</Link>: make
                one, copy its starter sketch onto the board, and it talks to
                this app's own MQTT broker.
            </p>
            <ol class="list-decimal space-y-1 pl-5">
                <li>
                    In a robot's panel, open <b>Drive the real one</b> and pick
                    the thing (or a board on USB). The sliders, keys and moves
                    now drive the real robot as well as the 3D.
                </li>
                <li>
                    Switch on <b>Follow it</b> and the 3D shows where the real
                    one says its joints are.
                </li>
                <li>
                    In Workflows, <b>A thing says something</b> starts a
                    workflow from its readings, and <b>Tell a thing</b> sends it
                    a command.
                </li>
            </ol>
        </div>
    </div>
</template>
