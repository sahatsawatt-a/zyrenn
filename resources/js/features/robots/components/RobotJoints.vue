<script setup lang="ts">
import RangeField from '@/components/common/RangeField.vue';
import type { Robot } from '../useRobot';

// Each joint's slider, inside its ends: a hinge's angle, a slide's distance,
// a wheel's speed back to ahead. Beside it, where the joint really is: in
// the physics a weak servo may not get there.
const props = defineProps<{ robot: Robot; units: string }>();

const said = (value: number | undefined, kind: string) =>
    value === undefined
        ? '–'
        : kind === 'wheel'
          ? `${Math.round(value * 100)}%`
          : kind === 'slide'
            ? `${value.toFixed(1)} ${props.units}`
            : `${Math.round(value)}°`;
</script>

<template>
    <div class="space-y-3" data-test="robot-joints">
        <div
            v-for="joint in robot.rig.value.joints"
            :key="joint.name"
            class="space-y-1"
            :data-test="`robot-joint-${joint.name}`"
        >
            <div class="flex items-baseline justify-between gap-2 text-xs">
                <span class="font-medium">{{ joint.name }}</span>
                <span class="text-muted-foreground tabular-nums">
                    {{ joint.kind === 'wheel' ? 'turning' : 'at' }}
                    {{ said(robot.joints.value[joint.name], joint.kind) }}
                </span>
            </div>
            <RangeField
                :model-value="robot.targets.value[joint.name] ?? 0"
                :label="`${joint.name}: ${joint.kind === 'wheel' ? 'speed' : joint.kind === 'slide' ? 'distance' : 'angle'}`"
                :min="joint.kind === 'wheel' ? -1 : joint.from"
                :max="joint.kind === 'wheel' ? 1 : joint.to"
                :step="
                    joint.kind === 'wheel'
                        ? 0.05
                        : joint.kind === 'slide'
                          ? 0.5
                          : 1
                "
                :format="(value: number) => said(value, joint.kind)"
                @update:model-value="robot.setJoints({ [joint.name]: $event })"
            />
        </div>
        <p
            v-if="!robot.rig.value.joints.length"
            class="text-muted-foreground text-xs"
        >
            No joints yet. Write one in the text, "arm: joint hinge y at 0, 0,
            20 from -90 to 90 parts arm_*", or add one below.
        </p>
    </div>
</template>
