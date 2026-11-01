<script setup lang="ts">
import { Check, ChevronDown, Plus, X } from '@lucide/vue';
import { computed, ref } from 'vue';
import PickOrAdd from '@/components/common/PickOrAdd.vue';
import Tip from '@/components/common/Tip.vue';
import { Input } from '@/components/ui/input';
import {
    Popover,
    PopoverContent,
    PopoverTrigger,
} from '@/components/ui/popover';
import {
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
    SelectValue,
} from '@/components/ui/select';
import type {
    Action,
    Transition,
    Value,
} from '@/features/prototypes/interactions';
import { OVERLAY_PLACES, TRANSITIONS } from '../../model/links';
import {
    KINDS,
    PLACE_WORDS,
    TRANSITION_WORDS,
    fresh,
    kindOf,
    unavailable,
} from './actionKinds';
import type { Kind } from './actionKinds';
import SaveToTable from './SaveToTable.vue';
import type { ProjectTable } from './tables';

// One thing that happens in Play, picked as a person says it: go to a
// screen, open one over this, go back, close what is over, show, hide or
// flip things here, set a value, do one thing or another by a value, or
// several in a row. What each needs is asked under it; an "if" and "several"
// hold actions of their own, picked the same way.
const props = withDefaults(
    defineProps<{
        modelValue: Action | null;
        // The prototype's screens, by id and what each is called
        screens: { id: string; title: string }[];
        // What is on this screen, to show, hide or flip
        things: { id: string; name: string }[];
        // The values already named on the board: fields and what is set
        names: string[];
        // The project's tables, to save a row to or delete one from
        tables?: ProjectTable[];
        // Inside an "if" or "several": how many deep, to keep it to two
        depth?: number;
        // Where its controls are found by tests: "tap", "tap-then"
        test: string;
    }>(),
    { depth: 0, tables: () => [] },
);

const emit = defineEmits<{ 'update:modelValue': [Action | null] }>();

// An "if" or "several" two deep is as far as the panel goes
const kinds = computed(() =>
    KINDS.filter((kind) => !kind.deep || props.depth < 2),
);

const action = computed(() => props.modelValue);

const kind = computed<Kind>(() => kindOf(action.value));

const set = (next: Action | null) => emit('update:modelValue', next);

// How a move looks, slide when it says nothing
const transition = computed(
    () =>
        (action.value as { transition?: Transition } | null)?.transition ??
        'slide',
);

const pickKind = (next: unknown) => set(fresh(next as Kind, props));

const patch = (fields: Record<string, unknown>) =>
    set({ ...(action.value as object), ...fields } as Action);

const without = (field: string) => {
    const copy = { ...(action.value as Record<string, unknown>) };
    delete copy[field];
    set(copy as Action);
};

// --------------------------------------------------- show, hide, flip
const chosen = computed<string[]>(() => {
    const now = action.value as Record<string, unknown> | null;

    return now && Array.isArray(now[kind.value])
        ? (now[kind.value] as string[])
        : [];
});

const thingsSaid = computed(() => {
    const names = chosen.value.map(
        (id) => props.things.find((thing) => thing.id === id)?.name ?? '?',
    );

    return names.length === 1 ? names[0] : `${names.length} things`;
});

const flipThing = (id: string) => {
    const next = chosen.value.includes(id)
        ? chosen.value.filter((each) => each !== id)
        : [...chosen.value, id];

    // The last one taken off leaves nothing to do
    set(next.length ? ({ [kind.value]: next } as Action) : null);
};

// ------------------------------------------------------------ set, if
const valueKind = (value: Value | undefined) =>
    value === true ? 'on' : value === false ? 'off' : 'text';

const setValue = (which: unknown) =>
    patch({
        value: which === 'on' ? true : which === 'off' ? false : '',
    });

const ifTest = computed(() =>
    action.value && 'if' in action.value && 'equals' in action.value
        ? 'equals'
        : 'set',
);

const pickIfTest = (which: unknown) =>
    which === 'equals' ? patch({ equals: '' }) : without('equals');

// The column of a save whose words are being written (SaveToTable)
const writing = ref<number | null>(null);

// ------------------------------------------------------------ several
const steps = computed<Action[]>(() =>
    action.value && 'all' in action.value ? action.value.all : [],
);

const setStep = (at: number, step: Action | null) => {
    const next = steps.value
        .map((each, index) => (index === at ? step : each))
        .filter((each): each is Action => !!each);

    set(next.length ? { all: next } : null);
};

const addStep = () => set({ all: [...steps.value, { back: true }] });
</script>
<template>
    <div class="action-picker" :data-depth="depth">
        <Select :model-value="kind" @update:model-value="pickKind">
            <SelectTrigger
                size="sm"
                class="h-8 w-full text-xs"
                :aria-label="`What it does`"
                :data-test="`${test}-kind`"
                :data-value="kind"
            >
                <SelectValue />
            </SelectTrigger>
            <SelectContent>
                <SelectItem
                    v-for="each in kinds"
                    :key="each.value"
                    :value="each.value"
                    :disabled="unavailable(each.value, props)"
                    class="text-xs"
                    :data-test="`${test}-kind-${each.value}`"
                    >{{ each.label }}</SelectItem
                >
            </SelectContent>
        </Select>

        <!-- Go to, open over: which screen, and how -->
        <div v-if="action && 'to' in action" class="action-details">
            <Select
                :model-value="action.to"
                @update:model-value="patch({ to: String($event) })"
            >
                <SelectTrigger
                    size="sm"
                    class="h-8 w-full text-xs"
                    aria-label="Which screen"
                    :data-test="`${test}-screen`"
                    :data-value="action.to"
                >
                    <SelectValue placeholder="A screen" />
                </SelectTrigger>
                <SelectContent>
                    <SelectItem
                        v-for="each in screens"
                        :key="each.id"
                        :value="each.id"
                        class="text-xs"
                        :data-test="`${test}-screen-${each.id}`"
                        >{{ each.title }}</SelectItem
                    >
                </SelectContent>
            </Select>
            <Select
                v-if="action.overlay"
                :model-value="action.overlay"
                @update:model-value="patch({ overlay: $event })"
            >
                <SelectTrigger
                    size="sm"
                    class="h-8 w-full text-xs"
                    aria-label="Where it opens"
                    :data-test="`${test}-place`"
                >
                    <SelectValue />
                </SelectTrigger>
                <SelectContent>
                    <SelectItem
                        v-for="place in OVERLAY_PLACES"
                        :key="place"
                        :value="place"
                        class="text-xs"
                        >{{ PLACE_WORDS[place] }}</SelectItem
                    >
                </SelectContent>
            </Select>
        </div>

        <!-- Go to, back: how the move looks -->
        <div
            v-if="action && (kind === 'to' || kind === 'back')"
            class="action-details"
        >
            <Select
                :model-value="transition"
                @update:model-value="
                    $event === 'slide'
                        ? without('transition')
                        : patch({ transition: $event })
                "
            >
                <SelectTrigger
                    size="sm"
                    class="h-8 w-full text-xs"
                    aria-label="How it moves"
                    :data-test="`${test}-transition`"
                >
                    <SelectValue />
                </SelectTrigger>
                <SelectContent>
                    <SelectItem
                        v-for="transition in TRANSITIONS"
                        :key="transition"
                        :value="transition"
                        class="text-xs"
                        >{{ TRANSITION_WORDS[transition] }}</SelectItem
                    >
                </SelectContent>
            </Select>
        </div>

        <!-- Show, hide, flip: which of what is on this screen -->
        <Popover v-if="kind === 'show' || kind === 'hide' || kind === 'toggle'">
            <PopoverTrigger as-child>
                <button
                    type="button"
                    class="action-details action-things"
                    :data-test="`${test}-things`"
                >
                    <span class="truncate">{{ thingsSaid }}</span>
                    <ChevronDown class="size-3.5 shrink-0 opacity-60" />
                </button>
            </PopoverTrigger>
            <PopoverContent
                align="start"
                class="max-h-72 w-56 overflow-y-auto p-1"
            >
                <button
                    v-for="thing in things"
                    :key="thing.id"
                    type="button"
                    class="action-thing"
                    :data-test="`${test}-thing-${thing.id}`"
                    @click="flipThing(thing.id)"
                >
                    <Check
                        class="size-3.5 shrink-0"
                        :class="
                            chosen.includes(thing.id)
                                ? 'opacity-100'
                                : 'opacity-0'
                        "
                    />
                    <span class="truncate">{{ thing.name }}</span>
                </button>
            </PopoverContent>
        </Popover>

        <!-- Set: a name, and on, off or words -->
        <div v-if="action && 'set' in action" class="action-details">
            <PickOrAdd
                :model-value="action.set"
                :options="names"
                label="Value"
                placeholder="A name"
                add-label="Name it"
                :max-length="40"
                class="h-8 text-xs"
                :data-test="`${test}-name`"
                @update:model-value="$event && patch({ set: $event })"
            />
            <Select
                :model-value="valueKind(action.value)"
                @update:model-value="setValue"
            >
                <SelectTrigger
                    size="sm"
                    class="h-8 w-full text-xs"
                    aria-label="To what"
                    :data-test="`${test}-value-kind`"
                >
                    <SelectValue />
                </SelectTrigger>
                <SelectContent>
                    <SelectItem value="on" class="text-xs">to on</SelectItem>
                    <SelectItem value="off" class="text-xs">to off</SelectItem>
                    <SelectItem value="text" class="text-xs"
                        >to words…</SelectItem
                    >
                </SelectContent>
            </Select>
            <Input
                v-if="typeof action.value === 'string'"
                :model-value="action.value"
                class="h-8 text-xs"
                placeholder="The words"
                aria-label="The words"
                :data-test="`${test}-value`"
                @change="
                    patch({ value: ($event.target as HTMLInputElement).value })
                "
            />
        </div>

        <!-- Save to a table, or delete its current row: which table, and
             for a save, a new row or the current one, and what goes in it -->
        <SaveToTable
            v-if="action && (kind === 'save' || kind === 'remove')"
            v-model:writing="writing"
            :action="action"
            :kind="kind"
            :tables="tables"
            :names="names"
            :test="test"
            @patch="patch"
            @without="without"
        />

        <!-- If: a value, then one thing, otherwise another -->
        <div v-if="action && 'if' in action" class="action-details">
            <PickOrAdd
                :model-value="action.if"
                :options="names"
                label="Value"
                placeholder="A name"
                add-label="Name it"
                :max-length="40"
                class="h-8 text-xs"
                :data-test="`${test}-if`"
                @update:model-value="$event && patch({ if: $event })"
            />
            <Select :model-value="ifTest" @update:model-value="pickIfTest">
                <SelectTrigger
                    size="sm"
                    class="h-8 w-full text-xs"
                    aria-label="Is"
                    :data-test="`${test}-if-test`"
                >
                    <SelectValue />
                </SelectTrigger>
                <SelectContent>
                    <SelectItem value="set" class="text-xs">is on</SelectItem>
                    <SelectItem value="equals" class="text-xs"
                        >is exactly…</SelectItem
                    >
                </SelectContent>
            </Select>
            <Input
                v-if="'equals' in action"
                :model-value="String(action.equals ?? '')"
                class="h-8 text-xs"
                placeholder="What it is"
                aria-label="What it is"
                :data-test="`${test}-equals`"
                @change="
                    patch({ equals: ($event.target as HTMLInputElement).value })
                "
            />
            <p class="action-word">then</p>
            <ActionPicker
                :model-value="action.then"
                :screens="screens"
                :things="things"
                :names="names"
                :tables="tables"
                :depth="depth + 1"
                :test="`${test}-then`"
                @update:model-value="
                    $event ? patch({ then: $event }) : set(null)
                "
            />
            <template v-if="action.else">
                <p class="action-word">otherwise</p>
                <ActionPicker
                    :model-value="action.else"
                    :screens="screens"
                    :things="things"
                    :names="names"
                    :tables="tables"
                    :depth="depth + 1"
                    :test="`${test}-else`"
                    @update:model-value="
                        $event ? patch({ else: $event }) : without('else')
                    "
                />
            </template>
            <button
                v-else
                type="button"
                class="action-add"
                :data-test="`${test}-add-else`"
                @click="patch({ else: { back: true } })"
            >
                <Plus class="size-3.5" /> Otherwise
            </button>
        </div>

        <!-- Several: each step in turn -->
        <div v-if="kind === 'all'" class="action-details">
            <div v-for="(step, at) in steps" :key="at" class="action-step">
                <ActionPicker
                    class="min-w-0 flex-1"
                    :model-value="step"
                    :screens="screens"
                    :things="things"
                    :names="names"
                    :tables="tables"
                    :depth="depth + 1"
                    :test="`${test}-step-${at}`"
                    @update:model-value="setStep(at, $event)"
                />
                <Tip text="Take this step out">
                    <button
                        type="button"
                        class="action-remove"
                        aria-label="Take this step out"
                        @click="setStep(at, null)"
                    >
                        <X class="size-3.5" />
                    </button>
                </Tip>
            </div>
            <button
                type="button"
                class="action-add"
                :data-test="`${test}-add-step`"
                @click="addStep"
            >
                <Plus class="size-3.5" /> Another step
            </button>
        </div>
    </div>
</template>

<style scoped>
.action-picker {
    display: flex;
    min-width: 0;
    flex-direction: column;
    gap: 0.25rem;
}

/* What a kind needs, under it and set in a little */
.action-details {
    display: flex;
    flex-direction: column;
    gap: 0.25rem;
    margin-left: 0.5rem;
    padding-left: 0.5rem;
    border-left: 1px solid var(--border);
}

.action-things {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 0.5rem;
    height: 2rem;
    padding: 0 0.5rem;
    font-size: 0.75rem;
    border: 1px solid var(--border);
    border-radius: var(--radius-md);
}

.action-thing {
    display: flex;
    width: 100%;
    align-items: center;
    gap: 0.5rem;
    padding: 0.375rem 0.5rem;
    font-size: 0.75rem;
    text-align: left;
    border-radius: var(--radius-sm);
}

.action-thing:hover {
    background-color: var(--muted);
}
</style>

<!-- What the picker shares with what it is made of (SaveToTable), which a
     scoped style would not reach -->
<style>
.action-picker .action-word {
    font-size: 0.6875rem;
    color: var(--muted-foreground);
}

.action-picker .action-step {
    display: flex;
    align-items: flex-start;
    gap: 0.25rem;
}

.action-picker .action-add,
.action-picker .action-remove {
    display: inline-flex;
    align-items: center;
    gap: 0.25rem;
    font-size: 0.75rem;
    color: var(--muted-foreground);
    border-radius: var(--radius-sm);
}

.action-picker .action-add {
    align-self: flex-start;
    padding: 0.125rem 0.25rem;
}

.action-picker .action-remove {
    justify-content: center;
    width: 1.75rem;
    height: 2rem;
}

.action-picker .action-add:hover,
.action-picker .action-remove:hover {
    color: var(--foreground);
    background-color: var(--muted);
}
</style>
