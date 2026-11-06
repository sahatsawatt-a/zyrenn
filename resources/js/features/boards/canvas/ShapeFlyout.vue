<script setup lang="ts">
import { ChevronRight } from '@lucide/vue';
import { useLocalStorage } from '@vueuse/core';
import type { Ref } from 'vue';
import { computed } from 'vue';
import SearchField from '@/components/common/SearchField.vue';
import Tip from '@/components/common/Tip.vue';
import { PopoverContent } from '@/components/ui/popover';
import { Switch } from '@/components/ui/switch';
import type { Tool } from '@/features/boards/model/items';
import SymbolIcon from '../circuit/SymbolIcon.vue';
import ShapeIcon from '../inspector/ShapeIcon.vue';
import type { MyShape } from '../model/myShapes';
import MyShapesSection from './MyShapesSection.vue';
import { groups, titleOf } from './shapeEntries';
import type { Entry, Fold } from './shapeEntries';

// The shapes' flyout (ShapeLibrary): a search, shapes of one's own, and a
// group for each kind of diagram -- those of one kind folded to a row until
// wanted.
const props = defineProps<{
    tool: Tool;
    myShapes?: MyShape[] | null;
    kitFirst?: boolean;
    circuit?: boolean;
    lean?: boolean;
    // What this kind of board offers (features/boards/kinds)
    offers?: (tool: Tool) => boolean;
}>();

const emit = defineEmits<{
    // A shape picked: the flyout shuts
    pick: [entry: Entry];
    'circuit-text': [];
    'board-tools': [on: boolean];
    'place-shape': [shape: MyShape];
    'rename-shape': [shape: MyShape, name: string];
    'remove-shape': [shape: MyShape];
}>();

// Kept by the bar while the flyout is shut, and cleared once a shape is picked
const search = defineModel<string>('search', { required: true });

// What is wanted most comes first: on a prototype's board the UI kit, in a
// circuit the parts to wire up -- which only a circuit has
const ordered = computed(() => {
    const kept = (
        props.lean
            ? groups.filter((group) => group.fold === 'Breadboard')
            : props.circuit
              ? groups
              : groups.filter((group) => group.fold !== 'Breadboard')
    )
        // Only what this kind of board offers, and no heading with nothing under it
        .map((group) => ({
            ...group,
            entries: group.entries.filter(
                (entry) => props.offers?.(entry.tool) ?? true,
            ),
        }))
        .filter((group) => group.entries.length > 0);
    const first: Fold | null = props.circuit
        ? 'Breadboard'
        : props.kitFirst
          ? 'UI kit'
          : null;

    return first
        ? [
              ...kept.filter((group) => group.fold === first),
              ...kept.filter((group) => group.fold !== first),
          ]
        : kept;
});

const shown = computed(() => {
    const term = search.value.trim().toLowerCase();

    if (!term) {
        return ordered.value;
    }

    return ordered.value
        .map((group) => ({
            ...group,
            entries: group.entries.filter(
                (entry) =>
                    entry.label.toLowerCase().includes(term) ||
                    entry.symbol?.id.includes(term) ||
                    entry.symbol?.aliases.some((alias) =>
                        alias.includes(term),
                    ) ||
                    entry.shape?.id.includes(term) ||
                    entry.shape?.aliases?.some((alias) => alias.includes(term)),
            ),
        }))
        .filter((group) => group.entries.length);
});

// Where each folded set begins, to say so once above it
const firstOf = computed(() => {
    const first = new Map<string, Fold>();

    for (const group of shown.value) {
        if (group.fold && ![...first.values()].includes(group.fold)) {
            first.set(group.name, group.fold);
        }
    }

    return first;
});

// A board is for any kind of diagram: the shapes of one kind of diagram are
// a row until somebody wants them, and then stay open for whoever does. A
// search looks through them either way.
const folds: Record<Fold, { open: Ref<boolean>; title: string }> = {
    'UI kit': {
        open: useLocalStorage('board.fold.uikit', false),
        title: 'Bars, buttons, fields, lists and cards, for the screens of a prototype',
    },
    Software: {
        open: useLocalStorage('board.fold.software', false),
        title: 'Tables, classes, actors, packages, notes and lifelines',
    },
    Architecture: {
        open: useLocalStorage('board.fold.architecture', false),
        title: 'Servers, users, screens, queues and storage',
    },
    Electrical: {
        open: useLocalStorage('board.electrical', false),
        title: 'Symbols for circuits: parts with pins, joined by wires',
    },
    Breadboard: {
        open: useLocalStorage('board.fold.breadboard', false),
        title: 'A breadboard, an Arduino, batteries and parts as they look, to wire up and run',
    },
};

const unfolded = (fold: Fold) =>
    folds[fold].open.value ||
    search.value.trim() !== '' ||
    (fold === 'UI kit' && !!props.kitFirst) ||
    (fold === 'Breadboard' && !!props.circuit);
</script>

<template>
    <PopoverContent
        side="top"
        align="center"
        :side-offset="12"
        class="max-h-[min(30rem,70svh)] w-64 overflow-y-auto p-2.5 data-[state=closed]:animate-none"
        data-test="shape-flyout"
    >
        <SearchField
            v-model="search"
            placeholder="Search shapes"
            compact
            data-test="shape-search"
        />

        <MyShapesSection
            v-if="myShapes"
            :shapes="myShapes"
            :search="search"
            @place="emit('place-shape', $event)"
            @rename="(shape, name) => emit('rename-shape', shape, name)"
            @remove="emit('remove-shape', $event)"
        />

        <template v-for="group in shown" :key="group.name">
            <!-- Above the first of a folded set: the row that unfolds
                 it -- and, for circuits, the other way to put one on -->
            <div v-if="firstOf.get(group.name)" class="library-electrical">
                <button
                    type="button"
                    class="library-fold"
                    :aria-expanded="unfolded(group.fold!)"
                    :title="folds[group.fold!].title"
                    :data-test="`${group.fold!.toLowerCase()}-toggle`"
                    @click="
                        folds[group.fold!].open.value =
                            !folds[group.fold!].open.value
                    "
                >
                    <ChevronRight
                        class="size-3.5 transition-transform"
                        :class="{
                            'rotate-90': unfolded(group.fold!),
                        }"
                    />
                    {{ group.fold }}
                </button>
                <button
                    v-if="group.fold === 'Electrical' && unfolded(group.fold)"
                    type="button"
                    class="library-link"
                    title="Write a circuit as text and have it laid out"
                    data-test="circuit-from-text"
                    @click="emit('circuit-text')"
                >
                    From text…
                </button>
            </div>
            <section
                v-if="!group.fold || unfolded(group.fold)"
                :class="group.fold === group.name ? 'mt-1.5' : 'mt-2.5'"
            >
                <!-- A set of one group is named by its row already -->
                <p v-if="group.fold !== group.name" class="library-heading">
                    {{ group.name }}
                </p>
                <div class="library-grid">
                    <Tip
                        v-for="entry in group.entries"
                        :key="entry.tool"
                        :text="titleOf(entry)"
                    >
                        <button
                            type="button"
                            class="library-item"
                            :class="{
                                'is-active': tool === entry.tool,
                            }"
                            :data-test="`tool-${entry.tool}`"
                            @click="emit('pick', entry)"
                        >
                            <SymbolIcon
                                v-if="entry.symbol"
                                :symbol="entry.symbol"
                                class="size-7"
                            />
                            <ShapeIcon
                                v-else-if="entry.shape"
                                :shape="entry.shape"
                                class="size-6"
                            />
                            <component :is="entry.icon" v-else class="size-5" />
                            <span>{{ entry.label }}</span>
                        </button>
                    </Tip>
                </div>
            </section>
        </template>

        <p v-if="!shown.length" class="library-empty">
            Nothing matches “{{ search }}”.
        </p>

        <!-- A circuit's other tools, put away until wanted -->
        <label
            v-if="circuit"
            class="library-tools"
            data-test="board-tools-library"
        >
            <span>
                Board tools
                <span class="library-tools-hint"
                    >Shapes, notes, pens and styles</span
                >
            </span>
            <Switch
                :model-value="!lean"
                @update:model-value="emit('board-tools', $event)"
            />
        </label>
    </PopoverContent>
</template>

<style scoped>
.library-electrical {
    display: flex;
    align-items: center;
    justify-content: space-between;
    margin-top: 0.625rem;
    padding-top: 0.5rem;
    border-top: 1px solid var(--border);
}
.library-fold {
    display: inline-flex;
    align-items: center;
    gap: 0.25rem;
    padding: 0.125rem 0.375rem 0.125rem 0.125rem;
    font-size: 0.75rem;
    font-weight: 600;
    border-radius: var(--radius-sm);
    cursor: pointer;
}
.library-fold:hover {
    background-color: var(--muted);
}
.library-link {
    padding: 0.125rem 0.375rem;
    font-size: 0.6875rem;
    font-weight: 500;
    color: var(--primary);
    border-radius: var(--radius-sm);
    cursor: pointer;
}
.library-link:hover {
    background-color: color-mix(in oklab, var(--primary) 12%, transparent);
}

.library-heading {
    margin-bottom: 0.25rem;
    font-size: 0.6875rem;
    font-weight: 600;
    letter-spacing: 0.04em;
    text-transform: uppercase;
    color: var(--muted-foreground);
}

.library-grid {
    display: grid;
    grid-template-columns: repeat(4, minmax(0, 1fr));
    gap: 2px;
}

.library-item {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 0.25rem;
    padding: 0.5rem 0.125rem 0.375rem;
    font-size: 0.625rem;
    color: var(--foreground);
    border: 1px solid transparent;
    border-radius: var(--radius-md);
    cursor: pointer;
}
.library-item span {
    max-width: 100%;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}
.library-item:hover {
    background-color: var(--muted);
}
.library-item.is-active {
    color: var(--primary);
    background-color: color-mix(in oklab, var(--primary) 12%, transparent);
    border-color: var(--primary);
}

.library-tools {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 0.5rem;
    margin-top: 0.625rem;
    padding-top: 0.5rem;
    font-size: 0.75rem;
    font-weight: 600;
    border-top: 1px solid var(--border);
    cursor: pointer;
}
.library-tools-hint {
    display: block;
    font-weight: 400;
    color: var(--muted-foreground);
}

.library-empty {
    margin-top: 0.5rem;
    font-size: 0.75rem;
    color: var(--muted-foreground);
}
</style>
