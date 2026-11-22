<script setup lang="ts">
import { Bot, Link2, X } from '@lucide/vue';
import { computed, defineAsyncComponent, ref, shallowRef, watch } from 'vue';
import Tip from '@/components/common/Tip.vue';
import { Button } from '@/components/ui/button';
import type { Item } from '@/features/boards/model/items';
import { boardOf, isBoard } from '@/features/circuits/boards';
import DesignPickerDialog from '@/features/designs/components/DesignPickerDialog.vue';
import type { Components } from '@/features/designs/engine/build';
import { designSource } from '@/features/designs/lib/designs';
import type { DesignChoice } from '@/features/designs/lib/designs';
import { robotLineOf, withRobotLine } from '../twin';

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

// The robot run -- the physics and three.js, megabytes -- fetched the first
// time it is shown, and kept after: hidden and shown again, it is as it was
const CircuitRobotPanel = defineAsyncComponent(
    () => import('./CircuitRobotPanel.vue'),
);
const everShown = ref(false);
watch(shown, (now) => {
    if (now) {
        everShown.value = true;
    }
});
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

        <CircuitRobotPanel
            v-if="everShown"
            :items="items"
            :editable="editable"
            :linked="linked"
            :shown="shown"
            :source="source"
            :title="title"
            :components="components"
            :problem="problem"
            @sketch="(id, text) => emit('sketch', id, text)"
            @close="shown = false"
        />

        <DesignPickerDialog
            v-if="editable"
            v-model:open="picking"
            heading="The robot this sketch drives"
            about="A design with joints and sensors. The sketch's servos and motors move it; its sensors feed the breadboard's."
            @pick="link"
        />
    </div>
</template>
