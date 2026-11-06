<script setup lang="ts">
import { ChevronDown, Drum } from '@lucide/vue';
import { useElementSize, useScroll } from '@vueuse/core';
import { computed, ref, useTemplateRef } from 'vue';
import { toast } from 'vue-sonner';
import { Button } from '@/components/ui/button';
import {
    DropdownMenu,
    DropdownMenuCheckboxItem,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuSeparator,
    DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import type { StudioPlan } from '../composables/useStudio';
import { PATTERNS, writePattern } from '../lib/patterns';
import { DRUMS, songBeats } from '../lib/song';
import type { SongContent, Track } from '../lib/song';
import { changeByTap } from '../lib/tap';
import type { TapDoes } from '../lib/tap';
import BarRuler from './BarRuler.vue';
import Playhead from './Playhead.vue';
import TapMenu from './TapMenu.vue';

// A drum track as steps: a row a drum, a column a sixteenth, a beat's four
// together and each bar marked. A step tapped puts a hit there or takes it
// away (a tap, so a finger can still scroll it); with Shift held, a loud
// one. A drum's name tapped is heard. The step the song is on is lit while
// it plays (Playhead). A pattern to start from fills every bar, the last a
// fill if asked (lib/patterns.ts). Only the steps in view are drawn, so a
// long song opens and edits as quickly as a short one.
const props = defineProps<{
    track: Track;
    content: SongContent;
    studio: StudioPlan;
    editable: boolean;
}>();

const emit = defineEmits<{ hear: [p: number] }>();

const fill = ref(true);
const tapDoes = ref<TapDoes>('hit');

/**
 * A pattern written into the bars that go round when some are picked on the
 * ruler, else into every bar; what was in those bars before is replaced.
 */
const usePattern = (at: number) => {
    const { beats, bars } = props.content;
    const range = props.studio.loop.value;
    const fromBar = range ? range[0] / beats + 1 : 1;
    const toBar = range ? range[1] / beats : bars;
    const from = (fromBar - 1) * beats;
    const to = toBar * beats;

    props.track.notes = [
        ...(props.track.notes ?? []).filter(
            (note) => note.t < from || note.t >= to,
        ),
        ...writePattern(PATTERNS[at], beats, toBar, fill.value, fromBar),
    ];
    toast.success(
        `${PATTERNS[at].name} in ${range ? `bars ${fromBar}–${toBar}` : 'every bar'}. Ctrl+Z takes it back.`,
    );
};

/** A step's width. */
const STEP = 26;

const steps = computed(() => songBeats(props.content) * 4);

// The steps in view, and a bar's worth either side
const scroller = useTemplateRef<HTMLElement>('scroller');
const { x } = useScroll(scroller);
const { width: seen } = useElementSize(scroller);
const shown = computed(() => {
    const first = Math.max(0, Math.floor(x.value / STEP) - 16);
    const last = Math.min(
        steps.value,
        Math.ceil((x.value + Math.max(seen.value, 800)) / STEP) + 16,
    );

    return Array.from(
        { length: Math.max(0, last - first) },
        (_, i) => first + i,
    );
});

// Each hit by drum and step, to find it at once
const hits = computed(() => {
    const found = new Map<string, number>();

    (props.track.notes ?? []).forEach((note, at) =>
        found.set(`${note.p}:${Math.round(note.t * 4)}`, at),
    );

    return found;
});

const toggle = (p: number, step: number, loud: boolean) => {
    if (!props.editable) {
        return;
    }

    const notes = props.track.notes ?? (props.track.notes = []);
    const at = hits.value.get(`${p}:${step}`);

    // Changing a hit that is there, not adding or taking one away
    if (tapDoes.value !== 'hit') {
        const hit = at === undefined ? undefined : notes[at];

        if (hit) {
            changeByTap(hit, tapDoes.value);
        }

        return;
    }

    if (at === undefined) {
        notes.push({ p, t: step / 4, d: 0.25, v: loud ? 1 : 0.8 });
        emit('hear', p);
    } else {
        notes.splice(at, 1);
    }
};

const chanceAt = (p: number, step: number) => {
    const at = hits.value.get(`${p}:${step}`);
    const chance =
        at === undefined ? undefined : props.track.notes?.[at]?.chance;

    return chance === undefined ? undefined : Math.round(chance * 100);
};

const velocity = (p: number, step: number) => {
    const at = hits.value.get(`${p}:${step}`);

    return at === undefined ? null : (props.track.notes?.[at]?.v ?? 0.8);
};
</script>

<template>
    <div v-if="editable" class="mb-2 flex flex-wrap items-center gap-2">
        <TapMenu v-model="tapDoes" />
        <DropdownMenu>
            <DropdownMenuTrigger as-child>
                <Button variant="outline" size="sm" data-test="music-pattern">
                    <Drum /> A pattern to start from <ChevronDown />
                </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start">
                <DropdownMenuItem
                    v-for="(pattern, at) in PATTERNS"
                    :key="pattern.name"
                    :data-pattern="pattern.name"
                    data-test="music-pattern-pick"
                    @select="usePattern(at)"
                >
                    {{ pattern.name }}
                </DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuCheckboxItem v-model="fill" @select.prevent>
                    A fill in the last bar
                </DropdownMenuCheckboxItem>
            </DropdownMenuContent>
        </DropdownMenu>
    </div>
    <div
        ref="scroller"
        class="overflow-x-auto rounded-lg border"
        data-test="music-steps"
    >
        <div class="relative w-max">
            <div class="flex">
                <div
                    class="bg-background sticky left-0 z-10 w-12 shrink-0 border-r border-b"
                />
                <BarRuler
                    :bars="content.bars"
                    :beats="content.beats"
                    :px="STEP * 4"
                    :start="studio.startAt.value"
                    :loop="studio.loop.value"
                    :sections="content.sections"
                    @seek="studio.seek"
                    @loop="studio.loopRange"
                />
            </div>
            <div v-for="drum in DRUMS" :key="drum.p" class="flex h-7">
                <button
                    type="button"
                    class="bg-background text-muted-foreground hover:text-foreground sticky left-0 z-10 flex w-12 shrink-0 cursor-pointer items-center border-r px-1.5 text-xs font-semibold"
                    :title="drum.name"
                    :aria-label="`Hear the ${drum.name.toLowerCase()}`"
                    @pointerdown="emit('hear', drum.p)"
                >
                    {{ drum.short }}
                </button>
                <!-- Beats shaded by turns, bars marked; the steps in view on top -->
                <div
                    class="relative shrink-0"
                    :style="{
                        width: `${steps * STEP}px`,
                        backgroundImage: `repeating-linear-gradient(to right, color-mix(in oklab, var(--foreground) 30%, transparent) 0 1px, transparent 1px ${STEP * 4 * content.beats}px), repeating-linear-gradient(to right, var(--border) 0 1px, transparent 1px ${STEP * 4}px, color-mix(in oklab, var(--muted) 40%, transparent) ${STEP * 4}px ${STEP * 8}px)`,
                    }"
                >
                    <button
                        v-for="step in shown"
                        :key="step"
                        type="button"
                        class="absolute top-0 flex h-7 touch-manipulation items-center justify-center"
                        :style="{
                            left: `${step * STEP}px`,
                            width: `${STEP}px`,
                        }"
                        :aria-label="`${drum.name}, step ${step + 1}`"
                        :data-chance="chanceAt(drum.p, step)"
                        :aria-pressed="velocity(drum.p, step) !== null"
                        :disabled="!editable"
                        data-test="music-step"
                        :data-drum="drum.p"
                        :data-step="step"
                        @click="toggle(drum.p, step, $event.shiftKey)"
                    >
                        <span
                            class="size-[18px] rounded-sm"
                            :class="
                                velocity(drum.p, step) === null
                                    ? 'bg-muted'
                                    : (velocity(drum.p, step) ?? 0) >= 0.95
                                      ? 'bg-orange-600'
                                      : (velocity(drum.p, step) ?? 0) < 0.38
                                        ? 'bg-orange-200 dark:bg-orange-900'
                                        : 'bg-orange-400'
                            "
                        />
                    </button>
                </div>
            </div>
            <Playhead
                :studio="studio"
                :px="STEP * 4"
                from="3rem"
                :step="0.25"
            />
        </div>
    </div>
</template>
