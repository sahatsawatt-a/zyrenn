<script setup lang="ts">
import { computed, ref } from 'vue';

// The song's bars, numbered along the top of what shows it -- every bar,
// or every second, fourth, eighth when they are narrow -- with where Play
// starts marked, and the bars it goes round shaded. Tapped, Play starts
// from that bar; dragged across, those bars go round, to play one part
// again and again. Tall enough for a finger on a phone.
const props = withDefaults(
    defineProps<{
        bars: number;
        beats: number;
        /** A beat's width. */
        px: number;
        /** Where Play starts, in beats. */
        start?: number;
        /** The beats it goes round, or null for the whole song. */
        loop?: [number, number] | null;
        /** The song's parts, each from a bar (from 1). */
        sections?: { bar: number; name: string }[];
    }>(),
    { start: 0, loop: null, sections: () => [] },
);

const emit = defineEmits<{
    seek: [beat: number];
    loop: [range: [number, number] | null];
}>();

const barWidth = computed(() => props.beats * props.px);
// Numbers at least 28 px apart
const every = computed(() => {
    let n = 1;

    while (n * barWidth.value < 28) {
        n *= 2;
    }

    return n;
});
const numbered = computed(() =>
    Array.from(
        { length: Math.ceil(props.bars / every.value) },
        (_, i) => i * every.value,
    ),
);

// ---- a tap, or a drag across bars ----
const dragging = ref<[number, number] | null>(null);

const barAt = (event: PointerEvent) => {
    const box = (event.currentTarget as HTMLElement).getBoundingClientRect();

    return Math.max(
        0,
        Math.min(
            props.bars - 1,
            Math.floor((event.clientX - box.left) / barWidth.value),
        ),
    );
};

const down = (event: PointerEvent) => {
    (event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
    const bar = barAt(event);
    dragging.value = [bar, bar];
};

const move = (event: PointerEvent) => {
    if (dragging.value) {
        dragging.value = [dragging.value[0], barAt(event)];
    }
};

const up = (event: PointerEvent) => {
    if (!dragging.value) {
        return;
    }

    // Where it was let go, whether or not a move was heard on the way there
    const from = dragging.value[0];
    const to = barAt(event);
    dragging.value = null;

    if (from === to) {
        emit('seek', from * props.beats);

        return;
    }

    emit('loop', [
        Math.min(from, to) * props.beats,
        (Math.max(from, to) + 1) * props.beats,
    ]);
};

/** A section's bars, as beats, to go round: to the next section or the end. */
const sectionBeats = (at: number): [number, number] => {
    const next = props.sections[at + 1]?.bar ?? props.bars + 1;

    return [
        (props.sections[at].bar - 1) * props.beats,
        (next - 1) * props.beats,
    ];
};

// What is shaded: the drag as it goes, else the bars that go round
const shaded = computed(() => {
    if (dragging.value && dragging.value[0] !== dragging.value[1]) {
        const [a, b] = dragging.value;

        return [
            Math.min(a, b) * props.beats,
            (Math.max(a, b) + 1) * props.beats,
        ];
    }

    return props.loop;
});
</script>

<template>
    <div
        class="text-muted-foreground relative h-7 shrink-0 cursor-pointer touch-none border-b text-[10px] select-none sm:h-5"
        :style="{ width: `${bars * barWidth}px` }"
        role="slider"
        aria-label="Play from bar; drag across bars to go round them"
        :aria-valuenow="Math.floor(start / beats) + 1"
        :aria-valuemin="1"
        :aria-valuemax="bars"
        data-test="music-ruler"
        @pointerdown="down"
        @pointermove="move"
        @pointerup="up"
        @pointercancel="dragging = null"
    >
        <div
            v-if="shaded"
            class="bg-primary/20 border-primary/50 absolute inset-y-0 border-x"
            :style="{
                left: `${shaded[0] * px}px`,
                width: `${(shaded[1] - shaded[0]) * px}px`,
            }"
            data-test="music-loop"
        />
        <span
            v-for="bar in numbered"
            :key="bar"
            class="absolute top-0 h-full border-l pl-0.5 leading-7 sm:leading-5"
            :style="{ left: `${bar * barWidth}px` }"
            >{{ bar + 1 }}</span
        >
        <!-- The parts: tapped, played from; tapped twice, gone round -->
        <button
            v-for="(section, at) in sections"
            :key="`${section.bar}-${section.name}`"
            type="button"
            class="bg-primary text-primary-foreground absolute top-0.5 z-[1] max-w-28 truncate rounded px-1 text-[10px] leading-4 font-medium"
            :style="{ left: `${(section.bar - 1) * barWidth + 2}px` }"
            :title="`${section.name}: tap to play from here, twice to go round it`"
            data-test="music-section-mark"
            @pointerdown.stop
            @click.stop="emit('seek', (section.bar - 1) * beats)"
            @dblclick.stop="emit('loop', sectionBeats(at))"
        >
            {{ section.name }}
        </button>
        <span
            class="border-t-primary absolute top-0 size-0 border-x-[6px] border-t-[8px] border-x-transparent"
            :style="{ left: `${start * px - 6}px` }"
            data-test="music-start"
        />
    </div>
</template>
