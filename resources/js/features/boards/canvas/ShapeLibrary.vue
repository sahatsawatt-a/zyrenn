<script setup lang="ts">
import {
    Clapperboard,
    Database,
    Ellipsis,
    ImagePlus,
    LayoutTemplate,
    Redo2,
    Undo2,
} from '@lucide/vue';
import { computed, ref, watch } from 'vue';
import {
    Popover,
    PopoverContent,
    PopoverTrigger,
} from '@/components/ui/popover';
import type { Tool } from '@/features/boards/model/items';
import ShapeIcon from '../inspector/ShapeIcon.vue';
import type { MyShape } from '../model/myShapes';
import ShapeFlyout from './ShapeFlyout.vue';
import { after, before, shapes } from './shapeEntries';
import type { Entry } from './shapeEntries';
import SymbolIcon from '../circuit/SymbolIcon.vue';
import Tip from '@/components/common/Tip.vue';

// The tools along the bottom middle of the canvas: the everyday ones a click
// away, and the many shapes in a flyout of their own, so the bar stays one
// icon high and the canvas keeps the room.
const props = defineProps<{
    tool: Tool;
    canUndo: boolean;
    canRedo: boolean;
    // On a phone the bar holds only what is drawn with most; the rest, and
    // what the bar above has no room for, are under "More"
    compact?: boolean;
    // Whether there is a table on the board to write out as SQL
    hasSchema?: boolean;
    // Shapes of one's own to put on the board; null where there are none to
    // have, as on the demo board
    myShapes?: MyShape[] | null;
    // A prototype's board: the UI kit comes first, and open
    kitFirst?: boolean;
    // A circuit (features/circuits): its breadboard parts come first, and
    // open; a plain board has none
    circuit?: boolean;
    // ...with the board's other tools put away: only picking, wires and the
    // parts, and the way to have the rest back
    lean?: boolean;
    // What this kind of board offers (features/boards/kinds)
    offers?: (tool: Tool) => boolean;
    pictures?: boolean;
    videos?: boolean;
    templates?: boolean;
}>();

const offered = (entry: Entry) => props.offers?.(entry.tool) ?? true;

const emit = defineEmits<{
    'update:tool': [Tool];
    'add-picture': [];
    'add-video': [];
    'circuit-text': [];
    // A circuit's board tools wanted, or put away
    templates: [];
    schema: [];
    undo: [];
    redo: [];
    // The flyout opened: shapes of one's own are asked for then
    'library-open': [];
    'place-shape': [shape: MyShape];
    'rename-shape': [shape: MyShape, name: string];
    'remove-shape': [shape: MyShape];
}>();

// A circuit, its board tools put away: Select, and the connector, which
// draws its wires
const beforeShown = computed(() =>
    props.lean
        ? before.filter((entry) => entry.tool === 'select')
        : before.filter(offered),
);

// Of those, the ones a phone's bar still has room for
const afterShown = computed(() =>
    props.lean
        ? [{ ...after[0], label: 'Wire' }]
        : props.compact
          ? after.filter(
                (entry) =>
                    offered(entry) &&
                    ['arrow', 'draw', 'eraser'].includes(entry.tool),
            )
          : after.filter(offered),
);
const afterFolded = computed(() =>
    props.lean
        ? []
        : after.filter(
              (entry) => offered(entry) && !afterShown.value.includes(entry),
          ),
);

const more = ref(false);

/** Something chosen from under "More", which then shuts. */
const fromMore = (act: () => void) => {
    act();
    more.value = false;
};

// The shapes button wears the last shape picked, by click or by key, so the
// one being drawn over and over is where the eye already is
const lastShape = ref<Entry>(shapes[0]);

watch(
    () => props.tool,
    (tool) => {
        const shape = shapes.find((entry) => entry.tool === tool);

        if (shape) {
            lastShape.value = shape;
        }
    },
);

// ...and wears a part in a circuit that has only parts to offer
const shapeShown = computed(() =>
    props.lean && !lastShape.value.symbol?.real
        ? (shapes.find((entry) => entry.symbol?.real) ?? lastShape.value)
        : lastShape.value,
);

// A board that offers no shapes at all (a floor plan) has no shapes button
const anyShape = computed(() => props.lean || shapes.some(offered));

const shapeActive = computed(() =>
    shapes.some((entry) => entry.tool === props.tool),
);

const open = ref(false);
const search = ref('');
watch(open, (now) => now && emit('library-open'));

const placeShape = (shape: MyShape) => {
    emit('place-shape', shape);
    open.value = false;
    search.value = '';
};

const circuitFromText = () => {
    emit('circuit-text');
    open.value = false;
};

const pickShape = (entry: Entry) => {
    emit('update:tool', entry.tool);
    open.value = false;
    search.value = '';
};
</script>

<template>
    <aside
        class="rail"
        :class="{ 'is-compact': compact }"
        data-test="shape-library"
    >
        <Tip
            v-for="entry in beforeShown"
            :key="entry.tool"
            :text="`${entry.label} (${entry.key})`"
        >
            <button
                type="button"
                class="rail-button"
                :class="{ 'is-active': tool === entry.tool }"
                :aria-label="entry.label"
                :data-test="`tool-${entry.tool}`"
                @click="emit('update:tool', entry.tool)"
            >
                <component :is="entry.icon" class="size-[18px]" />
            </button>
        </Tip>

        <!-- The tip is round the whole popover: inside it, the tip's own
             anchor would be taken for the popover's -->
        <Tip
            v-if="anyShape"
            :text="lean ? 'Breadboard parts' : 'Shapes and flowchart'"
        >
            <span class="inline-flex">
                <Popover v-model:open="open">
                    <PopoverTrigger as-child>
                        <button
                            type="button"
                            class="rail-button has-more"
                            :class="{ 'is-active': shapeActive || open }"
                            aria-label="Shapes"
                            data-test="tool-shapes"
                        >
                            <SymbolIcon
                                v-if="shapeShown.symbol"
                                :symbol="shapeShown.symbol"
                                class="size-[22px]"
                            />
                            <ShapeIcon
                                v-else-if="shapeShown.shape"
                                :shape="shapeShown.shape"
                                class="size-[20px]"
                            />
                            <component
                                :is="shapeShown.icon"
                                v-else
                                class="size-[18px]"
                            />
                        </button>
                    </PopoverTrigger>
                    <ShapeFlyout
                        v-model:search="search"
                        :tool="tool"
                        :my-shapes="myShapes"
                        :kit-first="kitFirst"
                        :circuit="circuit"
                        :lean="lean"
                        :offers="offers"
                        @pick="pickShape"
                        @circuit-text="circuitFromText"
                        @place-shape="placeShape"
                        @rename-shape="
                            (shape, name) => emit('rename-shape', shape, name)
                        "
                        @remove-shape="emit('remove-shape', $event)"
                    />
                </Popover>
            </span>
        </Tip>

        <Tip
            v-for="entry in afterShown"
            :key="entry.tool"
            :text="`${entry.label} (${entry.key})`"
        >
            <button
                type="button"
                class="rail-button"
                :class="{ 'is-active': tool === entry.tool }"
                :aria-label="entry.label"
                :data-test="`tool-${entry.tool}`"
                @click="emit('update:tool', entry.tool)"
            >
                <component :is="entry.icon" class="size-[18px]" />
            </button>
        </Tip>

        <!-- On a phone: the tools drawn with less often, pictures and
             videos, and what the bar above would have no room for -->
        <!-- The tip is round the whole popover: inside it, the tip's own
             anchor would be taken for the popover's -->
        <Tip v-if="compact && !lean" text="More to add">
            <span class="inline-flex">
                <Popover v-model:open="more">
                    <PopoverTrigger as-child>
                        <button
                            type="button"
                            class="rail-button"
                            :class="{
                                'is-active':
                                    more ||
                                    afterFolded.some(
                                        (entry) => entry.tool === tool,
                                    ),
                            }"
                            aria-label="More"
                            data-test="tool-more"
                        >
                            <Ellipsis class="size-[18px]" />
                        </button>
                    </PopoverTrigger>
                    <PopoverContent
                        side="top"
                        align="center"
                        :side-offset="12"
                        class="w-56 p-1.5"
                        data-test="more-flyout"
                    >
                        <button
                            v-for="entry in afterFolded"
                            :key="entry.tool"
                            type="button"
                            class="more-item"
                            :class="{ 'is-active': tool === entry.tool }"
                            :data-test="`tool-${entry.tool}`"
                            @click="
                                fromMore(() => emit('update:tool', entry.tool))
                            "
                        >
                            <component :is="entry.icon" class="size-[18px]" />
                            {{ entry.label }}
                        </button>
                        <button
                            v-if="pictures !== false"
                            type="button"
                            class="more-item"
                            data-test="open-image-picker"
                            @click="fromMore(() => emit('add-picture'))"
                        >
                            <ImagePlus class="size-[18px]" />
                            Picture
                        </button>
                        <button
                            v-if="videos !== false"
                            type="button"
                            class="more-item"
                            data-test="open-video-picker"
                            @click="fromMore(() => emit('add-video'))"
                        >
                            <Clapperboard class="size-[18px]" />
                            Video
                        </button>
                        <span v-if="templates !== false" class="more-rule" />
                        <button
                            v-if="templates !== false"
                            type="button"
                            class="more-item"
                            data-test="board-templates"
                            @click="fromMore(() => emit('templates'))"
                        >
                            <LayoutTemplate class="size-[18px]" />
                            Start from a template
                        </button>
                        <button
                            v-if="hasSchema"
                            type="button"
                            class="more-item"
                            data-test="board-schema"
                            @click="fromMore(() => emit('schema'))"
                        >
                            <Database class="size-[18px]" />
                            Tables as SQL
                        </button>
                    </PopoverContent>
                </Popover>
            </span>
        </Tip>

        <span class="rail-divider" />

        <Tip
            v-if="!compact && !lean && pictures !== false"
            text="Add a picture: from this computer, your Drive, a link, or SVG markup"
        >
            <button
                type="button"
                class="rail-button"
                aria-label="Add picture"
                data-test="open-image-picker"
                @click="emit('add-picture')"
            >
                <ImagePlus class="size-[18px]" />
            </button>
        </Tip>
        <Tip
            v-if="!compact && !lean && videos !== false"
            text="Add a video: from this computer, your Drive, or a link. It plays on the board."
        >
            <button
                type="button"
                class="rail-button"
                aria-label="Add video"
                data-test="open-video-picker"
                @click="emit('add-video')"
            >
                <Clapperboard class="size-[18px]" />
            </button>
        </Tip>

        <span v-if="!compact && !lean" class="rail-divider" />

        <Tip text="Undo (Ctrl+Z)">
            <button
                type="button"
                class="rail-button"
                aria-label="Undo"
                data-test="undo"
                :disabled="!canUndo"
                @click="emit('undo')"
            >
                <Undo2 class="size-[18px]" />
            </button>
        </Tip>
        <Tip text="Redo (Ctrl+Shift+Z)">
            <button
                type="button"
                class="rail-button"
                aria-label="Redo"
                data-test="redo"
                :disabled="!canRedo"
                @click="emit('redo')"
            >
                <Redo2 class="size-[18px]" />
            </button>
        </Tip>
    </aside>
</template>

<style scoped>
.rail {
    display: flex;
    flex-direction: row;
    align-items: center;
    gap: 2px;
    padding: 0.3125rem;
    background-color: var(--background);
    border: 1px solid var(--border);
    border-radius: var(--radius-xl);
    box-shadow: 0 4px 16px -4px rgb(15 23 42 / 0.14);
}

.rail-button {
    position: relative;
    display: inline-flex;
    flex: none;
    align-items: center;
    justify-content: center;
    width: 2.25rem;
    height: 2.25rem;
    color: var(--foreground);
    border-radius: var(--radius-md);
    cursor: pointer;
}
.rail-button:hover:not(:disabled) {
    background-color: var(--muted);
}
.rail-button.is-active {
    color: var(--primary);
    background-color: color-mix(in oklab, var(--primary) 14%, transparent);
}
.rail-button:disabled {
    opacity: 0.35;
    cursor: not-allowed;
}

/* A little corner mark: this one opens more */
.rail-button.has-more::after {
    content: '';
    position: absolute;
    right: 3px;
    bottom: 3px;
    border: 3px solid transparent;
    border-right-color: currentColor;
    border-bottom-color: currentColor;
    opacity: 0.55;
}

/* What is under "More" on a phone: a row to each, big enough for a thumb */
.more-item {
    display: flex;
    align-items: center;
    gap: 0.625rem;
    width: 100%;
    height: 2.5rem;
    padding: 0 0.625rem;
    font-size: 0.875rem;
    color: var(--foreground);
    border-radius: var(--radius-md);
    cursor: pointer;
}
.more-item:hover {
    background-color: var(--muted);
}
.more-item.is-active {
    color: var(--primary);
    background-color: color-mix(in oklab, var(--primary) 12%, transparent);
}
.more-rule {
    display: block;
    height: 1px;
    margin: 0.25rem 0.375rem;
    background-color: var(--border);
}

.rail-divider {
    flex: none;
    width: 1px;
    height: 1.25rem;
    margin: 0 0.25rem;
    background-color: var(--border);
}

/* On a phone the whole bar fits across it -- Undo and Redo too -- rather
   than running off its end */
.rail.is-compact {
    gap: 1px;
    padding: 0.1875rem;
}
.rail.is-compact .rail-button {
    width: 2rem;
    height: 2rem;
}
.rail.is-compact .rail-divider {
    margin: 0 0.125rem;
}
</style>
