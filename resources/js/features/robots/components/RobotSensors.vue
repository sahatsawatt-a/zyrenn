<script setup lang="ts">
import { POINTLESS } from '@/features/designs/lang/robot';
import type { RigSensor } from '../rig';
import type { Robot } from '../useRobot';

// What each sensor reads now: in the physics, where there is a world to
// read; those that read the robot itself (a tilt, a heading, a joint's
// angle, #154) posed by its joints too.
const props = defineProps<{ robot: Robot }>();

const said = (sensor: RigSensor, value: number | undefined) => {
    if (value === undefined) {
        return '–';
    }

    if (sensor.kind === 'distance') {
        return `${value.toFixed(1)} cm`;
    }

    if (sensor.kind === 'line') {
        return value ? 'on the line' : 'off it';
    }

    if (sensor.kind === 'touch') {
        return value ? 'touching' : 'free';
    }

    if (sensor.kind === 'angle') {
        const slide =
            props.robot.rig.value.joints.find(
                (joint) => joint.name === sensor.on,
            )?.kind === 'slide';

        return slide ? `${value.toFixed(1)} mm` : `${value.toFixed(1)}°`;
    }

    if (sensor.kind === 'tilt' || sensor.kind === 'heading') {
        return `${value.toFixed(1)}°`;
    }

    return `${Math.round(value * 100)}%`;
};

const reads = (sensor: RigSensor) =>
    props.robot.mode.value === 'physics' || POINTLESS.includes(sensor.kind);
</script>

<template>
    <ul class="space-y-1 text-xs" data-test="robot-sensors">
        <li
            v-for="sensor in robot.rig.value.sensors"
            :key="sensor.name"
            class="flex items-baseline justify-between gap-2"
            :data-test="`robot-sensor-${sensor.name}`"
        >
            <span>
                <span class="font-medium">{{ sensor.name }}</span>
                <span class="text-muted-foreground"> · {{ sensor.kind }}</span>
            </span>
            <span class="tabular-nums">{{
                reads(sensor)
                    ? said(sensor, robot.sensors.value[sensor.name])
                    : 'in the physics'
            }}</span>
        </li>
    </ul>
</template>
