<script setup lang="ts">
import { Ear, Hand, LoaderCircle } from '@lucide/vue';
import * as Tone from 'tone';
import { ref } from 'vue';
import { Button } from '@/components/ui/button';
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogHeader,
    DialogTitle,
} from '@/components/ui/dialog';
import type { TakesPlan } from '../composables/useTakes';
import { loopback, tapAlong } from '../engine/calibrate';

// Lining recordings up with the song on this device: by the microphone
// hearing clicks from the speakers, or by tapping along with them. What
// was measured is kept for the device and used for every take after.
const props = defineProps<{ takes: TakesPlan; wake: () => Promise<void> }>();
const open = defineModel<boolean>('open', { required: true });

const doing = ref<'loopback' | 'tap' | null>(null);
const said = ref('');
const taps: number[] = [];
const tapsSeen = ref(0);

const ms = (seconds: number) => `${Math.round(seconds * 1000)} ms`;

const byMicrophone = async () => {
    await props.wake();

    if (!(await props.takes.open())) {
        return;
    }

    doing.value = 'loopback';
    said.value = '';
    const hearing = props.takes.hearing.value;
    props.takes.hearing.value = false;

    try {
        const trip = await loopback(props.takes.mic);

        if (trip) {
            props.takes.measured(trip);
            said.value = `Measured: ${ms(trip.seconds)}. Takes are moved back by that.`;
        } else {
            said.value =
                'The clicks weren’t heard. Take headphones off, turn the sound up, and try again in a quiet room.';
        }
    } finally {
        props.takes.hearing.value = hearing;
        doing.value = null;
    }
};

const byTapping = async () => {
    await props.wake();
    // The input's own delay is added when it can be opened; tapping works without
    await props.takes.open();
    doing.value = 'tap';
    said.value = '';
    taps.length = 0;
    tapsSeen.value = 0;

    try {
        const trip = await tapAlong(
            props.takes.opened.value ? props.takes.mic : null,
            taps,
        );

        if (trip) {
            props.takes.measured(trip);
            said.value = `Measured: ${ms(trip.seconds)}. Takes are moved back by that.`;
        } else {
            said.value = 'Not enough taps with the clicks. Try again.';
        }
    } finally {
        doing.value = null;
    }
};

/** A tap, on the audio clock: the moment it was made. */
const tap = () => {
    if (doing.value === 'tap') {
        taps.push(Tone.immediate());
        tapsSeen.value++;
    }
};
</script>

<template>
    <Dialog v-model:open="open">
        <DialogContent class="sm:max-w-md" @keydown.space.prevent="tap">
            <DialogHeader>
                <DialogTitle>Line recordings up with the song</DialogTitle>
                <DialogDescription>
                    Sound takes a moment to go out and come back in. Measure it
                    once on this device, and every take lands on the beat.
                </DialogDescription>
            </DialogHeader>

            <p class="text-sm" data-test="music-round-trip">
                Now:
                <strong>{{ ms(takes.roundTrip.value.seconds) }}</strong>
                <span class="text-muted-foreground">
                    {{
                        takes.roundTrip.value.how === 'loopback'
                            ? '(measured by the microphone)'
                            : takes.roundTrip.value.how === 'tap'
                              ? '(measured by tapping)'
                              : '(a guess from what the device says)'
                    }}
                </span>
            </p>

            <div class="grid gap-2">
                <Button
                    variant="outline"
                    class="h-auto justify-start py-2 text-left whitespace-normal"
                    :disabled="doing !== null"
                    data-test="music-calibrate-loopback"
                    @click="byMicrophone"
                >
                    <LoaderCircle
                        v-if="doing === 'loopback'"
                        class="animate-spin"
                    />
                    <Ear v-else />
                    <span>
                        <span class="block font-medium">By the microphone</span>
                        <span class="text-muted-foreground block text-xs">
                            Speakers on, headphones off: eight clicks are played
                            and heard back. Most exact.
                        </span>
                    </span>
                </Button>
                <Button
                    variant="outline"
                    class="h-auto justify-start py-2 text-left whitespace-normal"
                    :disabled="doing !== null"
                    data-test="music-calibrate-tap"
                    @click="byTapping"
                >
                    <Hand />
                    <span>
                        <span class="block font-medium">By tapping along</span>
                        <span class="text-muted-foreground block text-xs">
                            With headphones: tap the pad below, or Space, with
                            each of eight clicks.
                        </span>
                    </span>
                </Button>
            </div>

            <button
                v-if="doing === 'tap'"
                type="button"
                class="bg-primary text-primary-foreground h-24 touch-none rounded-xl text-lg font-semibold"
                data-test="music-tap-pad"
                @pointerdown.prevent="tap"
            >
                Tap with the clicks · {{ tapsSeen }}
            </button>

            <p v-if="said" class="text-sm" data-test="music-calibrate-said">
                {{ said }}
            </p>
        </DialogContent>
    </Dialog>
</template>
