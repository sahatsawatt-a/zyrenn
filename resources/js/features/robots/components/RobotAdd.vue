<script setup lang="ts">
import { Plus } from '@lucide/vue';
import { computed, ref } from 'vue';
import NumberField from '@/components/common/NumberField.vue';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import TicketPick from '@/features/tickets/components/TicketPick.vue';
import type { Worked } from '@/features/designs/lang/evaluate';
import { freeName } from '@/features/designs/lang/edit';
import type { JointKind, SensorKind } from '@/features/designs/lang/robot';
import { JOINTS, SENSORS } from '@/features/designs/lang/robot';
import {
    setRobotLine,
    writeJoint,
    writeSensor,
} from '@/features/designs/lang/robotEdit';
import type { Robot } from '../useRobot';

// A joint or a sensor made without writing it: the parts a joint carries
// ticked, its point where the first of them stands, its kind and axis
// picked. Written into the text as its line, to change there after.
const props = defineProps<{
    robot: Robot;
    worked: Worked;
    source: string;
}>();
const emit = defineEmits<{ write: [source: string] }>();

const what = ref<'joint' | 'sensor' | null>(null);
const kind = ref<string>('hinge');
const axis = ref('y');
const chosen = ref<string[]>([]);
const at = ref<[number, number, number]>([0, 0, 0]);
const ends = ref<[number, number]>([-90, 90]);
/** Riding on no joint: a Select item can't be empty. */
const BASE = '-base-';
const on = ref(BASE);

const carried = computed(
    () => new Set(props.robot.rig.value.joints.flatMap((joint) => joint.parts)),
);
const free = computed(() =>
    props.worked.parts.filter((part) => !carried.value.has(part.name)),
);

const KIND_LABELS: Record<string, string> = {
    hinge: 'Hinge (a servo)',
    slide: 'Slide',
    wheel: 'Wheel (a DC motor)',
    distance: 'Distance (ultrasonic, IR)',
    line: 'Line under it (IR)',
    touch: 'Touch (a bump switch)',
    light: 'Light (an LDR)',
};
const kinds = computed(() =>
    ((what.value === 'joint' ? JOINTS : SENSORS) as readonly string[]).map(
        (value) => ({ value, label: KIND_LABELS[value] }),
    ),
);
const AXES = ['x', 'y', 'z'].map((value) => ({
    value,
    label: `Along ${value}`,
}));
const onOptions = computed(() => [
    { value: BASE, label: 'The base' },
    ...props.robot.rig.value.joints.map((joint) => ({
        value: joint.name,
        label: joint.name,
    })),
]);

const start = (making: 'joint' | 'sensor') => {
    what.value = making;
    kind.value = making === 'joint' ? 'hinge' : 'distance';
    chosen.value = [];
    at.value = [0, 0, 0];
    ends.value = [-90, 90];
    on.value = BASE;
};

/** Ticked: the point goes where the first part ticked stands. */
const tick = (name: string, on: boolean) => {
    chosen.value = on
        ? [...chosen.value, name]
        : chosen.value.filter((each) => each !== name);
    const first = props.worked.parts.find(
        (part) => part.name === chosen.value[0],
    );

    if (first) {
        at.value = [...first.at];
    }
};

const written = (n: number) => String(Math.round(n * 100) / 100);

const make = () => {
    const name = freeName(props.source, kind.value);
    const point = at.value.map(written) as [string, string, string];
    const line =
        what.value === 'joint'
            ? writeJoint({
                  name,
                  kind: kind.value as JointKind,
                  axis: axis.value as 'x' | 'y' | 'z',
                  at: point,
                  from: kind.value === 'wheel' ? null : written(ends.value[0]),
                  to: kind.value === 'wheel' ? null : written(ends.value[1]),
                  parts: chosen.value,
                  on: on.value === BASE ? null : on.value,
                  motor: kind.value === 'wheel' ? 'dc' : 'servo',
                  torque: null,
                  speed: null,
              })
            : writeSensor({
                  name,
                  kind: kind.value as SensorKind,
                  at: point,
                  facing:
                      kind.value === 'line'
                          ? ['0', '0', '-1']
                          : ['1', '0', '0'],
                  to:
                      kind.value === 'distance'
                          ? '400'
                          : kind.value === 'line'
                            ? '3'
                            : null,
                  on: on.value === BASE ? null : on.value,
              });

    emit('write', setRobotLine(props.source, name, line));
    what.value = null;
};
</script>

<template>
    <div class="space-y-2" data-test="robot-add">
        <div v-if="!what" class="flex gap-1.5">
            <Button
                variant="outline"
                size="sm"
                class="gap-1.5"
                data-test="robot-add-joint"
                @click="start('joint')"
            >
                <Plus class="size-4" /> Joint
            </Button>
            <Button
                variant="outline"
                size="sm"
                class="gap-1.5"
                data-test="robot-add-sensor"
                @click="start('sensor')"
            >
                <Plus class="size-4" /> Sensor
            </Button>
        </div>

        <div v-else class="space-y-2 rounded-md border p-2">
            <TicketPick
                v-model="kind"
                compact
                :label="what === 'joint' ? 'Kind of joint' : 'What it senses'"
                :options="kinds"
            />
            <TicketPick
                v-if="what === 'joint'"
                v-model="axis"
                compact
                label="It turns or slides"
                :options="AXES"
            />
            <div v-if="what === 'joint'" class="space-y-1">
                <p class="text-muted-foreground text-xs">
                    The parts it carries
                </p>
                <label
                    v-for="part in free"
                    :key="part.name"
                    class="flex items-center gap-2 text-sm"
                >
                    <Checkbox
                        :model-value="chosen.includes(part.name)"
                        :aria-label="part.name"
                        @update:model-value="tick(part.name, !!$event)"
                    />
                    {{ part.name }}
                </label>
            </div>
            <div class="grid grid-cols-3 gap-1.5">
                <NumberField
                    v-for="(label, i) in ['x', 'y', 'z']"
                    :key="label"
                    :model-value="at[i]"
                    :label="`Point ${label}`"
                    @update:model-value="at[i] = $event ?? 0"
                />
            </div>
            <div
                v-if="what === 'joint' && kind !== 'wheel'"
                class="grid grid-cols-2 gap-1.5"
            >
                <NumberField
                    :model-value="ends[0]"
                    label="From"
                    @update:model-value="ends[0] = $event ?? 0"
                />
                <NumberField
                    :model-value="ends[1]"
                    label="To"
                    @update:model-value="ends[1] = $event ?? 0"
                />
            </div>
            <TicketPick
                v-if="robot.rig.value.joints.length"
                v-model="on"
                compact
                label="It rides on"
                :options="onOptions"
            />
            <div class="flex gap-1.5">
                <Button
                    size="sm"
                    :disabled="what === 'joint' && !chosen.length"
                    data-test="robot-add-make"
                    @click="make"
                >
                    Add {{ what }}
                </Button>
                <Button size="sm" variant="ghost" @click="what = null">
                    Cancel
                </Button>
            </div>
        </div>
    </div>
</template>
