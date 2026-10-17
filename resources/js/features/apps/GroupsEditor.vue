<script setup lang="ts">
import {
    ArrowDown,
    ArrowUp,
    EllipsisVertical,
    GripVertical,
    Plus,
    Trash2,
} from '@lucide/vue';
import { computed, nextTick, ref } from 'vue';
import Tip from '@/components/common/Tip.vue';
import { Button } from '@/components/ui/button';
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuSeparator,
    DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Input } from '@/components/ui/input';
import { Switch } from '@/components/ui/switch';
import { APPS } from '@/lib/apps';
import type { AppGroup, AppKey } from '@/types/apps';

// A sidebar's grouping, edited: its headings, added, renamed and put in
// order; its apps dragged from group to group or out of the sidebar -- or,
// where there is no dragging (a phone), moved from each one's menu -- and
// which of them are on to begin with. Every change is answered whole.
const props = defineProps<{
    groups: AppGroup[];
    on: AppKey[];
    // The apps that may be placed here at all
    available: AppKey[];
    // What an app's switch means, said to a screen reader and on hover
    onLabel: string;
}>();

const emit = defineEmits<{
    update: [layout: { groups: AppGroup[]; on: AppKey[] }];
}>();

// Where an app goes: a group by its place, or out of the sidebar
type Place = number | 'out';

const placed = computed(
    () => new Set(props.groups.flatMap((group) => group.apps)),
);
const out = computed(() =>
    props.available.filter((key) => !placed.value.has(key)),
);
const isOn = (key: AppKey) => props.on.includes(key);

const send = (groups: AppGroup[], on: AppKey[] = props.on) => {
    const kept = new Set(groups.flatMap((group) => group.apps));

    // An app out of the sidebar can't be on
    emit('update', { groups, on: on.filter((key) => kept.has(key)) });
};

// ------------------------------------------------------------ Groups
const nameOf = (group: AppGroup, at: number) =>
    group.title ?? (at === 0 ? 'No heading' : 'Untitled');

const rename = (at: number, title: string) => {
    const named = title.trim() || null;

    if (named !== props.groups[at].title) {
        send(
            props.groups.map((group, index) =>
                index === at ? { ...group, title: named } : group,
            ),
        );
    }
};

const shift = (at: number, by: -1 | 1) => {
    const groups = [...props.groups];
    const [group] = groups.splice(at, 1);

    groups.splice(at + by, 0, group);
    send(groups);
};

// Its apps go out of the sidebar with it
const drop = (at: number) =>
    send(props.groups.filter((_, index) => index !== at));

// The editor itself, so a group just added can be named at once
const root = ref<HTMLElement | null>(null);

const add = async () => {
    const taken = new Set(props.groups.map((group) => group.title));
    let title = 'New group';

    for (let count = 2; taken.has(title); count++) {
        title = `New group ${count}`;
    }

    send([...props.groups, { title, apps: [] }]);
    await nextTick();
    [
        ...(root.value?.querySelectorAll<HTMLInputElement>(
            '[data-test="group-title"]',
        ) ?? []),
    ]
        .pop()
        ?.select();
};

// -------------------------------------------------------------- Apps
/** An app taken from wherever it is and put at `to`, before `before`. */
const move = (key: AppKey, to: Place, before?: AppKey) => {
    const groups = props.groups.map((group) => ({
        ...group,
        apps: group.apps.filter((app) => app !== key),
    }));

    if (to !== 'out') {
        const apps = groups[to].apps;
        const at = before ? apps.indexOf(before) : -1;

        apps.splice(at < 0 ? apps.length : at, 0, key);
    }

    send(groups);
};

/** One step up or down its own group. */
const step = (at: number, key: AppKey, by: -1 | 1) => {
    const apps = [...props.groups[at].apps];
    const from = apps.indexOf(key);

    apps.splice(from, 1);
    apps.splice(from + by, 0, key);
    send(
        props.groups.map((group, index) =>
            index === at ? { ...group, apps } : group,
        ),
    );
};

const switchOn = (key: AppKey, on: boolean) =>
    send(
        props.groups,
        on ? [...props.on, key] : props.on.filter((app) => app !== key),
    );

// Dragging, with a mouse: what is held, and where it would land
const held = ref<AppKey | null>(null);
const over = ref<Place | null>(null);

const lift = (event: DragEvent, key: AppKey) => {
    held.value = key;
    event.dataTransfer?.setData('text/plain', key);

    if (event.dataTransfer) {
        event.dataTransfer.effectAllowed = 'move';
    }
};
const land = (to: Place, before?: AppKey) => {
    if (held.value && held.value !== before) {
        move(held.value, to, before);
    }

    held.value = null;
    over.value = null;
};
</script>

<template>
    <div ref="root" class="flex flex-col gap-3" data-test="groups-editor">
        <section
            v-for="(group, at) in groups"
            :key="at"
            class="groups-card"
            :class="{ 'groups-over': over === at }"
            :data-group="group.title ?? ''"
            @dragover.prevent="over = at"
            @dragleave.self="over = null"
            @drop.prevent="land(at)"
        >
            <header class="flex items-center gap-1">
                <Input
                    :model-value="group.title ?? ''"
                    :placeholder="nameOf(group, at)"
                    class="groups-heading h-8 min-w-0 flex-1"
                    :aria-label="`Heading of ${nameOf(group, at)}`"
                    data-test="group-title"
                    @change="
                        rename(at, ($event.target as HTMLInputElement).value)
                    "
                    @keydown.enter="($event.target as HTMLInputElement).blur()"
                />
                <Tip text="Up">
                    <Button
                        variant="ghost"
                        size="icon-sm"
                        aria-label="Move the group up"
                        :disabled="at === 0"
                        @click="shift(at, -1)"
                    >
                        <ArrowUp />
                    </Button>
                </Tip>
                <Tip text="Down">
                    <Button
                        variant="ghost"
                        size="icon-sm"
                        aria-label="Move the group down"
                        :disabled="at === groups.length - 1"
                        @click="shift(at, 1)"
                    >
                        <ArrowDown />
                    </Button>
                </Tip>
                <Tip text="Take the group away (its apps leave the sidebar)">
                    <Button
                        variant="ghost"
                        size="icon-sm"
                        :aria-label="`Take ${nameOf(group, at)} away`"
                        data-test="group-remove"
                        @click="drop(at)"
                    >
                        <Trash2 />
                    </Button>
                </Tip>
            </header>

            <ul class="flex flex-col">
                <li
                    v-for="(key, place) in group.apps"
                    :key="key"
                    class="groups-app"
                    :class="{ 'opacity-40': held === key }"
                    draggable="true"
                    :data-app="key"
                    @dragstart="lift($event, key)"
                    @dragend="held = over = null"
                    @drop.prevent.stop="land(at, key)"
                >
                    <GripVertical class="groups-grip" aria-hidden="true" />
                    <component
                        :is="APPS[key].icon"
                        class="size-4 shrink-0"
                        aria-hidden="true"
                    />
                    <span class="min-w-0 flex-1 truncate">{{
                        APPS[key].title
                    }}</span>
                    <Tip :text="onLabel">
                        <span>
                            <Switch
                                :model-value="isOn(key)"
                                :aria-label="`${APPS[key].title}: ${onLabel}`"
                                data-test="app-on"
                                @update:model-value="switchOn(key, $event)"
                            />
                        </span>
                    </Tip>
                    <DropdownMenu>
                        <DropdownMenuTrigger as-child>
                            <Button
                                variant="ghost"
                                size="icon-sm"
                                :aria-label="`Move ${APPS[key].title}`"
                                data-test="app-move"
                            >
                                <EllipsisVertical />
                            </Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end">
                            <DropdownMenuItem
                                :disabled="place === 0"
                                @select="step(at, key, -1)"
                                ><ArrowUp /> Up</DropdownMenuItem
                            >
                            <DropdownMenuItem
                                :disabled="place === group.apps.length - 1"
                                @select="step(at, key, 1)"
                                ><ArrowDown /> Down</DropdownMenuItem
                            >
                            <DropdownMenuSeparator v-if="groups.length > 1" />
                            <template v-for="(other, to) in groups" :key="to">
                                <DropdownMenuItem
                                    v-if="to !== at"
                                    :data-test="`app-to-${to}`"
                                    @select="move(key, to)"
                                    >To
                                    {{ nameOf(other, to) }}</DropdownMenuItem
                                >
                            </template>
                            <DropdownMenuSeparator />
                            <DropdownMenuItem
                                data-test="app-to-out"
                                @select="move(key, 'out')"
                                >Not in the sidebar</DropdownMenuItem
                            >
                        </DropdownMenuContent>
                    </DropdownMenu>
                </li>
            </ul>
            <p v-if="!group.apps.length" class="groups-empty">
                Drag apps here, or move them from their menu.
            </p>
        </section>

        <Button
            variant="outline"
            size="sm"
            class="self-start"
            data-test="group-add"
            @click="add"
        >
            <Plus /> A group
        </Button>

        <!-- Out of the sidebar: never shown, and so never on -->
        <section
            class="groups-card groups-out"
            :class="{ 'groups-over': over === 'out' }"
            data-group-out
            @dragover.prevent="over = 'out'"
            @dragleave.self="over = null"
            @drop.prevent="land('out')"
        >
            <h3 class="groups-out-title">Not in the sidebar</h3>
            <ul v-if="out.length" class="flex flex-wrap gap-1.5">
                <li
                    v-for="key in out"
                    :key="key"
                    class="groups-chip"
                    draggable="true"
                    :data-app="key"
                    @dragstart="lift($event, key)"
                    @dragend="held = over = null"
                >
                    <component
                        :is="APPS[key].icon"
                        class="size-3.5"
                        aria-hidden="true"
                    />
                    {{ APPS[key].title }}
                    <DropdownMenu v-if="groups.length">
                        <DropdownMenuTrigger as-child>
                            <button
                                type="button"
                                class="groups-chip-add"
                                :aria-label="`Put ${APPS[key].title} in a group`"
                                data-test="app-place"
                            >
                                <Plus class="size-3.5" />
                            </button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end">
                            <DropdownMenuItem
                                v-for="(other, to) in groups"
                                :key="to"
                                :data-test="`app-to-${to}`"
                                @select="move(key, to)"
                                >To {{ nameOf(other, to) }}</DropdownMenuItem
                            >
                        </DropdownMenuContent>
                    </DropdownMenu>
                </li>
            </ul>
            <p v-else class="groups-empty">Every app has a place.</p>
        </section>
    </div>
</template>

<style scoped>
.groups-card {
    display: flex;
    flex-direction: column;
    gap: 0.375rem;
    padding: 0.5rem;
    border: 1px solid var(--border);
    border-radius: var(--radius-xl);
    background-color: var(--card);
    transition: border-color 120ms;
}

.groups-over {
    border-color: var(--primary);
}

/* A heading that reads as one, its box shown only to be typed in */
.groups-heading {
    font-size: 0.75rem;
    font-weight: 600;
    letter-spacing: 0.04em;
    text-transform: uppercase;
    color: var(--muted-foreground);
    border-color: transparent;
    background-color: transparent;
    box-shadow: none;
}

.groups-heading:hover,
.groups-heading:focus-visible {
    color: var(--foreground);
    border-color: var(--input);
}

.groups-app {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    min-height: 2.5rem;
    padding: 0 0.25rem;
    font-size: 0.875rem;
    border-radius: var(--radius-md);
}

.groups-app:hover {
    background-color: var(--muted);
}

.groups-grip {
    width: 0.875rem;
    height: 0.875rem;
    flex-shrink: 0;
    color: var(--muted-foreground);
    cursor: grab;
}

/* No dragging under a finger: the menu moves it there */
@media (pointer: coarse) {
    .groups-grip {
        display: none;
    }
}

.groups-empty {
    padding: 0.5rem 0.25rem;
    font-size: 0.75rem;
    color: var(--muted-foreground);
}

.groups-out {
    border-style: dashed;
    background-color: transparent;
}

.groups-out-title {
    font-size: 0.75rem;
    font-weight: 600;
    color: var(--muted-foreground);
}

.groups-chip {
    display: inline-flex;
    align-items: center;
    gap: 0.375rem;
    padding: 0.25rem 0.25rem 0.25rem 0.5rem;
    font-size: 0.8125rem;
    border: 1px solid var(--border);
    border-radius: 999px;
    background-color: var(--background);
    cursor: grab;
}

.groups-chip-add {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 1.5rem;
    height: 1.5rem;
    border-radius: 999px;
    color: var(--muted-foreground);
}

.groups-chip-add:hover {
    color: var(--foreground);
    background-color: var(--muted);
}
</style>
