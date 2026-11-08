<script setup lang="ts">
import { router } from '@inertiajs/vue3';
import { Copy, Hand, Zap } from '@lucide/vue';
import { computed, ref, shallowRef, watch } from 'vue';
import Tip from '@/components/common/Tip.vue';
import { Button } from '@/components/ui/button';
import { Switch } from '@/components/ui/switch';
import type { Components } from '@/features/designs/engine/build';
import { evaluateDesign } from '@/features/designs/lang/evaluate';
import { parseDesign } from '@/features/designs/lang/parse';
import { owned } from '@/lib/projects';
import { store as projectStore } from '@/routes/projects/designs';
import { store } from '@/routes/designs';
import type { Autopilot } from '../autopilots';
import { MOST_FRAME } from '../physics';
import RobotView from '../RobotView.vue';
import { useRobot } from '../useRobot';
import type { WorldKey } from '../worlds';
import RobotPanel from './RobotPanel.vue';

// One example on the robots page: a sample robot live in physics, with its
// panel, and -- for one with a program -- the program switched on, beside
// the Arduino code that does the same; one that stands on its own can be
// pushed (#154). Played with here, nothing is kept; "Make it yours" saves a
// copy to the person's Designs.
const props = defineProps<{
    title: string;
    source: string;
    world: WorldKey;
    pilot?: Autopilot;
    /** Its moves played round and round from the start, as a gait is. */
    looping?: boolean;
    /** A button to shove it with. */
    pushable?: boolean;
}>();

const source = ref(props.source);
const read = computed(() => parseDesign(source.value));
const worked = computed(() => evaluateDesign(read.value));
const components = shallowRef<Components>({});
const robot = useRobot(read, worked, components, ref(true));
robot.worldKey.value = props.world;

robot.looping.value = !!props.looping;

// The program, from its start each time it is switched on, run once a frame
// on what the robot reads, told how long since it last ran
const pilotOn = ref(!!props.pilot);
let step = props.pilot?.start();
let last = 0;
watch(robot.sensors, (now) => {
    const at = performance.now();
    const dt = last ? Math.min((at - last) / 1000, MOST_FRAME) : 1 / 60;
    last = at;

    if (pilotOn.value && step && robot.mode.value === 'physics') {
        robot.setJoints(step(now, dt));
    }
});
watch(pilotOn, (on) => {
    step = props.pilot?.start();

    if (!on && props.pilot) {
        robot.setJoints(props.pilot.stop);
    }
});

const making = ref(false);
const keep = () => {
    making.value = true;
    router.post(
        owned(store, projectStore).url(),
        { title: props.title, source: source.value },
        { onFinish: () => (making.value = false) },
    );
};
</script>

<template>
    <div
        class="flex min-h-0 flex-1 flex-col md:grid md:grid-cols-[minmax(280px,360px)_1fr] md:grid-rows-[minmax(0,1fr)]"
    >
        <div
            class="relative h-[46svh] shrink-0 border-b md:order-2 md:h-auto md:border-b-0 md:border-l"
        >
            <RobotView
                class="h-full"
                :robot="robot"
                :color="read.settings.color"
            />
        </div>
        <div class="min-h-0 flex-1 space-y-3 overflow-y-auto p-3 md:order-1">
            <div
                v-if="pilot"
                class="space-y-2 rounded-md border p-2"
                data-test="robot-example-pilot"
            >
                <label class="flex items-center gap-2 text-sm font-medium">
                    <Zap class="size-4" />
                    <span class="flex-1">{{ pilot.title }}</span>
                    <Switch v-model="pilotOn" :aria-label="pilot.title" />
                </label>
                <p class="text-muted-foreground text-xs">{{ pilot.about }}</p>
                <pre
                    class="bg-muted overflow-x-auto rounded p-2 font-mono text-[11px] leading-snug"
                    >{{ pilot.sketch }}</pre>
            </div>
            <Button
                v-if="pushable"
                variant="outline"
                size="sm"
                class="gap-1.5"
                data-test="robot-example-push"
                :disabled="robot.mode.value !== 'physics'"
                @click="robot.push(0.4)"
            >
                <Hand class="size-4" /> Push it
            </Button>
            <RobotPanel
                :robot="robot"
                :worked="worked"
                :source="source"
                :units="read.settings.units"
                :editable="true"
                @write="source = $event"
            />
            <div class="flex items-center gap-2 border-t pt-3">
                <Tip text="A copy in your Designs, to change and keep">
                    <Button
                        size="sm"
                        class="gap-1.5"
                        :disabled="making"
                        data-test="robot-example-keep"
                        @click="keep"
                    >
                        <Copy class="size-4" /> Make it yours
                    </Button>
                </Tip>
                <span class="text-muted-foreground text-xs"
                    >Changes here aren’t kept.</span
                >
            </div>
        </div>
    </div>
</template>
