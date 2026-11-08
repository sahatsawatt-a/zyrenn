<script setup lang="ts">
import { ArrowDown, ArrowLeft, ArrowRight, ArrowUp } from '@lucide/vue';
import { onKeyStroke } from '@vueuse/core';
import { reactive } from 'vue';
import { Button } from '@/components/ui/button';
import type { Robot } from '../useRobot';

// Driving a car by its wheels: W A S D or the arrow keys on a keyboard, the
// pad's buttons held on a phone. Let go and it stops.
const props = defineProps<{ robot: Robot }>();

const held = reactive({ ahead: false, back: false, left: false, right: false });
type Way = keyof typeof held;

const update = () =>
    props.robot.drive(
        (held.ahead ? 1 : 0) - (held.back ? 1 : 0),
        ((held.left ? 1 : 0) - (held.right ? 1 : 0)) * 0.5,
    );

const press = (way: Way, down: boolean) => {
    if (held[way] !== down) {
        held[way] = down;
        update();
    }
};

const KEYS: Record<string, Way> = {
    w: 'ahead',
    arrowup: 'ahead',
    s: 'back',
    arrowdown: 'back',
    a: 'left',
    arrowleft: 'left',
    d: 'right',
    arrowright: 'right',
};

/** Not while a field has the keys. */
const typing = (event: KeyboardEvent) =>
    (event.target as HTMLElement | null)?.closest(
        'input, textarea, [contenteditable], .cm-editor',
    );

for (const [down, name] of [
    [true, 'keydown'],
    [false, 'keyup'],
] as const) {
    onKeyStroke(
        Object.keys(KEYS).flatMap((key) => [key, key.toUpperCase()]),
        (event) => {
            if (typing(event)) {
                return;
            }

            event.preventDefault();
            press(KEYS[event.key.toLowerCase()], down);
        },
        { eventName: name },
    );
}

const PAD: { way: Way; icon: typeof ArrowUp; label: string; place: string }[] =
    [
        { way: 'ahead', icon: ArrowUp, label: 'Ahead', place: 'col-start-2' },
        {
            way: 'left',
            icon: ArrowLeft,
            label: 'Left',
            place: 'col-start-1 row-start-2',
        },
        {
            way: 'back',
            icon: ArrowDown,
            label: 'Back',
            place: 'col-start-2 row-start-2',
        },
        {
            way: 'right',
            icon: ArrowRight,
            label: 'Right',
            place: 'col-start-3 row-start-2',
        },
    ];
</script>

<template>
    <div class="flex items-center gap-3" data-test="robot-drive">
        <div class="grid grid-cols-3 grid-rows-2 gap-1">
            <Button
                v-for="button in PAD"
                :key="button.way"
                variant="outline"
                size="icon"
                class="size-11 touch-none select-none md:size-9"
                :class="[button.place, { 'bg-accent': held[button.way] }]"
                :aria-label="button.label"
                :aria-pressed="held[button.way]"
                :data-test="`robot-drive-${button.way}`"
                @pointerdown.prevent="press(button.way, true)"
                @pointerup="press(button.way, false)"
                @pointerleave="press(button.way, false)"
                @pointercancel="press(button.way, false)"
            >
                <component :is="button.icon" class="size-4" />
            </Button>
        </div>
        <p class="text-muted-foreground text-xs">
            Hold to drive, or W A S D on a keyboard.
        </p>
    </div>
</template>
