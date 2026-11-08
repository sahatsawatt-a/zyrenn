<script setup lang="ts">
import { Check } from '@lucide/vue';
import { computed, ref, watch } from 'vue';
import { Button } from '@/components/ui/button';
import {
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
    SelectValue,
} from '@/components/ui/select';
import { parseDesign } from '@/features/designs/lang/parse';
import { MOTORS } from '@/features/designs/lang/robot';
import type { Motor } from '@/features/designs/lang/robot';
import { setRobotLine, writeJoint } from '@/features/designs/lang/robotEdit';

// A joint changed without its text (#177): picked by name, its ends, what
// drives it and how strong and fast, kept by rewriting its own line -- the
// text stays the one copy of it. Folded until wanted.
const props = defineProps<{ source: string; units: string }>();
const emit = defineEmits<{ write: [source: string] }>();

const joints = computed(() => parseDesign(props.source).robot.joints);
const picked = ref('');
const joint = computed(() =>
    joints.value.find((each) => each.name === picked.value),
);

// What is being changed, from the joint as it is written
const from = ref('');
const to = ref('');
const motor = ref<Motor>('servo');
const torque = ref('');
const speed = ref('');
const by = ref('');

watch(
    joint,
    (now) => {
        from.value = now?.from ?? '';
        to.value = now?.to ?? '';
        motor.value = now?.motor ?? 'servo';
        torque.value = now?.torque ?? '';
        speed.value = now?.speed ?? '';
        by.value = now?.by.join(', ') ?? '';
    },
    { immediate: true },
);

const MOTOR_SAID: Record<Motor, string> = {
    servo: 'A servo: holds an angle',
    dc: 'A DC motor: turns at a speed',
    none: 'Nothing: moved by hand',
};
// A hinge's ends are degrees, a slide's the design's units
const endsIn = computed(() =>
    joint.value?.kind === 'slide' ? props.units : '°',
);
const blank = (text: string) => (text.trim() === '' ? null : text.trim());

function keep() {
    const now = joint.value;

    if (!now) {
        return;
    }

    const ends = now.kind !== 'wheel' && blank(from.value) && blank(to.value);

    emit(
        'write',
        setRobotLine(
            props.source,
            now.name,
            writeJoint({
                ...now,
                from: ends ? blank(from.value) : null,
                to: ends ? blank(to.value) : null,
                motor: motor.value,
                torque: blank(torque.value),
                speed: blank(speed.value),
                by: by.value
                    .split(/[,\s]+/)
                    .map((name) => name.trim())
                    .filter(Boolean),
            }),
        ),
    );
}
</script>

<template>
    <details v-if="joints.length" class="group" data-test="joint-edit">
        <summary
            class="text-muted-foreground hover:text-foreground cursor-pointer text-xs select-none"
        >
            Change a joint
        </summary>
        <div class="mt-2 grid gap-2 text-xs">
            <Select
                :model-value="picked || undefined"
                @update:model-value="picked = String($event)"
            >
                <SelectTrigger
                    class="h-8 w-full text-xs"
                    aria-label="Which joint"
                    data-test="joint-edit-pick"
                >
                    <SelectValue placeholder="Which joint…" />
                </SelectTrigger>
                <SelectContent>
                    <SelectItem
                        v-for="each in joints"
                        :key="each.name"
                        :value="each.name"
                        class="text-xs"
                        >{{ each.name }} ({{ each.kind }})</SelectItem
                    >
                </SelectContent>
            </Select>

            <form
                v-if="joint"
                class="grid grid-cols-2 gap-2"
                data-test="joint-edit-form"
                @submit.prevent="keep"
            >
                <template v-if="joint.kind !== 'wheel'">
                    <label class="grid gap-1">
                        <span class="text-muted-foreground"
                            >From ({{ endsIn }})</span
                        >
                        <input
                            v-model="from"
                            class="border-input bg-background h-8 rounded-md border px-2"
                            data-test="joint-edit-from"
                        />
                    </label>
                    <label class="grid gap-1">
                        <span class="text-muted-foreground"
                            >To ({{ endsIn }})</span
                        >
                        <input
                            v-model="to"
                            class="border-input bg-background h-8 rounded-md border px-2"
                            data-test="joint-edit-to"
                        />
                    </label>
                </template>
                <label class="col-span-2 grid gap-1">
                    <span class="text-muted-foreground">What moves it</span>
                    <Select
                        :model-value="motor"
                        @update:model-value="motor = $event as Motor"
                    >
                        <SelectTrigger
                            class="h-8 w-full text-xs"
                            aria-label="What moves it"
                            data-test="joint-edit-motor"
                        >
                            <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                            <SelectItem
                                v-for="one in MOTORS"
                                :key="one"
                                :value="one"
                                class="text-xs"
                                >{{ MOTOR_SAID[one] }}</SelectItem
                            >
                        </SelectContent>
                    </Select>
                </label>
                <label class="grid gap-1">
                    <span class="text-muted-foreground">Torque (kg·cm)</span>
                    <input
                        v-model="torque"
                        inputmode="decimal"
                        placeholder="as strong as needed"
                        class="border-input bg-background h-8 rounded-md border px-2"
                        data-test="joint-edit-torque"
                    />
                </label>
                <label class="grid gap-1">
                    <span class="text-muted-foreground"
                        >Speed ({{
                            joint.kind === 'slide' ? `${units}/s` : '°/s'
                        }})</span
                    >
                    <input
                        v-model="speed"
                        inputmode="decimal"
                        placeholder="as fast as needed"
                        class="border-input bg-background h-8 rounded-md border px-2"
                        data-test="joint-edit-speed"
                    />
                </label>
                <label class="col-span-2 grid gap-1">
                    <span class="text-muted-foreground"
                        >Moved for real by (a servo or motor from the Parts
                        library, by name)</span
                    >
                    <input
                        v-model="by"
                        placeholder="elbow_servo"
                        class="border-input bg-background h-8 rounded-md border px-2"
                        data-test="joint-edit-by"
                    />
                </label>
                <div class="col-span-2 flex justify-end">
                    <Button type="submit" size="sm" data-test="joint-edit-keep">
                        <Check /> Keep
                    </Button>
                </div>
            </form>
        </div>
    </details>
</template>
