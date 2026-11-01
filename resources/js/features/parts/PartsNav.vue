<script setup lang="ts">
import { computed, ref } from 'vue';
import {
    Select,
    SelectContent,
    SelectGroup,
    SelectItem,
    SelectLabel,
    SelectTrigger,
    SelectValue,
} from '@/components/ui/select';
import { recordOf } from '@/features/circuits/catalogue';
import {
    byKey,
    entryOf,
    groups,
    partName,
    schematicOf,
    shownSymbol,
    symbolGroups,
} from './list';
import type { Entry } from './list';

// The Parts page's list of parts: on a phone one list to choose from, on a
// desk a column beside the part, found by name, each symbol with the parts
// used as it, then the parts drawn as no symbol.

const picked = defineModel<string>('picked', { required: true });

const entry = computed(() => entryOf(picked.value) ?? null);
// The symbol whose parts are open in the list: the one shown, or the shown part's
const openSymbol = computed(
    () =>
        shownSymbol(picked.value)?.id ?? schematicOf(picked.value)?.id ?? null,
);

// What the list is narrowed to, by a part's name, what it is or is for
const finding = ref('');
const found = computed(() => {
    const words = finding.value.trim().toLowerCase();

    if (!words) {
        return groups.value;
    }

    return groups.value
        .map((group) => ({
            ...group,
            entries: group.entries.filter((each) =>
                each.options.some((option) => {
                    const model = byKey.value.get(option.key);
                    const record = recordOf(option.key);

                    return `${each.title} ${model?.title ?? ''} ${model?.about ?? ''} ${record?.use ?? ''} ${record?.option ?? ''} ${option.key}`
                        .toLowerCase()
                        .includes(words);
                }),
            ),
        }))
        .filter((group) => group.entries.length);
});

// The parts drawn as no symbol -- a breadboard, an Uno's board, a chip --
// in their own groups, a family as one entry
const looseGroups = computed(() =>
    found.value
        .map((group) => ({
            ...group,
            entries: group.entries.filter(
                (each) => !schematicOf(each.options[0].key),
            ),
        }))
        .filter((group) => group.entries.length),
);

// The symbols and their parts, narrowed by what is looked for
const foundSymbols = computed(() => {
    const words = finding.value.trim().toLowerCase();
    const matches = (key: string) =>
        `${partName(key)} ${byKey.value.get(key)?.about ?? ''} ${recordOf(key)?.use ?? ''} ${key}`
            .toLowerCase()
            .includes(words);

    return symbolGroups.value
        .map((group) => ({
            ...group,
            symbols: group.symbols
                .map((each) => {
                    const named = `${each.label} ${each.id}`
                        .toLowerCase()
                        .includes(words);

                    return {
                        ...each,
                        parts:
                            !words || named
                                ? each.parts
                                : each.parts.filter(matches),
                        named,
                    };
                })
                .filter((each) => !words || each.named || each.parts.length),
        }))
        .filter((group) => group.symbols.length);
});

// An entry chosen: its first option, unless one of its own is shown already
const choose = (chosen: Entry) => {
    if (!chosen.options.some((option) => option.key === picked.value)) {
        picked.value = chosen.options[0].key;
    }
};
const chosenEntry = computed({
    get: () => entry.value?.id ?? '',
    set: (id: string) => {
        const found = groups.value
            .flatMap((group) => group.entries)
            .find((each) => each.id === id);

        if (found) {
            choose(found);
        }
    },
});
// On a phone, one list: each symbol and the parts used as it, then the rest
const chosen = computed({
    get: () =>
        entry.value && !schematicOf(picked.value)
            ? `entry:${entry.value.id}`
            : picked.value,
    set: (value: string) => {
        if (value.startsWith('entry:')) {
            chosenEntry.value = value.slice(6);
        } else {
            picked.value = value;
        }
    },
});
</script>

<template>
    <!-- On a phone, a list to choose from, not a column to scroll past -->
    <Select v-model="chosen">
        <SelectTrigger
            class="w-full md:hidden"
            aria-label="Part"
            data-test="part-choose"
        >
            <SelectValue />
        </SelectTrigger>
        <SelectContent>
            <SelectGroup v-for="group in symbolGroups" :key="group.name">
                <SelectLabel>{{ group.name }}</SelectLabel>
                <template v-for="each in group.symbols" :key="each.id">
                    <SelectItem :value="`symbol:${each.id}`">
                        {{ each.label }}
                    </SelectItem>
                    <SelectItem
                        v-for="key in each.parts"
                        :key="key"
                        :value="key"
                        class="pl-6"
                    >
                        {{ partName(key) }}
                    </SelectItem>
                </template>
            </SelectGroup>
            <SelectGroup v-for="group in groups" :key="group.name">
                <SelectLabel>{{ group.name }}</SelectLabel>
                <template v-for="each in group.entries" :key="each.id">
                    <SelectItem
                        v-if="!schematicOf(each.options[0].key)"
                        :value="`entry:${each.id}`"
                    >
                        {{ each.title }}
                    </SelectItem>
                </template>
            </SelectGroup>
        </SelectContent>
    </Select>

    <!-- Beside the part, kept in view and scrolled on its own, found by name -->
    <nav
        class="space-y-4 self-start max-md:hidden md:sticky md:top-4 md:max-h-[calc(100dvh-2rem)] md:overflow-y-auto md:pr-1"
        aria-label="Parts"
    >
        <input
            v-model="finding"
            type="search"
            class="bg-background focus-visible:ring-ring sticky top-0 z-10 w-full rounded-md border px-2.5 py-1.5 text-sm outline-none focus-visible:ring-2"
            placeholder="Find a part"
            aria-label="Find a part"
            data-test="part-find"
        />
        <p
            v-if="!foundSymbols.length && !looseGroups.length"
            class="text-muted-foreground px-2 text-xs"
        >
            No part is called that.
        </p>
        <!-- Each symbol, and under it the parts used as it -->
        <section
            v-for="group in foundSymbols"
            :key="`symbols-${group.name}`"
            class="space-y-0.5"
        >
            <h2 class="text-muted-foreground px-2 text-xs font-medium">
                {{ group.name }}
            </h2>
            <template v-for="each in group.symbols" :key="each.id">
                <button
                    type="button"
                    class="hover:bg-muted flex w-full items-baseline gap-2 rounded-md px-2 py-1.5 text-left text-sm"
                    :class="{
                        'bg-muted font-medium': picked === `symbol:${each.id}`,
                    }"
                    :aria-current="
                        picked === `symbol:${each.id}` ? 'true' : undefined
                    "
                    :aria-expanded="
                        each.parts.length
                            ? openSymbol === each.id || !!finding
                            : undefined
                    "
                    :data-test="`symbol-${each.id}`"
                    @click="picked = `symbol:${each.id}`"
                >
                    <span class="flex-1">{{ each.label }}</span>
                    <span
                        v-if="each.parts.length"
                        class="text-muted-foreground text-xs font-normal"
                        >{{ each.parts.length }}</span
                    >
                </button>
                <div
                    v-if="
                        each.parts.length && (openSymbol === each.id || finding)
                    "
                    class="ml-3 space-y-0.5 border-l pl-1"
                >
                    <button
                        v-for="key in each.parts"
                        :key="key"
                        type="button"
                        class="hover:bg-muted flex w-full rounded-md px-2 py-1 text-left text-xs"
                        :class="{
                            'bg-muted font-medium': picked === key,
                        }"
                        :aria-current="picked === key ? 'true' : undefined"
                        :data-test="`part-${key}`"
                        @click="picked = key"
                    >
                        {{ partName(key) }}
                    </button>
                </div>
            </template>
        </section>

        <!-- The parts drawn as no symbol: boards, chips, pieces -->
        <section
            v-for="group in looseGroups"
            :key="group.name"
            class="space-y-1"
        >
            <h2 class="text-muted-foreground px-2 text-xs font-medium">
                {{ group.name }}
            </h2>
            <button
                v-for="each in group.entries"
                :key="each.id"
                type="button"
                class="hover:bg-muted flex w-full items-baseline gap-2 rounded-md px-2 py-1.5 text-left text-sm"
                :class="{
                    'bg-muted font-medium': each.id === entry?.id,
                }"
                :aria-current="each.id === entry?.id ? 'true' : undefined"
                :data-test="`part-${each.options[0].key}`"
                @click="choose(each)"
            >
                <span class="flex-1">{{ each.title }}</span>
                <span
                    v-if="each.options.length > 1"
                    class="text-muted-foreground text-xs font-normal"
                    >{{ each.options.length }} kinds</span
                >
            </button>
        </section>
    </nav>
</template>
