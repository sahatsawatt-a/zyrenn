<script setup lang="ts">
// Down the left of a floor plan (#140): the things to put in it, looked
// through and picked before they go down -- searched, by group, each drawn
// as it looks in 3D and as the plan draws it -- the room types to put down
// (#187), and the plan's layers, by zone and by room.
import { PanelLeftClose, Search } from '@lucide/vue';
import { computed, ref } from 'vue';
import Tip from '@/components/common/Tip.vue';
import { Input } from '@/components/ui/input';
import LayersPanel from '@/features/boards/canvas/LayersPanel.vue';
import type { Item } from '@/features/boards/model/items';
import type { PlanShape } from '../context';
import { FURNITURE_GROUPS, PIECES, PLAN_PIECE, pieceOf } from '../furniture';
import type { FurnitureGroup } from '../furniture';
import { planLayers, planName } from '../layers';
import { useRoomTypes } from '../useRoomTypes';
import PieceThumb from './PieceThumb.vue';
import RoomTypesTab from './RoomTypesTab.vue';

const props = defineProps<{
    tab: 'things' | 'rooms' | 'layers';
    items: Item[];
    selection: string[];
    storey: string;
    shape: PlanShape;
    /** The piece about to be put down, if one is. */
    armed: string | null;
    editable: boolean;
}>();

const emit = defineEmits<{
    'update:tab': [tab: 'things' | 'rooms' | 'layers'];
    choose: [id: string];
    select: [{ id: string; add: boolean }];
    move: [{ id: string; index: number }];
    toggle: [{ id: string; field: 'hidden' | 'locked' | 'pdfHidden' }];
    close: [];
}>();

// The plan's room types, where the canvas gives them
const roomTypes = useRoomTypes();

// -------------------------------------------------------------- Things
const search = ref('');
const group = ref<FurnitureGroup | 'All'>('Site');

const shown = computed(() => {
    const words = search.value.trim().toLowerCase();

    // A zone is a tool of its own along the top
    const all = PIECES.filter((piece) => piece.id !== 'zone');

    if (words) {
        return all.filter((piece) =>
            `${piece.label} ${piece.id} ${piece.group}`
                .toLowerCase()
                .includes(words),
        );
    }

    return group.value === 'All'
        ? all
        : all.filter((piece) => piece.group === group.value);
});

const hint = computed(() => {
    const piece = props.armed ? pieceOf(props.armed) : null;

    if (!piece) {
        return null;
    }

    return piece.draw === 'area'
        ? `Drag on the plan for the ${piece.label.toLowerCase()}'s size, or click for ${piece.width / 100} × ${piece.depth / 100} m.`
        : piece.draw === 'run'
          ? `Click corner to corner for the ${piece.label.toLowerCase()}; click the last corner again or Esc to stop. Its corners stay joined.`
          : piece.draw === 'gate'
            ? `Click on a fence to put the ${piece.label.toLowerCase()} in it.`
            : `Click on the plan to put the ${piece.label.toLowerCase()} down.`;
});

const sizeOf = (width: number, depth: number) =>
    width >= 100 || depth >= 100
        ? `${+(width / 100).toFixed(2)} × ${+(depth / 100).toFixed(2)} m`
        : `${width} × ${depth} cm`;

const dragStart = (event: DragEvent, id: string) => {
    event.dataTransfer?.setData(PLAN_PIECE, id);
    event.dataTransfer!.effectAllowed = 'copy';
};

// -------------------------------------------------------------- Layers
const groups = computed(() =>
    planLayers(props.items, props.storey, props.shape),
);
</script>

<template>
    <section class="plan-side" data-test="plan-side">
        <div class="plan-side-head">
            <div class="plan-side-tabs" role="tablist">
                <button
                    v-if="editable"
                    type="button"
                    role="tab"
                    :aria-selected="tab === 'things'"
                    :class="{ 'is-on': tab === 'things' }"
                    data-test="plan-side-things"
                    @click="emit('update:tab', 'things')"
                >
                    Things
                </button>
                <button
                    v-if="editable && roomTypes"
                    type="button"
                    role="tab"
                    :aria-selected="tab === 'rooms'"
                    :class="{ 'is-on': tab === 'rooms' }"
                    data-test="plan-side-rooms"
                    @click="emit('update:tab', 'rooms')"
                >
                    Rooms
                </button>
                <button
                    type="button"
                    role="tab"
                    :aria-selected="tab === 'layers'"
                    :class="{ 'is-on': tab === 'layers' }"
                    data-test="plan-side-layers"
                    @click="emit('update:tab', 'layers')"
                >
                    Layers
                </button>
            </div>
            <Tip text="Hide this panel">
                <button
                    type="button"
                    class="plan-side-close"
                    aria-label="Hide this panel"
                    data-test="layers-close"
                    @click="emit('close')"
                >
                    <PanelLeftClose class="size-4" />
                </button>
            </Tip>
        </div>

        <template v-if="tab === 'things' && editable">
            <label class="plan-side-search">
                <Search class="size-3.5 shrink-0" />
                <Input
                    v-model="search"
                    class="h-7 border-0 px-1 text-xs shadow-none focus-visible:ring-0"
                    placeholder="Search: rack, fence, bed…"
                    aria-label="Search the things"
                    data-test="plan-things-search"
                />
            </label>
            <div v-if="!search" class="plan-side-groups">
                <button
                    v-for="one in ['All', ...FURNITURE_GROUPS] as const"
                    :key="one"
                    type="button"
                    :class="{ 'is-on': group === one }"
                    :data-test="`plan-group-${one}`"
                    @click="group = one"
                >
                    {{ one }}
                </button>
            </div>
            <p v-if="hint" class="plan-side-hint" data-test="plan-things-hint">
                {{ hint }}
            </p>
            <div class="plan-side-things">
                <button
                    v-for="piece in shown"
                    :key="piece.id"
                    type="button"
                    class="plan-thing"
                    :class="{ 'is-on': armed === piece.id }"
                    draggable="true"
                    :title="`${piece.label}: click, then click on the plan -- or drag it there`"
                    :data-test="`plan-piece-${piece.id}`"
                    @click="emit('choose', piece.id)"
                    @dragstart="dragStart($event, piece.id)"
                >
                    <span class="plan-thing-picture">
                        <PieceThumb :id="piece.id" />
                    </span>
                    <span class="plan-thing-words">
                        <span class="plan-thing-name">{{ piece.label }}</span>
                        <span class="plan-thing-size">{{
                            piece.draw === 'area'
                                ? 'drag to size'
                                : piece.draw === 'run'
                                  ? 'draw along a line'
                                  : piece.draw === 'gate'
                                    ? 'on a fence'
                                    : sizeOf(piece.width, piece.depth)
                        }}</span>
                    </span>
                </button>
                <p v-if="!shown.length" class="plan-side-hint">
                    Nothing is called that.
                </p>
            </div>
        </template>

        <RoomTypesTab
            v-else-if="tab === 'rooms' && editable && roomTypes"
            :rooms="roomTypes"
        />

        <LayersPanel
            v-else
            headless
            :items="items"
            :selection="selection"
            :groups="groups"
            :name="planName"
            class="plan-side-layers"
            @select="emit('select', $event)"
            @move="emit('move', $event)"
            @toggle="emit('toggle', $event)"
            @close="emit('close')"
        />
    </section>
</template>

<style scoped>
.plan-side {
    display: flex;
    flex-direction: column;
    width: 16rem;
    min-height: 0;
    max-height: 100%;
    gap: 0.5rem;
    padding: 0.625rem;
    background-color: var(--background);
    border: 1px solid var(--border);
    border-radius: var(--radius-xl);
    box-shadow: 0 4px 16px -4px rgb(15 23 42 / 0.14);
    overflow: hidden;
}

.plan-side-head {
    flex: none;
    display: flex;
    align-items: center;
    gap: 0.5rem;
}

.plan-side-tabs {
    display: inline-flex;
    flex: 1;
    padding: 2px;
    border-radius: 0.5rem;
    background-color: var(--muted);
}

.plan-side-tabs button {
    flex: 1;
    height: 1.75rem;
    border-radius: 0.4rem;
    font-size: 0.75rem;
    font-weight: 500;
    color: var(--muted-foreground);
}

.plan-side-tabs button.is-on {
    background-color: var(--background);
    color: var(--foreground);
    box-shadow: 0 1px 2px rgb(15 23 42 / 0.12);
}

.plan-side-close {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 1.75rem;
    height: 1.75rem;
    border-radius: var(--radius-sm);
    color: var(--muted-foreground);
}

.plan-side-close:hover {
    background-color: var(--muted);
}

.plan-side-search {
    flex: none;
    display: flex;
    align-items: center;
    gap: 0.25rem;
    padding: 0 0.5rem;
    border: 1px solid var(--border);
    border-radius: var(--radius-md);
    color: var(--muted-foreground);
}

.plan-side-groups {
    flex: none;
    display: flex;
    flex-wrap: wrap;
    gap: 0.25rem;
}

.plan-side-groups button {
    padding: 0.125rem 0.5rem;
    border-radius: 999px;
    font-size: 0.6875rem;
    border: 1px solid var(--border);
}

.plan-side-groups button.is-on {
    background-color: var(--primary);
    border-color: var(--primary);
    color: var(--primary-foreground);
}

.plan-side-hint {
    flex: none;
    padding: 0.375rem 0.5rem;
    border-radius: var(--radius-md);
    background-color: var(--muted);
    font-size: 0.6875rem;
    line-height: 1.35;
    color: var(--muted-foreground);
}

.plan-side-things {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 0.375rem;
    min-height: 0;
    overflow-y: auto;
}

.plan-thing {
    display: flex;
    flex-direction: column;
    align-items: stretch;
    gap: 0.25rem;
    padding: 0.375rem;
    border: 1px solid var(--border);
    border-radius: var(--radius-md);
    text-align: left;
    cursor: grab;
}

.plan-thing:hover {
    background-color: var(--muted);
}

.plan-thing.is-on {
    border-color: var(--primary);
    box-shadow: 0 0 0 1px var(--primary);
}

.plan-thing-picture {
    display: flex;
    align-items: center;
    justify-content: center;
    height: 4.5rem;
    border-radius: var(--radius-sm);
    background: linear-gradient(to bottom, var(--muted), transparent);
}

.plan-thing-words {
    display: flex;
    flex-direction: column;
    min-width: 0;
}

.plan-thing-name {
    font-size: 0.6875rem;
    line-height: 1.25;
}

.plan-thing-size {
    font-size: 0.625rem;
    color: var(--muted-foreground);
    font-variant-numeric: tabular-nums;
}

.plan-side-layers {
    flex: 1;
}
</style>
