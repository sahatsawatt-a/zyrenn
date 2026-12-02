<script setup lang="ts">
import { Plus, X } from '@lucide/vue';
import Tip from '@/components/common/Tip.vue';
import type { GradientStop } from '@/features/boards/model/items';
import ColourChip from './ColourChip.vue';

// A fade's colours in order, each opened to change; one more added between
// the last two, one between taken out. Shared by a fill's fade and its
// words' (LookSettings): what changed comes back as the whole list.
const props = defineProps<{
    stops: GradientStop[];
    // Which side a colour popover opens on
    beside: 'top' | 'left' | 'right' | 'bottom';
    // What the fade is of, for its chips' names: "the fade", "the words"
    of: string;
    // The fade as CSS, shown at the end of the row
    preview: string;
}>();
const emit = defineEmits<{
    change: [stops: GradientStop[], recoloured?: number];
}>();

const recolour = (at: number, colour: string) =>
    emit(
        'change',
        props.stops.map((stop, index) =>
            index === at ? { ...stop, color: colour } : stop,
        ),
        at,
    );

/** Another colour, halfway between the last two. */
const add = () => {
    const list = [...props.stops];
    const last = list[list.length - 1];
    const before = list[list.length - 2];

    list.splice(list.length - 1, 0, {
        at: (before.at + last.at) / 2,
        color: last.color,
    });
    emit('change', list);
};

const drop = (at: number) =>
    emit(
        'change',
        props.stops.filter((_, index) => index !== at),
    );
</script>

<template>
    <div class="flex flex-wrap items-center gap-1">
        <span
            v-for="(stop, at) in stops"
            :key="at"
            class="relative inline-flex"
        >
            <ColourChip
                :colour="stop.color"
                :label="`Colour ${at + 1} of ${of}`"
                :side="beside"
                :swatch="stop.color"
                @pick="recolour(at, $event)"
            />
            <Tip
                v-if="stops.length > 2 && at > 0 && at < stops.length - 1"
                text="Take this colour out"
            >
                <button
                    type="button"
                    class="bg-background absolute -top-1.5 -right-1.5 rounded-full p-0.5"
                    aria-label="Take this colour out"
                    @click="drop(at)"
                >
                    <X :size="9" />
                </button>
            </Tip>
        </span>
        <Tip v-if="stops.length < 6" :text="`Another colour in ${of}`">
            <button
                type="button"
                class="hover:bg-muted rounded-md border p-1"
                :aria-label="`Another colour in ${of}`"
                data-test="look-add-stop"
                @click="add"
            >
                <Plus :size="13" />
            </button>
        </Tip>
        <span
            class="inspector-chip ml-auto w-12"
            :style="{ background: preview }"
        />
    </div>
</template>
