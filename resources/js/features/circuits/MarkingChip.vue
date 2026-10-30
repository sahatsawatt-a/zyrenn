<script setup lang="ts">
import { PAINT } from './markings';
import type { Marked } from './markings';
import { ledColour } from './parts';

// A value as it is marked on the part, small: a resistor's bands on a
// little body, a capacitor's code, what is printed, an LED's colour. How it
// reads, in words, is its title.
withDefaults(defineProps<{ marked: Marked | null; large?: boolean }>(), {
    large: false,
});
</script>

<template>
    <span
        v-if="marked"
        class="inline-flex shrink-0 items-center align-middle"
        :title="marked.said"
        data-test="marking"
    >
        <!-- Bands round a resistor's body, the last set apart -->
        <span
            v-if="marked.kind === 'bands'"
            class="inline-flex items-stretch gap-[2px] rounded-full bg-[#e8d3a8] ring-1 ring-black/10"
            :class="large ? 'h-6 px-2' : 'h-3.5 px-1'"
            :aria-label="marked.said"
            role="img"
        >
            <span
                v-for="(colour, at) in marked.colours"
                :key="at"
                :class="[
                    large ? 'w-2' : 'w-1',
                    at === marked.colours.length - 1
                        ? large
                            ? 'ml-2'
                            : 'ml-1'
                        : '',
                ]"
                :style="{ background: PAINT[colour] }"
            />
        </span>
        <code
            v-else-if="marked.kind === 'code'"
            class="rounded bg-[#e2a03f] px-1 font-mono font-bold text-[#3f2a0d]"
            :class="large ? 'text-sm' : 'text-[10px]'"
            >{{ marked.code }}</code
        >
        <span
            v-else-if="marked.kind === 'printed'"
            class="rounded bg-[#1e3a8a] px-1 text-[#e5e7eb]"
            :class="large ? 'text-sm' : 'text-[10px]'"
            >{{ marked.text }}</span
        >
        <span
            v-else
            class="rounded-full ring-1 ring-black/15"
            :class="large ? 'size-5' : 'size-3'"
            :style="{ background: ledColour(marked.colour) }"
            :aria-label="marked.said"
            role="img"
        />
    </span>
</template>
