<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import {
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
    SelectValue,
} from '@/components/ui/select';
import { Input } from '@/components/ui/input';
import {
    DIGIT,
    PAINT,
    TIMES,
    WITHIN,
    bandsFor,
    readAmount,
    readCode,
    readColours,
    writtenOf,
} from '@/features/circuits/markings';
import type { Colour, Marking } from '@/features/circuits/markings';

// Reading a part's value off it, the other way round: the colours of its
// bands chosen as they are seen, or the code typed as it is printed -- and
// what value that is, and whether parts are made in it.
const props = defineProps<{
    marking: Marking;
    unit: string;
    // Where to start: the value shown
    value: string;
}>();

const count = computed(() =>
    props.marking.kind === 'bands' ? (props.marking.bands ?? 4) : 4,
);
// What each band may be: figures, then how many noughts, then how near
const kinds = computed(() => [
    ...Array(count.value === 5 ? 3 : 2).fill(DIGIT),
    TIMES,
    WITHIN,
]);
const colours = ref<Colour[]>([]);
const code = ref('');

watch(
    () => [props.value, count.value],
    () => {
        const amount = readAmount(props.value);
        colours.value = bandsFor(amount ?? 0, count.value as 4 | 5);
    },
    { immediate: true },
);

const fromBands = computed(() => {
    const read = readColours(colours.value);

    return read
        ? `${writtenOf(read.ohms, props.unit)} ±${read.within}%${read.made ? '' : ' (not a value parts are made in: look again at its colours)'}`
        : 'Not bands a part could have.';
});

const SCALE: Record<string, number> = { p: 1e-12, n: 1e-9, u: 1e-6, '': 1 };
const fromCode = computed(() => {
    if (!code.value.trim()) {
        return '';
    }

    const read = readCode(code.value);
    const scale =
        SCALE[props.marking.kind === 'code' ? (props.marking.in ?? '') : ''];

    return read === null
        ? 'Not a code: two or three figures and how many noughts, as 104, or 4R7.'
        : writtenOf(read * scale, props.unit);
});
</script>

<template>
    <section class="space-y-2" data-test="value-reader">
        <h3 class="text-sm font-medium">Read one off a part</h3>

        <template v-if="marking.kind === 'bands'">
            <p class="text-muted-foreground text-xs">
                Its bands as you see them, from the end they are bunched at:
            </p>
            <div class="flex flex-wrap gap-1.5">
                <Select
                    v-for="(kind, at) in kinds"
                    :key="at"
                    v-model="colours[at]"
                >
                    <SelectTrigger
                        class="h-8 w-24 text-xs"
                        :aria-label="`Band ${at + 1}`"
                        :data-test="`reader-band-${at + 1}`"
                    >
                        <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                        <SelectItem
                            v-for="colour in Object.keys(kind) as Colour[]"
                            :key="colour"
                            :value="colour"
                        >
                            <span class="flex items-center gap-1.5">
                                <span
                                    class="size-3 rounded-full ring-1 ring-black/15"
                                    :style="{ background: PAINT[colour] }"
                                />
                                {{ colour }}
                            </span>
                        </SelectItem>
                    </SelectContent>
                </Select>
            </div>
            <p class="text-sm font-medium" data-test="reader-value">
                {{ fromBands }}
            </p>
        </template>

        <template v-else-if="marking.kind === 'code'">
            <p class="text-muted-foreground text-xs">
                The code printed on it, as 104 or 4R7:
            </p>
            <Input
                v-model="code"
                class="h-8 w-32 font-mono"
                placeholder="104"
                aria-label="Its code"
                data-test="reader-code"
            />
            <p
                v-if="fromCode"
                class="text-sm font-medium"
                data-test="reader-value"
            >
                {{ fromCode }}
            </p>
        </template>
    </section>
</template>
