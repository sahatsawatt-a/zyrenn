<script setup lang="ts">
import SearchField from '@/components/common/SearchField.vue';
import {
    ArrowLeft,
    ChevronRight,
    PanelLeftClose,
    Search,
    SlidersHorizontal,
    X,
    Zap,
} from '@lucide/vue';
import { useLocalStorage } from '@vueuse/core';
import { computed, ref, watch } from 'vue';
import { Button } from '@/components/ui/button';
import {
    iconOf,
    isRawApi,
    toneOf,
    TRIGGER_STRIP,
} from '@/features/workflow/steps';
import type { NodeType } from '@/features/workflow/types';
import PaletteStep from './PaletteStep.vue';
import ServiceChooser from './ServiceChooser.vue';
import Tip from '@/components/common/Tip.vue';

// The kinds of step, found three ways: by searching -- always on top, by
// name, what it does, its group or its kind -- by group, a short list of
// rows under three headings (general steps, those on the app's own things,
// then the services it reaches, as the server sorts them), each
// opened to its steps set out in parts. A service's API, one step a call
// as it is, has a tab of its own -- the friendly steps would be said twice
// over beside it -- and a search on either tab says what the other has. A
// step is dragged onto the canvas, or clicked to add it beside the last --
// or after the step whose "+" was pressed. With nothing yet to start a run,
// what starts one is offered first. Each person chooses the services
// listed: the rest are left out of the groups and of a search, which says
// how many of theirs match and shows them when asked.

const props = defineProps<{
    types: NodeType[];
    groups: Record<string, string>;
    // A group in parts: each part's name and its kinds, in the order shown
    sections?: Record<string, Record<string, string[]>>;
    // The step the next one is joined to, and by which way out
    after?: { label: string; way: string } | null;
    // Over the canvas rather than beside it, on a narrow screen
    compact?: boolean;
    // The workflow has something that starts a run
    started?: boolean;
    // The heading each group is listed under, in order; any other is a service
    headings?: Record<string, 'general' | 'zyrenn'>;
    // The services listed, by group; null for every one
    chosen?: string[] | null;
    // The services of the owner's connections
    connected?: string[];
}>();

const emit = defineEmits<{
    add: [type: NodeType];
    choose: [services: string[] | null];
    close: [];
    forget: [];
}>();

// The headings groups are listed under, as the server sorts them
const HEADINGS = { general: 'General', zyrenn: 'ZyrenN', services: 'Services' };
// Every trigger, gathered: what is offered first with nothing to start a run
const STARTS = 'starts';

const query = ref('');
const asked = computed(() => query.value.trim().toLowerCase());
// The group opened, or none: the list of groups
const opened = ref<string | null>(null);
// Choosing the services listed, in place of the groups
const choosing = ref(false);

// The friendly steps, or the APIs' calls as they are
const tab = ref<'steps' | 'api'>('steps');

// Parts folded away, as they were left: "line:Rich menus"
const folded = useLocalStorage<string[]>('workflow.palette.folded', []);

const fold = (part: string) =>
    (folded.value = folded.value.includes(part)
        ? folded.value.filter((one) => one !== part)
        : [...folded.value, part]);

// The groups that are services: those under no heading
const services = computed(() =>
    Object.keys(props.groups).filter((key) => !props.headings?.[key]),
);
// The services left out of the list, as the person chose
const hidden = computed(
    () =>
        new Set(
            props.chosen
                ? services.value.filter((key) => !props.chosen!.includes(key))
                : [],
        ),
);
// A search asked to show what is in those too
const withHidden = ref(false);
const listed = (type: NodeType) => !hidden.value.has(type.group);

// Nothing leads into what starts a run
const usable = computed(() =>
    props.types.filter((type) => !(props.after && type.trigger)),
);
// Those of the tab shown, and of the other one
const onTab = (type: NodeType, which = tab.value) =>
    isRawApi(type) === (which === 'api');
const shown = computed(() =>
    usable.value.filter((type) => onTab(type) && listed(type)),
);

const titleOf = (group: string) =>
    group === STARTS ? 'Start a run' : (props.groups[group] ?? group);

// Each group's kinds: what starts a run first, then what it can do
const kindsOf = (group: string) =>
    shown.value
        .filter((type) =>
            group === STARTS ? type.trigger : type.group === group,
        )
        .sort((a, b) => Number(b.trigger) - Number(a.trigger));

type Row = { key: string; title: string; count: number; looks: NodeType };

const row = (key: string): Row | null => {
    const kinds = kindsOf(key);
    // Drawn as one of its own: the first that does something, not one that starts
    const looks = kinds.find((type) => !type.trigger) ?? kinds[0];

    return looks
        ? { key, title: titleOf(key), count: kinds.length, looks }
        : null;
};

const rows = computed(() => {
    const keys = Object.keys(props.groups);
    const placed = props.headings ?? {};
    const under = (heading: 'general' | 'zyrenn') =>
        Object.keys(placed).filter(
            (key) => placed[key] === heading && keys.includes(key),
        );

    return {
        starts:
            !props.after && !props.started && tab.value === 'steps'
                ? row(STARTS)
                : null,
        lists: [
            { heading: 'general' as const, keys: under('general') },
            { heading: 'zyrenn' as const, keys: under('zyrenn') },
            {
                heading: 'services' as const,
                keys: keys.filter((key) => !placed[key]),
            },
        ].map((list) => ({
            ...list,
            title: HEADINGS[list.heading],
            rows: list.keys.map(row).filter((one) => one !== null),
        })),
    };
});

// The open group, in its parts; those in no part before them all
const parts = computed(() => {
    const group = opened.value;

    if (!group) {
        return [];
    }

    const kinds = kindsOf(group);
    // On the API tab a group's calls are the whole of it: no parts
    const named = Object.entries(
        group === STARTS || tab.value === 'api'
            ? {}
            : (props.sections?.[group] ?? {}),
    )
        .map(([name, listed]) => ({
            name,
            id: `${group}:${name}`,
            types: listed
                .map((kind) => kinds.find((type) => type.type === kind))
                .filter((type) => type !== undefined),
        }))
        .filter((part) => part.types.length)
        .map((part) => ({ ...part, open: !folded.value.includes(part.id) }));
    const placed = new Set(
        named.flatMap((part) => part.types.map((type) => type.type)),
    );

    // What starts a run, gathered: under the group each is of
    if (group === STARTS) {
        return Object.keys(props.groups)
            .map((key) => ({
                name: props.groups[key],
                id: `${STARTS}:${key}`,
                open: !folded.value.includes(`${STARTS}:${key}`),
                types: kinds.filter((type) => type.group === key),
            }))
            .filter((part) => part.types.length);
    }

    return [
        {
            name: '',
            id: group,
            open: true,
            types: kinds.filter((type) => !placed.has(type.type)),
        },
        ...named,
    ].filter((part) => part.types.length);
});

// Searched for: what matches every word, the best first -- its name
// starting so, then its name, then its group or kind, then what it does --
// each group's together, the group with the best one first
const search = (pool: NodeType[]) => {
    if (!asked.value) {
        return [];
    }

    const words = asked.value.split(/\s+/);
    const order = Object.keys(props.groups);
    const scored = pool
        .map((type) => {
            const label = type.label.toLowerCase();
            const group = titleOf(type.group).toLowerCase();
            const all = `${label} ${group} ${type.type} ${type.description.toLowerCase()}`;

            if (!words.every((word) => all.includes(word))) {
                return null;
            }

            const score = label.startsWith(asked.value)
                ? 0
                : label.includes(asked.value)
                  ? 1
                  : `${group} ${type.type}`.includes(asked.value)
                    ? 2
                    : words.every((word) => label.includes(word))
                      ? 3
                      : 4;

            return { type, score };
        })
        .filter((one) => one !== null);
    const groups = new Map<string, { score: number; types: typeof scored }>();

    for (const one of scored) {
        const group = groups.get(one.type.group) ?? {
            score: one.score,
            types: [],
        };
        group.score = Math.min(group.score, one.score);
        group.types.push(one);
        groups.set(one.type.group, group);
    }

    return [...groups.entries()]
        .sort(
            ([a, one], [b, other]) =>
                one.score - other.score || order.indexOf(a) - order.indexOf(b),
        )
        .map(([key, group]) => ({
            key,
            title: titleOf(key),
            types: group.types
                .sort((a, b) => a.score - b.score)
                .map((one) => one.type),
        }));
};

const counted = (groups: ReturnType<typeof search>) =>
    groups.reduce((all, group) => all + group.types.length, 0);
const reached = (type: NodeType) => withHidden.value || listed(type);

const found = computed(() =>
    search(
        withHidden.value
            ? usable.value.filter((type) => onTab(type))
            : shown.value,
    ),
);
// How many the other tab has for the same words
const elsewhere = computed(() =>
    asked.value
        ? counted(
              search(
                  usable.value.filter((type) => !onTab(type) && reached(type)),
              ),
          )
        : 0,
);
// How many on this tab are in services left out of the list
const inHidden = computed(() =>
    asked.value && !withHidden.value && hidden.value.size
        ? counted(
              search(
                  usable.value.filter((type) => onTab(type) && !listed(type)),
              ),
          )
        : 0,
);
const other = computed(() => (tab.value === 'api' ? 'steps' : 'api'));

// Each tab opens at its list of groups
watch(tab, () => (opened.value = null));

// A search started from inside a group looks everywhere -- but while
// choosing services it narrows that list. A new search keeps to what is
// listed again.
watch(asked, (now, was) => {
    if (now && !choosing.value) {
        opened.value = null;
    }

    if (!now || !was) {
        withHidden.value = false;
    }
});

function startChoosing() {
    choosing.value = true;
    opened.value = null;
    query.value = '';
}

function stopChoosing() {
    choosing.value = false;
    query.value = '';
}

// The services with a connection of the owner's: a kind of theirs takes one
const connectedServices = computed(() => {
    const have = new Set(props.connected ?? []);

    return new Set(
        props.types
            .filter((type) =>
                type.config.some(
                    (setting) =>
                        setting.type === 'connection' &&
                        setting.services?.some(
                            (service) => service !== 'ai' && have.has(service),
                        ),
                ),
            )
            .map((type) => type.group)
            .filter((group) => services.value.includes(group)),
    );
});

// Each service as a row of the chooser, narrowed by the search
const serviceRows = computed(() =>
    services.value
        .map((key) => {
            const kinds = props.types.filter((type) => type.group === key);
            const looks = kinds.find((type) => !type.trigger) ?? kinds[0];

            return looks
                ? {
                      key,
                      title: titleOf(key),
                      count: kinds.length,
                      looks,
                      on: !hidden.value.has(key),
                      connected: connectedServices.value.has(key),
                  }
                : null;
        })
        .filter((one) => one !== null)
        .filter(
            (one) =>
                !asked.value ||
                asked.value
                    .split(/\s+/)
                    .every((word) =>
                        `${one.title} ${one.key}`.toLowerCase().includes(word),
                    ),
        ),
);

// What is chosen, in the palette's order; every one ticked is none chosen,
// so a service added later is listed too
function choose(keys: string[]) {
    const on = services.value.filter((key) => keys.includes(key));

    emit('choose', on.length === services.value.length ? null : on);
}

function setService(key: string, on: boolean) {
    const now = services.value.filter((one) => !hidden.value.has(one));

    choose(on ? [...now, key] : now.filter((one) => one !== key));
}

function pickServices(which: 'all' | 'none' | 'connected') {
    choose(
        which === 'all'
            ? services.value
            : which === 'none'
              ? []
              : [...connectedServices.value],
    );
}

function add(type: NodeType) {
    emit('add', type);
}

// Enter adds the best match (ticks the first service, while choosing);
// Escape clears the search, then goes back
function pickFirst() {
    if (choosing.value) {
        const one = serviceRows.value[0];

        if (one) {
            setService(one.key, !one.on);
        }

        return;
    }

    const first = found.value[0]?.types[0];

    if (first) {
        add(first);
    }
}

function back() {
    if (query.value) {
        query.value = '';
    } else if (choosing.value) {
        stopChoosing();
    } else {
        opened.value = null;
    }
}
</script>

<template>
    <aside
        class="bg-background flex flex-col"
        :class="compact ? 'absolute inset-0 z-20' : 'w-56 shrink-0 border-r'"
        data-step-palette
    >
        <div class="flex items-center gap-1.5 border-b p-2">
            <SearchField
                v-model="query"
                class="flex-1"
                :placeholder="choosing ? 'Find a service' : 'Find a step'"
                compact
                :esc-clears="false"
                data-palette-search
                @keydown.enter.prevent="pickFirst"
                @keydown.esc="back"
            />
            <Tip text="Hide the steps">
                <Button
                    size="icon-sm"
                    variant="ghost"
                    aria-label="Hide the steps"
                    data-palette-close
                    @click="emit('close')"
                >
                    <X v-if="compact" />
                    <PanelLeftClose v-else />
                </Button>
            </Tip>
        </div>

        <div
            v-if="!choosing"
            class="bg-muted/60 mx-2 mt-2 grid grid-cols-2 gap-0.5 rounded-md p-0.5 text-xs font-medium"
            role="tablist"
            aria-label="Which steps"
        >
            <button
                v-for="one in ['steps', 'api'] as const"
                :key="one"
                type="button"
                role="tab"
                class="rounded px-2 transition-colors"
                :class="[
                    compact ? 'py-1.5' : 'py-1',
                    tab === one
                        ? 'bg-background text-foreground shadow-sm'
                        : 'text-muted-foreground hover:text-foreground',
                ]"
                :aria-selected="tab === one"
                :data-palette-tab="one"
                @click="tab = one"
            >
                {{ one === 'api' ? 'API calls' : 'Steps' }}
            </button>
        </div>

        <p
            v-if="after"
            class="bg-primary/5 flex items-center gap-1.5 border-b py-1.5 pr-1.5 pl-3 text-xs"
            data-palette-after
        >
            <span class="min-w-0 flex-1 truncate">
                Next after <b class="font-medium">{{ after.label }}</b>
                <template v-if="after.way"> · {{ after.way }}</template>
            </span>
            <Tip text="Add it on its own instead">
                <Button
                    size="icon-sm"
                    variant="ghost"
                    class="size-6"
                    aria-label="Add it on its own instead"
                    @click="emit('forget')"
                >
                    <X />
                </Button>
            </Tip>
        </p>

        <div class="flex-1 overflow-y-auto p-2">
            <!-- The services listed, ticked -->
            <ServiceChooser
                v-if="choosing"
                :rows="serviceRows"
                :total="services.length"
                :shown-count="services.length - hidden.size"
                :any-connected="connectedServices.size > 0"
                :asked="query.trim()"
                :compact="compact"
                @set="setService"
                @pick="pickServices"
                @back="stopChoosing"
            />

            <!-- Searched for: every match, by group -->
            <template v-else-if="asked">
                <section
                    v-for="group in found"
                    :key="group.key"
                    class="mb-2"
                    :data-palette-found="group.key"
                >
                    <h3
                        class="text-muted-foreground mb-0.5 px-1.5 text-[11px] font-medium tracking-wide uppercase"
                    >
                        {{ group.title }}
                        <span
                            v-if="hidden.has(group.key)"
                            class="normal-case opacity-70"
                            >· not listed</span
                        >
                    </h3>
                    <PaletteStep
                        v-for="type in group.types"
                        :key="type.type"
                        :type="type"
                        :compact="compact"
                        :within="group.title"
                        @add="add"
                    />
                </section>
                <p
                    v-if="!found.length"
                    class="text-muted-foreground px-1 text-sm"
                >
                    {{
                        tab === 'api'
                            ? 'No API call matches.'
                            : 'No step matches.'
                    }}
                </p>
                <button
                    v-if="elsewhere"
                    type="button"
                    class="text-primary mt-1 px-1 text-left text-xs font-medium hover:underline"
                    data-palette-elsewhere
                    @click="tab = other"
                >
                    {{ elsewhere }}
                    {{
                        other === 'api'
                            ? elsewhere === 1
                                ? 'API call matches'
                                : 'API calls match'
                            : elsewhere === 1
                              ? 'step matches'
                              : 'steps match'
                    }}
                    · show
                </button>
                <button
                    v-if="inHidden"
                    type="button"
                    class="text-primary mt-1 block px-1 text-left text-xs font-medium hover:underline"
                    data-palette-in-hidden
                    @click="withHidden = true"
                >
                    {{ inHidden }}
                    {{
                        inHidden === 1
                            ? 'step in a service not listed'
                            : 'steps in services not listed'
                    }}
                    · show
                </button>
            </template>

            <!-- One group opened: its steps, in its parts -->
            <section v-else-if="opened" :data-palette-open="opened">
                <div class="mb-1 flex items-center gap-1">
                    <Tip text="All the groups">
                        <Button
                            size="icon-sm"
                            variant="ghost"
                            class="size-7"
                            aria-label="All the groups"
                            data-palette-back
                            @click="opened = null"
                        >
                            <ArrowLeft />
                        </Button>
                    </Tip>
                    <h3 class="min-w-0 flex-1 truncate text-sm font-medium">
                        {{ titleOf(opened) }}
                    </h3>
                </div>
                <template v-for="part in parts" :key="part.id">
                    <button
                        v-if="part.name"
                        type="button"
                        class="text-muted-foreground hover:text-foreground mt-1 flex w-full items-center gap-1 rounded-md px-1 py-1 text-left text-xs font-medium"
                        :aria-expanded="part.open"
                        :data-palette-part="part.id"
                        @click="fold(part.id)"
                    >
                        <ChevronRight
                            class="size-3 shrink-0 transition-transform"
                            :class="{ 'rotate-90': part.open }"
                        />
                        <span class="min-w-0 flex-1 truncate">{{
                            part.name
                        }}</span>
                        <span class="tabular-nums opacity-60">{{
                            part.types.length
                        }}</span>
                    </button>
                    <template v-if="part.open">
                        <PaletteStep
                            v-for="type in part.types"
                            :key="type.type"
                            :type="type"
                            :compact="compact"
                            :within="
                                opened === STARTS
                                    ? groups[type.group]
                                    : titleOf(opened)
                            "
                            @add="add"
                        />
                    </template>
                </template>
            </section>

            <!-- The groups, as rows -->
            <template v-else>
                <button
                    v-if="rows.starts"
                    type="button"
                    class="mb-2 flex w-full items-center gap-2 rounded-md border border-emerald-500/30 bg-emerald-500/5 px-2 text-left transition-colors hover:bg-emerald-500/10"
                    :class="compact ? 'py-2.5' : 'py-2'"
                    :data-palette-group="rows.starts.key"
                    :data-palette-title="rows.starts.title"
                    @click="opened = rows.starts.key"
                >
                    <span
                        class="flex size-6 shrink-0 items-center justify-center rounded-md text-white"
                        :class="TRIGGER_STRIP"
                    >
                        <Zap class="size-3.5" />
                    </span>
                    <span class="min-w-0 flex-1">
                        <span class="block text-sm font-medium">{{
                            rows.starts.title
                        }}</span>
                        <span class="text-muted-foreground block text-xs"
                            >Every way a run can begin</span
                        >
                    </span>
                    <ChevronRight class="text-muted-foreground size-4" />
                </button>

                <template v-for="list in rows.lists" :key="list.heading">
                    <div
                        v-if="list.heading === 'services'"
                        class="mt-1 mb-0.5 flex items-center gap-1 pr-0.5 pl-1.5"
                    >
                        <h3
                            class="text-muted-foreground min-w-0 flex-1 text-[11px] font-medium tracking-wide uppercase"
                            :data-palette-heading="list.heading"
                        >
                            {{ list.title }}
                        </h3>
                        <Tip text="Choose the services listed">
                            <Button
                                size="sm"
                                variant="ghost"
                                class="text-muted-foreground h-6 gap-1 px-1.5 text-xs"
                                data-palette-choose
                                @click="startChoosing"
                            >
                                <SlidersHorizontal class="size-3" />
                                Choose
                            </Button>
                        </Tip>
                    </div>
                    <h3
                        v-else-if="list.rows.length"
                        class="text-muted-foreground mt-1 mb-0.5 px-1.5 text-[11px] font-medium tracking-wide uppercase"
                        :data-palette-heading="list.heading"
                    >
                        {{ list.title }}
                    </h3>
                    <button
                        v-for="one in list.rows"
                        :key="one.key"
                        type="button"
                        class="hover:bg-muted/60 flex w-full items-center gap-2 rounded-md px-1.5 text-left transition-colors"
                        :class="compact ? 'py-2' : 'py-1'"
                        :data-palette-group="one.key"
                        :data-palette-title="one.title"
                        @click="opened = one.key"
                    >
                        <span
                            class="flex size-6 shrink-0 items-center justify-center rounded-md"
                            :class="toneOf(one.looks).tile"
                        >
                            <component
                                :is="iconOf(one.looks)"
                                class="size-3.5"
                            />
                        </span>
                        <span class="min-w-0 flex-1 truncate text-sm">{{
                            one.title
                        }}</span>
                        <span
                            class="text-muted-foreground text-xs tabular-nums"
                            >{{ one.count }}</span
                        >
                        <ChevronRight
                            class="text-muted-foreground size-3.5 shrink-0"
                        />
                    </button>
                    <button
                        v-if="list.heading === 'services' && hidden.size"
                        type="button"
                        class="text-muted-foreground hover:text-foreground mt-0.5 w-full px-1.5 py-1 text-left text-xs"
                        data-palette-not-listed
                        @click="startChoosing"
                    >
                        {{
                            list.rows.length
                                ? `${hidden.size} more not listed · choose`
                                : 'No service chosen · choose'
                        }}
                    </button>
                </template>
            </template>
        </div>
    </aside>
</template>
