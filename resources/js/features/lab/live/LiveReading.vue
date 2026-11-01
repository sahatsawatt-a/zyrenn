<script setup lang="ts">
import { ArrowLeftRight, Copy, Pause, Play } from '@lucide/vue';
import { computed } from 'vue';
import Tip from '@/components/common/Tip.vue';
import { Button } from '@/components/ui/button';
import {
    Popover,
    PopoverContent,
    PopoverTrigger,
} from '@/components/ui/popover';
import { COLOURS } from '@/features/lab/live/resistor';
import type { Colour, Found, Reading, Rgb } from '@/features/lab/live/resistor';
import { ohms, SWATCH } from '@/features/lab/live/said';

// What the Live tab read: each band as a chip to say it is another colour,
// the value and what to know about it, and reading it the other way, copying
// it, or holding it still.

const props = defineProps<{
    shown: Reading | null;
    found: Found | null;
    steady: boolean;
    /** From the camera, so it can be held. */
    camera: boolean;
}>();
const holding = defineModel<boolean>('holding', { required: true });
defineEmits<{
    /** A band said to be another colour. */
    correct: [rgb: Rgb, colour: Colour];
    flip: [];
    copy: [];
}>();

// The bands as read, each with the band it came from to correct it by
const chips = computed(() => {
    const reading = props.shown;
    const bands = props.found?.bands ?? [];

    if (!reading || bands.length !== reading.colours.length) {
        return [];
    }

    return reading.colours.map((colour, i) => ({
        colour,
        band: bands[reading.reversed ? bands.length - 1 - i : i],
    }));
});

const state = computed(() => {
    if (!props.found) {
        return 'Lay the line along a resistor, end to end';
    }

    if (!props.shown) {
        return `${props.found.bands.length} bands found: that isn’t a resistor’s 3 to 6`;
    }

    return props.steady ? null : 'Hold it still…';
});
</script>

<template>
    <div class="flex flex-col gap-3 rounded-md border p-4">
        <div v-if="chips.length" class="flex flex-wrap gap-1.5">
            <span v-for="(chip, i) in chips" :key="i">
                <Popover>
                    <PopoverTrigger as-child>
                        <button
                            type="button"
                            class="hover:bg-muted flex items-center gap-1.5 rounded-full border py-0.5 pr-2 pl-0.5 text-xs"
                            :aria-label="`${chip.colour}: say what colour it is`"
                        >
                            <span
                                class="size-4 rounded-full border"
                                :style="{ background: SWATCH[chip.colour] }"
                            />
                            {{ chip.colour }}
                        </button>
                    </PopoverTrigger>
                    <PopoverContent class="w-56 p-2">
                        <p class="text-muted-foreground mb-2 px-1 text-xs">
                            It is really…
                        </p>
                        <div class="grid grid-cols-2 gap-1">
                            <button
                                v-for="colour in COLOURS"
                                :key="colour"
                                type="button"
                                class="hover:bg-muted flex items-center gap-1.5 rounded px-1.5 py-1 text-left text-xs"
                                @click="
                                    $emit('correct', chip.band.colour, colour)
                                "
                            >
                                <span
                                    class="size-3.5 rounded-full border"
                                    :style="{ background: SWATCH[colour] }"
                                />
                                {{ colour }}
                            </button>
                        </div>
                    </PopoverContent>
                </Popover>
            </span>
        </div>

        <p
            class="text-3xl font-semibold tabular-nums"
            :class="{ 'text-muted-foreground': !shown }"
            data-test="live-value"
        >
            {{ shown ? ohms(shown.ohms) : '–' }}
            <span
                v-if="shown"
                class="text-muted-foreground text-lg font-normal"
            >
                ±{{ shown.within }}%
            </span>
        </p>

        <p v-if="shown?.drift" class="text-muted-foreground text-sm">
            {{ shown.drift }} ppm/°C
        </p>
        <p v-if="shown && !shown.made" class="text-muted-foreground text-sm">
            Resistors aren’t usually made in this value: a colour may be
            misread.
        </p>
        <p v-if="shown?.within === 20" class="text-muted-foreground text-sm">
            No tolerance band was seen. A gold or silver one can shine as pale
            as the body.
        </p>
        <p
            v-if="state"
            class="text-muted-foreground text-sm"
            data-test="live-state"
        >
            {{ state }}
        </p>

        <div class="flex flex-wrap gap-2">
            <Tip text="Read it from the other end">
                <Button
                    variant="outline"
                    size="icon"
                    aria-label="Read it from the other end"
                    :disabled="!shown"
                    @click="$emit('flip')"
                >
                    <ArrowLeftRight />
                </Button>
            </Tip>
            <Tip text="Copy the value">
                <Button
                    variant="outline"
                    size="icon"
                    aria-label="Copy the value"
                    :disabled="!shown"
                    @click="$emit('copy')"
                >
                    <Copy />
                </Button>
            </Tip>
            <Tip
                v-if="camera"
                :text="holding ? 'Go on reading' : 'Hold this reading'"
            >
                <Button
                    variant="outline"
                    size="icon"
                    :aria-label="
                        holding ? 'Go on reading' : 'Hold this reading'
                    "
                    @click="holding = !holding"
                >
                    <Play v-if="holding" />
                    <Pause v-else />
                </Button>
            </Tip>
        </div>
    </div>
</template>
