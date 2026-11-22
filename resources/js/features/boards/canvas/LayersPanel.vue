<script setup lang="ts">
import {
    ChevronDown,
    ChevronRight,
    Eye,
    EyeOff,
    Frame,
    GripVertical,
    LayoutGrid,
    Lock,
    LockOpen,
    MousePointerClick,
    PanelLeftClose,
    Printer,
    PrinterX,
} from '@lucide/vue';
import { computed, ref } from 'vue';
import RightClickMenu from '@/components/common/RightClickMenu.vue';
import { nameOf } from '@/features/boards/model/items';
import type { Item } from '@/features/boards/model/items';
import { groupItems } from '@/features/boards/model/layers';
import type { LayerGroup } from '@/features/boards/model/layers';
import type { Across } from '@/features/boards/model/slides';
import { slidesOf } from '@/features/boards/model/slides';
import Tip from '@/components/common/Tip.vue';
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuLabel,
    DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import ArrangeSlidesItems from './ArrangeSlidesItems.vue';

// The stack, top first -- the order you see, not the order it is painted in --
// in a panel of its own over the left of the canvas.
const props = defineProps<{
    items: Item[];
    selection: string[];
    // How the slides are kept laid out; null when they are not
    kept?: Across | null;
    // Grouped otherwise than by frame -- a floor plan's by zone and room --
    // and each named so; with no heading of its own, inside a panel that has one
    groups?: LayerGroup[];
    name?: (item: Item) => string;
    headless?: boolean;
}>();

const emit = defineEmits<{
    arrange: [across: Across];
    keep: [across: Across | null];
    select: [{ id: string; add: boolean }];
    move: [{ id: string; index: number }];
    toggle: [{ id: string; field: 'hidden' | 'locked' | 'pdfHidden' }];
    close: [];
}>();

// The whole list, folded down to its heading when the canvas wants the room
const folded = ref(false);

const collapsed = ref(new Set<string>());

const toggleGroup = (key: string) => {
    const shut = new Set(collapsed.value);

    if (!shut.delete(key)) {
        shut.add(key);
    }

    collapsed.value = shut;
};

const groups = computed(() => props.groups ?? groupItems(props.items));

const label = (item: Item) => props.name?.(item) || nameOf(item);

// A group folded away folds away the groups inside it too
const shut = (group: LayerGroup): boolean => {
    let at: LayerGroup | undefined = group;

    while (at?.parent) {
        if (collapsed.value.has(at.parent)) {
            return true;
        }

        at = groups.value.find((one) => one.key === at!.parent);
    }

    return false;
};

// Slides to lay out: two or more
const arrangeable = computed(() => slidesOf(props.items).length > 1);

// --- dragging a row to restack it
const dragging = ref<string | null>(null);
const over = ref<string | null>(null);

const onDrop = (target: Item) => {
    const id = dragging.value;

    dragging.value = null;
    over.value = null;

    if (!id || id === target.id) {
        return;
    }

    // The list runs top-first, so its index is the paint order reversed
    emit('move', {
        id,
        index: props.items.findIndex((item) => item.id === target.id),
    });
};

// A layer right-clicked: pick it, lock or hide it, from the app's own menu
const menu = ref<InstanceType<typeof RightClickMenu> | null>(null);
const menuFor = ref<{ id: string; locked?: boolean; hidden?: boolean } | null>(
    null,
);

function rightClicked(
    event: MouseEvent,
    item: { id: string; locked?: boolean; hidden?: boolean },
) {
    menuFor.value = item;
    menu.value?.openAt(event);
}
</script>

<template>
    <section
        class="layers"
        :class="{ 'is-headless': headless }"
        data-test="layers"
        data-own-menu
    >
        <div v-if="!headless" class="layers-head">
            <button
                type="button"
                class="layers-heading"
                :aria-expanded="!folded"
                data-test="layers-fold"
                @click="folded = !folded"
            >
                <ChevronRight v-if="folded" class="size-3.5" />
                <ChevronDown v-else class="size-3.5" />
                Layers
                <span class="layers-total">{{ items.length }}</span>
            </button>
            <Tip v-if="arrangeable" text="Arrange slides">
                <span class="inline-flex">
                    <DropdownMenu>
                        <DropdownMenuTrigger as-child>
                            <button
                                type="button"
                                class="layers-close"
                                aria-label="Arrange slides"
                                data-test="layers-arrange"
                            >
                                <LayoutGrid class="size-4" />
                            </button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="start" class="w-44">
                            <DropdownMenuLabel
                                >Arrange slides</DropdownMenuLabel
                            >
                            <ArrangeSlidesItems
                                :kept="kept ?? null"
                                @arrange="emit('arrange', $event)"
                                @keep="emit('keep', $event)"
                            />
                        </DropdownMenuContent>
                    </DropdownMenu>
                </span>
            </Tip>
            <Tip text="Hide the layers">
                <button
                    type="button"
                    class="layers-close"
                    aria-label="Hide the layers"
                    data-test="layers-close"
                    @click="emit('close')"
                >
                    <PanelLeftClose class="size-4" />
                </button>
            </Tip>
        </div>

        <div v-show="!folded" class="layers-list">
            <template
                v-for="group in groups.filter((one) => !shut(one))"
                :key="group.key"
            >
                <!-- A frame is the heading for whatever sits on it -->
                <div
                    class="layers-group"
                    :style="
                        group.depth
                            ? { paddingLeft: `${group.depth * 0.9}rem` }
                            : undefined
                    "
                    :class="{
                        'is-selected':
                            (group.frame &&
                                selection.includes(group.frame.id)) ||
                            (!!group.pick && selection.includes(group.pick)),
                        'is-dimmed': group.frame?.hidden,
                    }"
                    :data-test="`layer-group-${group.key}`"
                    @contextmenu="
                        group.frame && rightClicked($event, group.frame)
                    "
                    @click="
                        (group.frame?.id ?? group.pick) &&
                        emit('select', {
                            id: (group.frame?.id ?? group.pick)!,
                            add: $event.shiftKey,
                        })
                    "
                >
                    <Tip
                        :text="
                            collapsed.has(group.key)
                                ? 'Show these'
                                : 'Hide these'
                        "
                    >
                        <button
                            type="button"
                            class="layers-fold"
                            :aria-label="
                                collapsed.has(group.key)
                                    ? 'Show these'
                                    : 'Hide these'
                            "
                            :data-test="`fold-${group.key}`"
                            @click.stop="toggleGroup(group.key)"
                        >
                            <ChevronRight
                                v-if="collapsed.has(group.key)"
                                class="size-3.5"
                            />
                            <ChevronDown v-else class="size-3.5" />
                        </button>
                    </Tip>

                    <Frame v-if="group.frame" class="size-3.5 shrink-0" />
                    <span class="layers-name">{{
                        group.frame
                            ? nameOf(group.frame)
                            : (group.title ?? 'On the board')
                    }}</span>
                    <span class="layers-count">{{ group.items.length }}</span>

                    <template v-if="group.frame">
                        <Tip :text="group.frame.locked ? 'Unlock' : 'Lock'">
                            <button
                                type="button"
                                :aria-label="
                                    group.frame.locked ? 'Unlock' : 'Lock'
                                "
                                :class="{ 'is-on': group.frame.locked }"
                                :data-test="`lock-${group.frame.id}`"
                                @click.stop="
                                    emit('toggle', {
                                        id: group.frame.id,
                                        field: 'locked',
                                    })
                                "
                            >
                                <Lock
                                    v-if="group.frame.locked"
                                    class="size-3.5"
                                />
                                <LockOpen v-else class="size-3.5" />
                            </button>
                        </Tip>
                        <Tip :text="group.frame.hidden ? 'Show' : 'Hide'">
                            <button
                                type="button"
                                :aria-label="
                                    group.frame.hidden ? 'Show' : 'Hide'
                                "
                                :class="{ 'is-on': group.frame.hidden }"
                                :data-test="`hide-${group.frame.id}`"
                                @click.stop="
                                    emit('toggle', {
                                        id: group.frame.id,
                                        field: 'hidden',
                                    })
                                "
                            >
                                <EyeOff
                                    v-if="group.frame.hidden"
                                    class="size-3.5"
                                />
                                <Eye v-else class="size-3.5" />
                            </button>
                        </Tip>
                        <Tip
                            :text="
                                group.frame.pdfHidden
                                    ? 'Show in PDF'
                                    : 'Hide in PDF'
                            "
                        >
                            <button
                                type="button"
                                :aria-label="
                                    group.frame.pdfHidden
                                        ? 'Show in PDF'
                                        : 'Hide in PDF'
                                "
                                :class="{ 'is-on': group.frame.pdfHidden }"
                                :data-test="`pdf-${group.frame.id}`"
                                @click.stop="
                                    emit('toggle', {
                                        id: group.frame.id,
                                        field: 'pdfHidden',
                                    })
                                "
                            >
                                <PrinterX
                                    v-if="group.frame.pdfHidden"
                                    class="size-3.5"
                                />
                                <Printer v-else class="size-3.5" />
                            </button>
                        </Tip>
                    </template>
                </div>

                <p
                    v-if="
                        !group.items.length &&
                        !group.pick &&
                        !collapsed.has(group.key) &&
                        !groups.some((one) => one.parent === group.key)
                    "
                    class="layers-empty"
                    :style="
                        group.depth
                            ? { paddingLeft: `${group.depth * 0.9 + 1.5}rem` }
                            : undefined
                    "
                >
                    Nothing on it yet
                </p>

                <div
                    v-for="item in collapsed.has(group.key) ? [] : group.items"
                    :key="item.id"
                    class="layers-row"
                    :style="
                        group.depth
                            ? { marginLeft: `${group.depth * 0.9 + 0.75}rem` }
                            : undefined
                    "
                    :class="{
                        'is-selected': selection.includes(item.id),
                        'is-over': over === item.id,
                        'is-dimmed': item.hidden,
                    }"
                    draggable="true"
                    :data-group="group.key"
                    :data-test="`layer-${item.id}`"
                    @contextmenu="rightClicked($event, item)"
                    @click="
                        emit('select', { id: item.id, add: $event.shiftKey })
                    "
                    @dragstart="dragging = item.id"
                    @dragover.prevent="over = item.id"
                    @dragleave="over = over === item.id ? null : over"
                    @drop.prevent="onDrop(item)"
                    @dragend="
                        dragging = null;
                        over = null;
                    "
                >
                    <GripVertical class="layers-grip size-3.5" />
                    <span class="layers-name">{{ label(item) }}</span>

                    <Tip :text="item.locked ? 'Unlock' : 'Lock'">
                        <button
                            type="button"
                            :aria-label="item.locked ? 'Unlock' : 'Lock'"
                            :class="{ 'is-on': item.locked }"
                            :data-test="`lock-${item.id}`"
                            @click.stop="
                                emit('toggle', { id: item.id, field: 'locked' })
                            "
                        >
                            <Lock v-if="item.locked" class="size-3.5" />
                            <LockOpen v-else class="size-3.5" />
                        </button>
                    </Tip>
                    <Tip :text="item.hidden ? 'Show' : 'Hide'">
                        <button
                            type="button"
                            :aria-label="item.hidden ? 'Show' : 'Hide'"
                            :class="{ 'is-on': item.hidden }"
                            :data-test="`hide-${item.id}`"
                            @click.stop="
                                emit('toggle', { id: item.id, field: 'hidden' })
                            "
                        >
                            <EyeOff v-if="item.hidden" class="size-3.5" />
                            <Eye v-else class="size-3.5" />
                        </button>
                    </Tip>
                </div>
            </template>
            <RightClickMenu ref="menu">
                <template v-if="menuFor">
                    <DropdownMenuItem
                        @select="emit('select', { id: menuFor.id, add: false })"
                    >
                        <MousePointerClick /> Select
                    </DropdownMenuItem>
                    <DropdownMenuItem
                        @select="
                            emit('toggle', { id: menuFor.id, field: 'locked' })
                        "
                    >
                        <template v-if="menuFor.locked"
                            ><LockOpen /> Unlock</template
                        >
                        <template v-else><Lock /> Lock</template>
                    </DropdownMenuItem>
                    <DropdownMenuItem
                        @select="
                            emit('toggle', { id: menuFor.id, field: 'hidden' })
                        "
                    >
                        <template v-if="menuFor.hidden"><Eye /> Show</template>
                        <template v-else><EyeOff /> Hide</template>
                    </DropdownMenuItem>
                </template>
            </RightClickMenu>
        </div>
    </section>
</template>

<style scoped>
.layers {
    display: flex;
    flex-direction: column;
    width: 15rem;
    min-height: 0;
    max-height: 100%;
    gap: 0.375rem;
    padding: 0.75rem;
    background-color: var(--background);
    border: 1px solid var(--border);
    border-radius: var(--radius-xl);
    box-shadow: 0 4px 16px -4px rgb(15 23 42 / 0.14);
    /* Its heading stays put; only the list under it scrolls */
    overflow: hidden;
}

.layers-head {
    flex-shrink: 0;
    display: flex;
    align-items: center;
    gap: 0.5rem;
}

.layers-close {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 1.75rem;
    height: 1.75rem;
    margin: -0.25rem -0.25rem -0.25rem 0;
    color: var(--muted-foreground);
    border-radius: var(--radius-md);
    cursor: pointer;
}
.layers-close:hover {
    color: var(--foreground);
    background-color: var(--muted);
}

.layers-heading {
    display: flex;
    flex: 1;
    align-items: center;
    gap: 0.25rem;
    margin-left: -0.25rem;
    cursor: pointer;
    font-size: 0.6875rem;
    font-weight: 600;
    letter-spacing: 0.04em;
    text-transform: uppercase;
    color: var(--muted-foreground);
}

.layers-total {
    margin-left: auto;
    font-weight: 400;
    letter-spacing: 0;
}

.layers-list {
    display: flex;
    flex: 1 1 auto;
    flex-direction: column;
    gap: 1px;
    min-height: 0;
    overflow-y: auto;
    overscroll-behavior: contain;
}

/* The frame a group belongs to, and how many things are on it */
.layers-group {
    display: flex;
    align-items: center;
    gap: 0.25rem;
    margin-top: 0.25rem;
    padding: 0.25rem 0.375rem;
    font-size: 0.75rem;
    font-weight: 600;
    color: var(--foreground);
    border: 1px solid transparent;
    border-radius: var(--radius-sm);
    cursor: pointer;
}
.layers-group:hover {
    background-color: var(--muted);
}
.layers-group.is-selected {
    color: var(--primary);
    background-color: color-mix(in oklab, var(--primary) 10%, transparent);
    border-color: var(--primary);
}
.layers-group.is-dimmed .layers-name {
    opacity: 0.45;
}
.layers-group button {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 1.25rem;
    height: 1.25rem;
    color: var(--muted-foreground);
    border-radius: var(--radius-sm);
    cursor: pointer;
    opacity: 0;
}
.layers-group:hover button,
.layers-group button.is-on,
.layers-group .layers-fold {
    opacity: 1;
}
.layers-count {
    font-size: 0.6875rem;
    font-weight: 400;
    color: var(--muted-foreground);
}
.layers-empty {
    padding: 0.25rem 0.375rem 0.25rem 1.75rem;
    font-size: 0.6875rem;
    color: var(--muted-foreground);
}

/* Inside a panel of the floor plan's, with its own frame and heading */
.layers.is-headless {
    width: auto;
    padding: 0;
    border: 0;
    border-radius: 0;
    box-shadow: none;
    background: transparent;
}

/* Rows sit under their heading */
.layers-row {
    margin-left: 0.75rem;
    display: flex;
    align-items: center;
    gap: 0.25rem;
    padding: 0.25rem 0.375rem;
    font-size: 0.75rem;
    border: 1px solid transparent;
    border-radius: var(--radius-sm);
    cursor: pointer;
}
.layers-row:hover {
    background-color: var(--muted);
}
.layers-row.is-selected {
    color: var(--primary);
    background-color: color-mix(in oklab, var(--primary) 10%, transparent);
    border-color: var(--primary);
}
/* Where the dragged row would land */
.layers-row.is-over {
    border-top-color: var(--primary);
}
.layers-row.is-dimmed .layers-name {
    opacity: 0.45;
}

.layers-grip {
    color: var(--muted-foreground);
    flex-shrink: 0;
    cursor: grab;
}

.layers-name {
    flex: 1;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.layers-row button {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 1.25rem;
    height: 1.25rem;
    color: var(--muted-foreground);
    border-radius: var(--radius-sm);
    cursor: pointer;
    opacity: 0;
}
.layers-row:hover button,
.layers-row button.is-on {
    opacity: 1;
}
.layers-row button:hover {
    background-color: var(--background);
    color: var(--foreground);
}
</style>
