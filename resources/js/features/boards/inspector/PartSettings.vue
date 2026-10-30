<script setup lang="ts">
import { computed } from 'vue';
import PickOrAdd from '@/components/common/PickOrAdd.vue';
import { Switch } from '@/components/ui/switch';
import {
    RECORDS_BY_ID,
    familyOf,
    markedOf,
} from '@/features/circuits/catalogue';
import MarkingChip from '@/features/circuits/MarkingChip.vue';
import PartRatings from '@/features/circuits/PartRatings.vue';
import {
    chipFrom,
    pinList,
    symbolOf,
    valueKind,
    withWords,
    wordsOf,
    writtenValue,
} from '../circuit/symbols';
import type { Item } from '../model/items';

// A part of a circuit chosen on its own: its name and its value, the two
// things said of it; whether a switch or a clock is on; a module's pins. A
// part drawn as it looks has its value chosen from those it comes in, or
// keeps the one it has: nothing typed that no such part could be.
const props = defineProps<{ item: Item }>();
const emit = defineEmits<{ update: [patch: Partial<Item>] }>();

// The part, whatever it is: its type and what it is rated for are said of
// any; a name and a value only of one that shows words (not a battery's
// drawing, which says what it is on itself)
const picked = computed(() => {
    const symbol = symbolOf(props.item.symbol);

    return symbol ? { item: props.item, symbol, ...wordsOf(props.item) } : null;
});
// A part of the catalogue's, which says what it is rated for
const rated = computed(
    () => !!RECORDS_BY_ID[picked.value?.symbol.id ?? '']?.ratings?.length,
);
const part = computed(() =>
    picked.value && picked.value.symbol.labels !== 'none' ? picked.value : null,
);

/**
 * A module's pins typed anew: it becomes a chip with those pins, the size
 * they need. A wire on a pin that is still there stays on it.
 */
const onPins = (event: Event) => {
    const symbol = symbolOf(chipFrom((event.target as HTMLInputElement).value));

    if (symbol && symbol.pins.length) {
        emit('update', {
            symbol: symbol.id,
            width: symbol.width,
            height: symbol.height,
        });
    }
};

// One of a family -- a battery, a breadboard -- its type chosen: another of
// the family put in its place, the same size of words and pins, its value
// the one that type comes with
const family = computed(() =>
    picked.value ? familyOf(picked.value.symbol.id) : [],
);
const typeOf = computed(
    () =>
        family.value.find((each) => each.id === picked.value?.symbol.id)?.type,
);
const onType = (type: string) => {
    const chosen = family.value.find((each) => each.type === type);
    const next = chosen ? symbolOf(chosen.id) : undefined;

    if (!next || !picked.value || next.id === picked.value.symbol.id) {
        return;
    }

    emit('update', {
        symbol: next.id,
        width: next.width,
        height: next.height,
        text: withWords(
            picked.value.name,
            writtenValue(next, next.value ?? ''),
        ),
    });
};

// Its value as it is marked on it, for a part whose record says how
const marked = computed(() =>
    part.value ? markedOf(part.value.symbol.id, part.value.value) : null,
);

// How its value is had: chosen, fixed, or typed
const kind = computed(() => (part.value ? valueKind(part.value.symbol) : null));

// The values it comes in, as written on it ("220 Ω"), and the one it has
const choices = computed(() =>
    (part.value?.symbol.choices ?? []).map((value) => ({
        value: writtenValue(part.value!.symbol, value),
    })),
);

const onWord = (field: 'name' | 'value', event: Event | string) => {
    const chosen = part.value;

    if (!chosen) {
        return;
    }

    const typed =
        typeof event === 'string'
            ? event
            : (event.target as HTMLInputElement).value;

    emit('update', {
        text: chosen.symbol.prefix
            ? withWords(
                  field === 'name' ? typed : chosen.name,
                  field === 'value' ? typed : chosen.value,
              )
            : typed.trim(),
    });
};
</script>

<template>
    <!-- A part's name and its value, the two things said of it -->
    <div
        v-if="picked && (part || family.length > 1 || rated)"
        class="inspector-part"
        data-test="symbol-config"
    >
        <label v-if="part?.symbol.prefix">
            Name
            <input
                type="text"
                :value="part.name"
                :placeholder="`${part.symbol.prefix}1`"
                data-test="symbol-name"
                @change="onWord('name', $event)"
            />
        </label>
        <label v-if="family.length > 1">
            Type
            <PickOrAdd
                :model-value="typeOf ?? ''"
                :options="family.map((each) => ({ value: each.type }))"
                :adding="false"
                :label="`${picked.symbol.label} type`"
                class="h-7 px-1.5 text-xs"
                data-test="symbol-type"
                @update:model-value="onType"
            />
        </label>
        <template v-if="part">
            <label v-if="kind === 'chosen'">
                Value
                <PickOrAdd
                    :model-value="part.value"
                    :options="choices"
                    :adding="false"
                    :label="`${part.symbol.label} value`"
                    class="h-7 px-1.5 text-xs"
                    data-test="symbol-value"
                    @update:model-value="onWord('value', $event)"
                />
            </label>
            <!-- How that value is marked on the part: its bands, its code -->
            <p
                v-if="marked"
                class="text-muted-foreground flex items-center gap-1.5 text-[0.6875rem]"
                data-test="symbol-marking"
            >
                <MarkingChip :marked="marked" />
                <span class="min-w-0">{{ marked.said }}</span>
            </p>
            <label v-else-if="kind === 'fixed'">
                Value
                <span
                    class="text-foreground text-xs"
                    data-test="symbol-value-fixed"
                >
                    {{ part.value || part.symbol.value }}
                </span>
            </label>
            <label v-else-if="kind !== null || !part.symbol.prefix">
                {{ part.symbol.prefix ? 'Value' : 'Name' }}
                <input
                    type="text"
                    :value="part.symbol.prefix ? part.value : part.name"
                    :placeholder="part.symbol.hint"
                    data-test="symbol-value"
                    @change="onWord('value', $event)"
                />
            </label>
            <label
                v-if="
                    part.symbol.logic === 'input' ||
                    part.symbol.logic === 'clock'
                "
                class="inspector-switch"
                title="Click it on the board to flip it. A switch that is on feeds the circuit a 1; a clock that is on ticks."
            >
                On
                <Switch
                    :model-value="part.item.on"
                    data-test="symbol-on"
                    @update:model-value="emit('update', { on: $event })"
                />
            </label>
            <label
                v-if="part.symbol.module"
                title="The pins down its left, then after a | those down its right"
            >
                Pins
                <input
                    type="text"
                    :value="pinList(part.symbol)"
                    placeholder="VCC, GND | OUT"
                    data-test="symbol-pins"
                    @change="onPins"
                />
            </label>
        </template>
        <!-- What it is rated for: its volts, amps, watts -->
        <PartRatings
            :symbol="picked.symbol.id"
            :value="picked.value"
            class="pt-1"
        />
    </div>
</template>

<style scoped>
/* A part's name and value: a short word, then the room to type in */
.inspector-part {
    display: flex;
    flex-direction: column;
    gap: 0.375rem;
}
.inspector-part label:not(.inspector-switch) {
    display: grid;
    grid-template-columns: 3rem minmax(0, 1fr);
    align-items: center;
    gap: 0.375rem;
    font-size: 0.6875rem;
    color: var(--muted-foreground);
}
.inspector-part input {
    min-width: 0;
    height: 1.75rem;
    padding: 0 0.375rem;
    font-size: 0.75rem;
    color: var(--foreground);
    background-color: var(--background);
    border: 1px solid var(--border);
    border-radius: var(--radius-sm);
}
</style>
