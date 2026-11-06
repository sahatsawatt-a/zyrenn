<script setup lang="ts">
import { Paintbrush, PenTool } from '@lucide/vue';
import {
    Popover,
    PopoverContent,
    PopoverTrigger,
} from '@/components/ui/popover';
import DeckSettings from '../deck/DeckSettings.vue';
import type { Deck } from '../deck/deck';
import { SNAP_STEPS, snapGrid } from '../canvas/useSnapGrid';
import StylePicker from './StylePicker.vue';

// The panel with nothing selected: how to start, and what goes for the whole
// board -- every shape in one colour set and style, the hand-drawn look, and
// the deck its frames make.
defineProps<{
    itemCount: number;
    frameCount: number;
    deck?: Deck | null;
    deckReady?: boolean;
    beside: 'top' | 'left';
    // Whether anything on it is drawn as by hand
    sketched?: boolean;
    noSketch?: boolean;
    noRestyle?: boolean;
}>();
const emit = defineEmits<{
    'restyle-board': [choice: { set: string; style: string }];
    deck: [deck: Deck | null];
    'restyle-deck': [deck?: Deck | null];
    sketch: [on: boolean];
}>();
</script>

<template>
    <div class="inspector-body">
        <p class="inspector-hint">
            Pick a tool from the bar below and drag it out on the canvas, or
            click something to change its colour, size and stacking.
        </p>

        <!-- Everything at once: one colour set, one style -->
        <Popover v-if="itemCount && !noRestyle">
            <PopoverTrigger as-child>
                <button
                    type="button"
                    class="inspector-wide"
                    title="Put every shape on the board in one colour set and style"
                    data-test="restyle-board"
                >
                    <Paintbrush class="size-3.5" />
                    Restyle the board
                </button>
            </PopoverTrigger>
            <PopoverContent
                :side="beside"
                align="start"
                :collision-padding="8"
                class="w-72 p-3"
            >
                <StylePicker
                    board
                    @pick="
                        emit('restyle-board', {
                            set: $event.set,
                            style: $event.style,
                        })
                    "
                />
            </PopoverContent>
        </Popover>

        <!-- Everything drawn as by hand and written in a hand, or crisp -->
        <button
            v-if="itemCount && !noSketch"
            type="button"
            class="inspector-wide"
            :title="
                sketched
                    ? 'Crisp lines and plain type across the board'
                    : 'Sketchy lines and handwriting across the board, as a rough wireframe'
            "
            data-test="sketch-board"
            @click="emit('sketch', !sketched)"
        >
            <PenTool class="size-3.5" />
            {{ sketched ? 'Crisp look for the board' : 'Sketch the board' }}
        </button>

        <!-- Dragging kept to a grid, for exact layouts: off unless chosen -->
        <div
            class="flex flex-wrap items-center gap-1 text-xs"
            data-test="snap-grid"
        >
            <span class="text-muted-foreground mr-1">Snap to a grid</span>
            <button
                v-for="step in SNAP_STEPS"
                :key="step"
                type="button"
                class="rounded-full border px-2 py-0.5"
                :class="
                    snapGrid === step
                        ? 'bg-primary text-primary-foreground border-transparent'
                        : 'hover:bg-accent'
                "
                :aria-pressed="snapGrid === step"
                :data-test="`snap-${step}`"
                @click="snapGrid = step"
            >
                {{ step ? step : 'Off' }}
            </button>
        </div>

        <!-- The slides' look, and what is written on each -->
        <DeckSettings
            v-if="frameCount && deckReady"
            :deck="deck ?? null"
            :side="beside"
            @update="emit('deck', $event)"
            @restyle="emit('restyle-deck', $event)"
        />
    </div>
</template>
