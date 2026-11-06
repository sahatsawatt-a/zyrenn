<script setup lang="ts">
import { useLocalStorage } from '@vueuse/core';
import { BatteryMedium } from '@lucide/vue';
import { computed } from 'vue';
import NumberField from '@/components/common/NumberField.vue';
import { wordsOf } from '@/features/boards/circuit/symbols';
import type { Item } from '@/features/boards/model/items';
import type { Bench } from './simulate';
import { SLEEPS, lasting, sleepyLife } from './sleepy';
import type { Sleeps } from './sleepy';

// Each battery's life, always on and sleeping between readings, for a circuit
// meant to run on its own for months: folded until wanted. How it sleeps is
// this person's own, kept on this browser.

const props = defineProps<{ bench: Bench; items: Item[] }>();

const sleeps = useLocalStorage<Sleeps>('zyrenn.circuits.sleeps', { ...SLEEPS });

const batteries = computed(() =>
    [...props.bench.parts].flatMap(([id, reading]) => {
        const item = props.items.find((one) => one.id === id);

        return item && reading.lasts !== undefined && reading.current > 0
            ? [
                  {
                      id,
                      name: wordsOf(item).name,
                      always: reading.lasts,
                      sleeping: sleepyLife(
                          reading.lasts,
                          reading.current,
                          sleeps.value,
                      ),
                  },
              ]
            : [];
    }),
);
</script>

<template>
    <details
        v-if="batteries.length"
        class="rounded-md border p-2 text-xs"
        data-test="breadboard-battery-life"
    >
        <summary class="flex cursor-pointer items-center gap-1.5 select-none">
            <BatteryMedium class="size-3.5" />
            Battery life
        </summary>
        <ul class="mt-2 space-y-1">
            <li
                v-for="one in batteries"
                :key="one.id"
                :data-test="`battery-life-${one.name}`"
            >
                <span class="font-medium">{{ one.name }}</span>
                lasts {{ lasting(one.always) }} always on;
                <span class="font-medium" data-test="battery-life-sleeping">{{
                    lasting(one.sleeping)
                }}</span>
                sleeping between readings
            </li>
        </ul>
        <div class="mt-2 grid grid-cols-3 gap-2">
            <label class="grid gap-1">
                Awake (s)
                <NumberField
                    v-model="sleeps.awake"
                    label="Seconds awake each time"
                    :min="0.1"
                    :max="3600"
                    :step="0.5"
                    compact
                    data-test="battery-awake"
                />
            </label>
            <label class="grid gap-1">
                Every (min)
                <NumberField
                    v-model="sleeps.every"
                    label="Minutes from one wake to the next"
                    :min="0.1"
                    :max="1440"
                    compact
                    data-test="battery-every"
                />
            </label>
            <label class="grid gap-1">
                Asleep (µA)
                <NumberField
                    v-model="sleeps.asleep"
                    label="Microamps drawn asleep"
                    :min="0"
                    :max="100000"
                    compact
                    data-test="battery-asleep"
                />
            </label>
        </div>
        <p class="text-muted-foreground mt-2">
            Awake it draws what the circuit draws now; asleep, what its board's
            deep sleep takes (an ESP32 about 10 µA, an Uno's chip alone about
            0.1 µA, its board far more). Self-discharge is left out.
        </p>
    </details>
</template>
