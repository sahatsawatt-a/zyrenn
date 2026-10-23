<script setup lang="ts">
import {
    Copy,
    Magnet,
    Move3d,
    Plus,
    Redo2,
    Rotate3d,
    Scaling,
    Trash2,
    Undo2,
} from '@lucide/vue';
import type { Component } from 'vue';
import { computed, watch } from 'vue';
import Tip from '@/components/common/Tip.vue';
import { Button } from '@/components/ui/button';
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuLabel,
    DropdownMenuRadioGroup,
    DropdownMenuRadioItem,
    DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Switch } from '@/components/ui/switch';
import type { DesignPlan } from '../composables/useDesign';
import type { HandleMode } from '../composables/useHandles';
import type { BasicShape } from '../lang/parse';
import { SHAPE_PALETTE } from '../lib/shapes';

// The tools for changing a design by hand, over its preview: whether a drag
// on the chosen part moves, turns or sizes it; what a move snaps to; a new
// shape; a step back or on again; and, for the part chosen, a hole or not,
// a copy, or away with it.
// Small enough for a phone: pictures, each said in its tip.
const props = defineProps<{ plan: DesignPlan }>();
const mode = defineModel<HandleMode>('mode', { required: true });
const snap = defineModel<number>('snap', { required: true });

const MODES: { value: HandleMode; label: string; icon: Component }[] = [
    { value: 'move', label: 'Move', icon: Move3d },
    { value: 'turn', label: 'Turn', icon: Rotate3d },
    { value: 'size', label: 'Size', icon: Scaling },
];

const SHAPES = SHAPE_PALETTE;

/** What a move or a size may snap to, in the design's own units. */
const SNAPS = {
    mm: [0, 0.5, 1, 5, 10],
    cm: [0, 0.1, 0.5, 1, 5],
    m: [0, 0.01, 0.05, 0.1, 0.5],
} as const;

const units = computed(() => props.plan.read.value.settings.units);
const snaps = computed(() => SNAPS[units.value]);

// A design changed to other units snaps by those units' middle step
watch(units, (now) => (snap.value = SNAPS[now][2]), { immediate: true });

const emit = defineEmits<{ added: [] }>();

/** A new shape, and the preview told so, to show all of it again. */
const add = (kind: BasicShape) => {
    props.plan.add(kind);
    emit('added');
};

const chosen = computed(() =>
    props.plan.read.value.parts.find(
        (part) => part.name === props.plan.selected.value,
    ),
);
</script>

<template>
    <div class="flex flex-wrap items-center gap-1.5" data-test="hand-tools">
        <div class="tool-group" role="radiogroup" aria-label="A drag">
            <Tip
                v-for="option in MODES"
                :key="option.value"
                :text="option.label"
            >
                <button
                    type="button"
                    role="radio"
                    class="tool"
                    :class="{ 'is-on': mode === option.value }"
                    :aria-checked="mode === option.value"
                    :aria-label="option.label"
                    :data-test="`hand-${option.value}`"
                    @click="mode = option.value"
                >
                    <component :is="option.icon" class="size-4" />
                </button>
            </Tip>
        </div>

        <div class="tool-group" role="group" aria-label="Undo">
            <Tip text="Undo (Ctrl+Z)">
                <button
                    type="button"
                    class="tool"
                    aria-label="Undo"
                    data-test="hand-undo"
                    :disabled="!plan.canUndo.value"
                    @click="plan.undo()"
                >
                    <Undo2 class="size-4" />
                </button>
            </Tip>
            <Tip text="Redo (Ctrl+Shift+Z)">
                <button
                    type="button"
                    class="tool"
                    aria-label="Redo"
                    data-test="hand-redo"
                    :disabled="!plan.canRedo.value"
                    @click="plan.redo()"
                >
                    <Redo2 class="size-4" />
                </button>
            </Tip>
        </div>

        <Tip text="Add a shape">
            <span class="inline-flex">
                <DropdownMenu>
                    <DropdownMenuTrigger as-child>
                        <Button
                            variant="outline"
                            size="icon"
                            class="bg-background/80 size-8 backdrop-blur"
                            aria-label="Add a shape"
                            data-test="hand-add"
                        >
                            <Plus class="size-4" />
                        </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="start" class="w-44">
                        <DropdownMenuItem
                            v-for="shape in SHAPES"
                            :key="shape.kind"
                            :data-test="`hand-add-${shape.kind}`"
                            @select="add(shape.kind)"
                        >
                            <component :is="shape.icon" class="size-4" />
                            {{ shape.label }}
                        </DropdownMenuItem>
                    </DropdownMenuContent>
                </DropdownMenu>
            </span>
        </Tip>

        <Tip
            :text="snap ? `Moves snap to ${snap} ${units}` : 'Moves don’t snap'"
        >
            <span class="inline-flex">
                <DropdownMenu>
                    <DropdownMenuTrigger as-child>
                        <Button
                            variant="outline"
                            size="sm"
                            class="bg-background/80 h-8 gap-1 px-2 text-xs backdrop-blur"
                            aria-label="Snap"
                            data-test="hand-snap"
                        >
                            <Magnet class="size-3.5" />
                            {{ snap ? `${snap}` : 'off' }}
                        </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="start" class="w-40">
                        <DropdownMenuLabel
                            >Moves and sizes snap to</DropdownMenuLabel
                        >
                        <DropdownMenuRadioGroup
                            :model-value="String(snap)"
                            @update:model-value="snap = Number($event)"
                        >
                            <DropdownMenuRadioItem
                                v-for="option in snaps"
                                :key="option"
                                :value="String(option)"
                            >
                                {{ option ? `${option} ${units}` : 'Nothing' }}
                            </DropdownMenuRadioItem>
                        </DropdownMenuRadioGroup>
                    </DropdownMenuContent>
                </DropdownMenu>
            </span>
        </Tip>

        <!-- The part chosen -->
        <div
            v-if="chosen"
            class="tool-group gap-1 pl-2"
            data-test="hand-chosen"
        >
            <span class="max-w-24 truncate text-xs font-medium">{{
                chosen.name
            }}</span>
            <label class="flex items-center gap-1 px-1 text-xs">
                <Switch
                    :model-value="chosen.hole"
                    data-test="hand-hole"
                    @update:model-value="plan.toggleHole(chosen.name)"
                />
                Hole
            </label>
            <Tip text="A copy beside it">
                <button
                    type="button"
                    class="tool"
                    aria-label="Copy"
                    data-test="hand-copy"
                    @click="plan.duplicate(chosen.name)"
                >
                    <Copy class="size-4" />
                </button>
            </Tip>
            <Tip text="Take it away">
                <button
                    type="button"
                    class="tool"
                    aria-label="Take it away"
                    data-test="hand-remove"
                    @click="plan.remove(chosen.name)"
                >
                    <Trash2 class="size-4" />
                </button>
            </Tip>
        </div>
    </div>
</template>

<style scoped>
.tool-group {
    display: flex;
    align-items: center;
    height: 2rem;
    padding: 0.125rem;
    border: 1px solid var(--border);
    border-radius: var(--radius-md);
    background-color: color-mix(in oklab, var(--background) 80%, transparent);
    backdrop-filter: blur(8px);
}

.tool {
    display: flex;
    align-items: center;
    justify-content: center;
    width: 1.75rem;
    height: 1.625rem;
    border-radius: calc(var(--radius-md) - 2px);
    color: var(--muted-foreground);
    cursor: pointer;
}
.tool:hover {
    color: var(--foreground);
}
.tool:disabled {
    opacity: 0.4;
    cursor: default;
}
.tool.is-on {
    background-color: var(--primary);
    color: var(--primary-foreground);
}
</style>
