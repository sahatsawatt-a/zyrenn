<script setup lang="ts">
import { computed } from 'vue';
import FoldSection from '@/components/common/FoldSection.vue';
import { Button } from '@/components/ui/button';
import {
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
    SelectValue,
} from '@/components/ui/select';
import { hex } from '@/features/lab/live/resistor';
import type {
    Balance,
    Found,
    Reading,
    Rgb,
} from '@/features/lab/live/resistor';
import { keyOf, said, SWATCH } from '@/features/lab/live/said';

// The Live tab's "Not right?": what else the bands could be, what it sees
// along the line, how the light's colour is taken out, and the colours taught
// here forgotten.

const props = defineProps<{
    shown: Reading | null;
    readings: Reading[];
    strip: Rgb[];
    found: Found | null;
    /** How many colours this browser was taught. */
    taught: number;
}>();
const balance = defineModel<Balance>('balance', { required: true });
defineEmits<{
    /** Another reading chosen. */
    choose: [other: Reading];
    forget: [];
}>();

const LIGHTS: { value: Balance; label: string }[] = [
    { value: 'body', label: 'By a beige body' },
    { value: 'picture', label: 'By the whole picture' },
    { value: 'off', label: 'As the camera sees it' },
];

// What else the bands could be, each once
const others = computed(() => {
    const seen = new Set(props.shown ? [said(props.shown)] : []);

    return props.readings
        .filter((one) => {
            const words = said(one);

            if (seen.has(words)) {
                return false;
            }

            seen.add(words);

            return true;
        })
        .slice(0, 3);
});
</script>

<template>
    <FoldSection title="Not right?" boxed>
        <div class="flex flex-col gap-4 px-3 pb-3 text-sm">
            <div v-if="others.length" class="flex flex-col gap-1.5">
                <p class="text-muted-foreground text-xs">
                    It could also be (choosing one teaches its colours):
                </p>
                <button
                    v-for="other in others"
                    :key="keyOf(other)"
                    type="button"
                    class="hover:bg-muted flex items-center justify-between gap-2 rounded border px-2 py-1 text-left"
                    @click="$emit('choose', other)"
                >
                    <span class="tabular-nums">{{ said(other) }}</span>
                    <span class="flex gap-0.5">
                        <span
                            v-for="(colour, i) in other.colours"
                            :key="i"
                            class="h-3.5 w-2 rounded-sm border"
                            :style="{ background: SWATCH[colour] }"
                        />
                    </span>
                </button>
            </div>

            <p class="text-muted-foreground text-xs">
                Or tap a colour above to say what it really is. It is remembered
                in this browser, for this light.
            </p>

            <div v-if="strip.length" class="flex flex-col gap-1">
                <p class="text-muted-foreground text-xs">
                    What it sees along the line
                </p>
                <svg
                    class="h-6 w-full rounded-sm"
                    :viewBox="`0 0 ${strip.length} 10`"
                    preserveAspectRatio="none"
                    shape-rendering="crispEdges"
                >
                    <rect
                        v-for="(colour, i) in strip"
                        :key="i"
                        :x="i"
                        y="0"
                        width="1.05"
                        height="10"
                        :fill="hex(colour)"
                    />
                    <template v-if="found">
                        <rect
                            v-for="(band, i) in found.bands"
                            :key="`b${i}`"
                            :x="band.from * strip.length"
                            y="0"
                            :width="(band.to - band.from) * strip.length"
                            height="10"
                            fill="none"
                            stroke="white"
                            stroke-width="0.6"
                        />
                    </template>
                </svg>
            </div>

            <div class="flex flex-col gap-1.5">
                <p class="text-muted-foreground text-xs">
                    The light’s colour is taken out
                </p>
                <Select v-model="balance">
                    <SelectTrigger class="w-full" aria-label="The light">
                        <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                        <SelectItem
                            v-for="light in LIGHTS"
                            :key="light.value"
                            :value="light.value"
                            >{{ light.label }}</SelectItem
                        >
                    </SelectContent>
                </Select>
            </div>

            <Button
                v-if="taught"
                variant="outline"
                size="sm"
                class="self-start"
                @click="$emit('forget')"
            >
                Forget the {{ taught }} colours taught
            </Button>
        </div>
    </FoldSection>
</template>
