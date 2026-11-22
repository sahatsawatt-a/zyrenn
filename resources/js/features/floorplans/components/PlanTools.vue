<script setup lang="ts">
// A floor plan's own tools, along the top of its board (#140): walls, a room
// as a box of walls, a door, a window, a stair; a fence drawn corner to
// corner and a zone dragged out; the catalogue of things to put in; which
// storey is drawn on; the house's sizes; and the house in 3D beside it.
// Each says what it is: a plan is drawn by people who don't know the icons.
import {
    Armchair,
    Box,
    DoorOpen,
    Fence,
    Footprints,
    Grid2x2,
    Layers,
    Milestone,
    PersonStanding,
    Ruler,
    Square,
    SquareDashed,
    StretchHorizontal,
} from '@lucide/vue';
import type { Component } from 'vue';
import { computed } from 'vue';
import Tip from '@/components/common/Tip.vue';
import {
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
    SelectValue,
} from '@/components/ui/select';
import type { Tool } from '@/features/boards/model/items';
import { PLAN_WALKER, ZONE } from '../furniture';
import type { Storey } from '../model';
import type { WallType } from '../usePlanEditing';

const props = defineProps<{
    tool: Tool;
    storey: string;
    storeys: Storey[];
    wallType: WallType;
    piece: string;
    dimensions: boolean;
    /** The house in 3D beside the plan. */
    house: boolean;
    /** The catalogue of things to put in, down the left. */
    library: boolean;
    /** The phase it is seen as built by; null, all of it. */
    phase?: number | null;
    /** How many phases it is built in. */
    phases?: number;
    /** The walker picked up: the next tap on the plan is where the 3D walks from. */
    walker?: boolean;
    editable: boolean;
    compact?: boolean;
    /** Short of room: each name under its tool, not beside it. */
    stacked?: boolean;
}>();

const emit = defineEmits<{
    'update:tool': [tool: Tool];
    'update:storey': [id: string];
    'update:wallType': [type: WallType];
    'update:piece': [id: string];
    'update:dimensions': [on: boolean];
    'update:house': [on: boolean];
    'update:phase': [phase: number | null];
    'update:walker': [on: boolean];
    library: [];
}>();

type Entry = {
    key: string;
    label: string;
    tip: string;
    icon: Component;
    tool: Tool;
    /** A piece the furniture tool draws, for a tool that is one. */
    piece?: string;
};

const TOOLS: Entry[] = [
    {
        key: 'wall',
        tool: 'wall',
        label: 'Wall',
        tip: 'Walls: click corner to corner; type a length and Enter; Esc to stop',
        icon: StretchHorizontal,
    },
    {
        key: 'room',
        tool: 'room',
        label: 'Room',
        tip: 'A room: drag a box of walls',
        icon: Square,
    },
    {
        key: 'door',
        tool: 'door',
        label: 'Door',
        tip: 'A door: click a wall, on the side it opens to',
        icon: DoorOpen,
    },
    {
        key: 'window',
        tool: 'window',
        label: 'Window',
        tip: 'A window: click a wall',
        icon: Grid2x2,
    },
    {
        key: 'stair',
        tool: 'stair',
        label: 'Stair',
        tip: 'A stair: click, or drag its length and width',
        icon: Footprints,
    },
    {
        key: 'fence',
        tool: 'fence',
        piece: 'fence',
        label: 'Fence',
        tip: 'A fence: click corner to corner round the site; Esc to stop. Its corners stay joined; drop a gate from Things on it',
        icon: Fence,
    },
    {
        key: 'zone',
        tool: 'furniture',
        piece: ZONE,
        label: 'Zone',
        tip: 'A zone: drag out an area and name it -- what is in it is grouped under it in the layers',
        icon: SquareDashed,
    },
];

const isOn = (entry: Entry) =>
    props.tool === entry.tool && (!entry.piece || props.piece === entry.piece);

const pick = (entry: Entry) => {
    if (isOn(entry)) {
        emit('update:tool', 'select');

        return;
    }

    if (entry.piece) {
        emit('update:piece', entry.piece);
    }

    emit('update:tool', entry.tool);
};

// Walls are drawn as outside or inside ones: said while drawing them
const walling = computed(() => props.tool === 'wall' || props.tool === 'room');

const ordered = computed(() =>
    [...props.storeys].sort((a, b) => b.elevation - a.elevation),
);
</script>

<template>
    <div
        class="board-pill plan-tools"
        :class="{ 'is-compact': compact, 'is-stacked': stacked && !compact }"
        data-test="plan-tools"
    >
        <template v-if="editable">
            <template v-for="entry in TOOLS" :key="entry.key">
                <Tip :text="entry.tip">
                    <button
                        type="button"
                        class="board-zoom plan-tool"
                        :class="{ 'is-on': isOn(entry) }"
                        :aria-label="entry.label"
                        :aria-pressed="isOn(entry)"
                        :data-test="`plan-tool-${entry.key}`"
                        @click="pick(entry)"
                    >
                        <component :is="entry.icon" class="size-4" />
                        <span v-if="!compact" class="plan-tool-label">{{
                            entry.label
                        }}</span>
                    </button>
                </Tip>

                <!-- Drawing walls: outside ones or inside ones -->
                <div
                    v-if="entry.key === 'wall' && walling"
                    class="plan-wall-type"
                    role="group"
                    aria-label="New walls are"
                    data-test="plan-wall-type"
                    :data-value="wallType"
                >
                    <button
                        v-for="type in ['exterior', 'interior'] as const"
                        :key="type"
                        type="button"
                        :class="{ 'is-on': wallType === type }"
                        :aria-pressed="wallType === type"
                        :data-test="`plan-wall-${type}`"
                        @click="emit('update:wallType', type)"
                    >
                        {{ type === 'exterior' ? 'Outside' : 'Inside' }}
                    </button>
                </div>
            </template>

            <span class="plan-divider" />

            <Tip text="Things to put in: furniture, racks, parking, trees…">
                <button
                    type="button"
                    class="board-zoom plan-tool"
                    :class="{ 'is-on': library }"
                    aria-label="Things"
                    :aria-pressed="library"
                    data-test="plan-library"
                    @click="emit('library')"
                >
                    <Armchair class="size-4" />
                    <span v-if="!compact" class="plan-tool-label">Things</span>
                </button>
            </Tip>

            <span v-if="!compact" class="plan-divider" />
        </template>

        <Select
            :model-value="storey"
            @update:model-value="emit('update:storey', String($event))"
        >
            <SelectTrigger
                size="sm"
                class="h-7 gap-1 border-0 px-1.5 text-xs shadow-none"
                :class="compact ? 'max-w-24' : 'max-w-36'"
                aria-label="Storey"
                data-test="plan-storey"
                :data-value="storey"
            >
                <Layers class="size-3.5" />
                <SelectValue />
            </SelectTrigger>
            <SelectContent>
                <SelectItem
                    v-for="one in ordered"
                    :key="one.id"
                    :value="one.id"
                    >{{ one.name }}</SelectItem
                >
            </SelectContent>
        </Select>

        <!-- Built in phases: seen as it stands after one, or whole -->
        <Select
            v-if="(phases ?? 1) > 1"
            :model-value="
                phase === null || phase === undefined ? 'all' : String(phase)
            "
            @update:model-value="
                emit('update:phase', $event === 'all' ? null : Number($event))
            "
        >
            <SelectTrigger
                size="sm"
                class="h-7 gap-1 border-0 px-1.5 text-xs shadow-none"
                aria-label="Phase"
                data-test="plan-phase"
                :data-value="phase ?? 'all'"
            >
                <Milestone class="size-3.5" />
                <SelectValue />
            </SelectTrigger>
            <SelectContent>
                <SelectItem value="all">All phases</SelectItem>
                <SelectItem
                    v-for="one in phases"
                    :key="one"
                    :value="String(one)"
                    >{{
                        one === 1 ? 'Phase 1' : `Up to phase ${one}`
                    }}</SelectItem
                >
            </SelectContent>
        </Select>

        <Tip v-if="!compact" text="The house's overall sizes">
            <button
                type="button"
                class="board-zoom"
                :class="{ 'is-on': dimensions }"
                aria-label="Sizes"
                :aria-pressed="dimensions"
                data-test="plan-dimensions"
                @click="emit('update:dimensions', !dimensions)"
            >
                <Ruler class="size-4" />
            </button>
        </Tip>

        <!-- The walker: dropped on the plan, the 3D opens walking from there -->
        <Tip
            text="Walk in 3D from a spot: drag me onto the plan, or tap me and then the plan"
        >
            <button
                type="button"
                class="board-zoom plan-walker"
                :class="{ 'is-on': walker }"
                aria-label="Walk from a spot"
                :aria-pressed="!!walker"
                draggable="true"
                data-test="plan-walker"
                @click="emit('update:walker', !walker)"
                @dragstart="
                    (event: DragEvent) => {
                        event.dataTransfer?.setData(PLAN_WALKER, '1');
                        event.dataTransfer!.effectAllowed = 'copy';
                    }
                "
            >
                <PersonStanding class="size-4" />
            </button>
        </Tip>

        <Tip text="The house in 3D, beside the plan">
            <button
                type="button"
                class="board-zoom plan-3d"
                :class="{ 'is-on': house }"
                aria-label="3D"
                :aria-pressed="house"
                data-test="plan-3d"
                @click="emit('update:house', !house)"
            >
                <Box class="size-4" />
                <span class="text-xs">3D</span>
            </button>
        </Tip>
    </div>
</template>

<style scoped>
.plan-tools {
    position: static;
    max-width: calc(100vw - 2rem);
    overflow-x: auto;
    scrollbar-width: none;
}

.plan-tools.is-compact {
    gap: 0;
}

/* On a phone, the way to the 3D comes first, where it can't scroll away */
.plan-tools.is-compact :deep(.plan-3d) {
    order: -1;
}

.plan-tool {
    width: auto;
    min-width: 2rem;
    height: 2rem;
    gap: 0.3rem;
    padding: 0 0.45rem;
}

.plan-tool-label {
    font-size: 0.75rem;
    white-space: nowrap;
}

/* Between two open panels: names under the tools, so they all still fit */
.plan-tools.is-stacked {
    gap: 0;
}

.plan-tools.is-stacked .plan-tool {
    flex-direction: column;
    gap: 1px;
    height: 2.5rem;
    min-width: 2.6rem;
    padding: 0 0.25rem;
}

.plan-tools.is-stacked .plan-tool-label {
    font-size: 0.625rem;
    line-height: 1;
}

.plan-wall-type {
    display: inline-flex;
    flex: none;
    margin: 0 0.15rem;
    padding: 2px;
    border-radius: 0.5rem;
    background-color: var(--muted);
}

.plan-wall-type button {
    padding: 0 0.45rem;
    height: 1.6rem;
    border-radius: 0.4rem;
    font-size: 0.7rem;
    color: var(--muted-foreground);
}

.plan-wall-type button.is-on {
    background-color: var(--background);
    color: var(--foreground);
    box-shadow: 0 1px 2px rgb(15 23 42 / 0.12);
}

.plan-walker {
    cursor: grab;
    color: #d97706;
}

.plan-walker.is-on {
    background-color: #fef3c7;
}

.plan-divider {
    flex: none;
    width: 1px;
    height: 1.25rem;
    margin: 0 0.15rem;
    background-color: var(--border);
}
</style>
