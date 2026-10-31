<script setup lang="ts">
import { Head, router } from '@inertiajs/vue3';
import { Cpu, Maximize2, Pencil } from '@lucide/vue';
import { computed, ref, watch } from 'vue';
import FoldSection from '@/components/common/FoldSection.vue';
import PageHeader from '@/components/common/PageHeader.vue';
import PickOrAdd from '@/components/common/PickOrAdd.vue';
import SegmentTabs from '@/components/common/SegmentTabs.vue';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
    Select,
    SelectContent,
    SelectGroup,
    SelectItem,
    SelectLabel,
    SelectTrigger,
    SelectValue,
} from '@/components/ui/select';
import {
    SYMBOL_GROUPS,
    symbolOf,
    writtenValue,
} from '@/features/boards/circuit/symbols';
import ArtEditor from '@/features/circuits/ArtEditor.vue';
import {
    BREADBOARD_PARTS,
    PARTS,
    RECORDS_BY_ID,
    markedOf,
    ratingsOf,
    recordOf,
} from '@/features/circuits/catalogue';
import { artOf } from '@/features/circuits/edits';
import MarkingChip from '@/features/circuits/MarkingChip.vue';
import { MODELLED, builtModelOf, modelOf } from '@/features/circuits/models';
import PartModel from '@/features/circuits/PartModel.vue';
import PartModelDialog from '@/features/circuits/PartModelDialog.vue';
import LightTint from '@/features/circuits/LightTint.vue';
import { shines, tints } from '@/features/circuits/motion';
import type { Tint } from '@/features/circuits/motion';
import RoomLights from '@/features/circuits/RoomLights.vue';
import SeeItWork from '@/features/circuits/SeeItWork.vue';
import { symbolPicture } from '@/features/circuits/symbolPicture';
import {
    SYSTEM_DESIGNS,
    aboutOf,
    systemDesigns,
    titleOf,
} from '@/features/designs/system';
import { edited as editedParts } from '@/features/designs/system/edited';
import PartDataEditor from '@/features/parts/PartDataEditor.vue';
import PartModelEditor from '@/features/parts/PartModelEditor.vue';
import ValueReader from '@/features/parts/ValueReader.vue';
import { index as partsPage } from '@/routes/parts';

// Every electronic part in one place, each from its one record
// (resources/parts): what it is and is for, what it is rated for and held
// to, the values and kinds it comes in, its pins; how it is drawn in 2D; how
// it looks in 3D, and what it is made of or used in. Anyone reads it; the
// app's admins change any of it in place, kept for everyone over what is
// built in (PartController, SystemParts), and can put the built-in back.

type Changed = { updated_at: string | null; by: string | null };

const props = defineProps<{
    // The part in the address: "bb_led", "system:aa_cell"
    picked: string | null;
    canEdit: boolean;
    // What admins have changed, by name: the rest is as built
    edited: {
        designs: Record<string, Changed>;
        art: Record<string, Changed>;
        data: Record<string, Changed>;
    };
}>();

type Model = {
    // How it is named: "system:aa_cell", or a breadboard part's id
    key: string;
    // ...and as the design that stands in for it: "model:bb_led"
    name: string;
    title: string;
    about: string;
    // As it is now, and as built
    source: string;
    built: string;
    group: Group;
};

// The parts a circuit is built from first; then the system's own designs,
// those made of other parts apart from the single pieces they are made of
const GROUPS = [
    'Breadboard parts',
    'Boards and assemblies',
    'Components',
] as const;
type Group = (typeof GROUPS)[number];

/** A built-in design's own, rather than a breadboard part's. */
const isDesign = (model: { group: Group }) =>
    model.group !== 'Breadboard parts';

/** The system designs a design's text uses whole. */
const usesOf = (source: string) => [
    ...new Set(
        [...source.matchAll(/\bcomponent\s+(system:[a-z0-9_]+)/g)].map(
            (match) => match[1],
        ),
    ),
];

const models = computed<Model[]>(() => {
    // Read again when the changes come in
    void editedParts.value;
    const now = systemDesigns();

    return [
        ...MODELLED.map((id) => {
            const part = BREADBOARD_PARTS.find((each) => each.id === id)!;
            const built = builtModelOf(id, part.value ?? '')!;

            return {
                key: id,
                name: `model:${id}`,
                title: part.label,
                about: titleOf(built),
                source: modelOf(id, part.value ?? '')!,
                built,
                group: 'Breadboard parts' as const,
            };
        }),
        ...Object.entries(SYSTEM_DESIGNS).map(([key, design]) => {
            const source = now[key]?.source ?? design.source;

            return {
                key,
                name: key,
                title: design.title,
                about: aboutOf(design.source),
                source,
                built: design.source,
                // A board, or a holder with its springs: placing other parts
                group: usesOf(source).length
                    ? ('Boards and assemblies' as const)
                    : ('Components' as const),
            };
        }),
    ];
});

const byKey = computed(
    () => new Map(models.value.map((model) => [model.key, model])),
);

// A part's 3D that is the whole of it -- the DC motor's is the 130 motor,
// the Uno's its board -- is that part, not another: listed once, as it is
// wired; the 3D itself opened from what that part is made of
const standsIn = (model: Model) => {
    const of = recordOf(model.key)?.ratingsOf;
    const part = of ? byKey.value.get(of) : undefined;

    return !!part && part !== model && usesOf(part.source).includes(model.key);
};
const listed = computed(() => models.value.filter((model) => !standsIn(model)));

// The same part in other sizes, colours or kinds, kept as one entry with
// its options to choose from: a component by its title, "Name, option" --
// "SMD LED, 0805 red" beside "SMD LED, 5050 RGB"; a breadboard part by the
// family its record says it is of -- Battery: 2 × AA, 9 V (PP3), CR2032
const familyOf = (model: Model) =>
    isDesign(model)
        ? model.title.split(', ')[0]
        : (PARTS[model.key]?.family?.id ?? model.key);
const optionOf = (model: Model) =>
    isDesign(model)
        ? model.title.split(', ').slice(1).join(', ')
        : (PARTS[model.key]?.family?.type ?? '');

type Entry = {
    id: string;
    title: string;
    options: { key: string; label: string }[];
};

const groups = computed(() =>
    GROUPS.map((name) => {
        const entries = new Map<string, Entry>();

        for (const model of listed.value.filter(
            (each) => each.group === name,
        )) {
            const id = familyOf(model);
            const entry = entries.get(id) ?? { id, title: '', options: [] };
            entry.options.push({ key: model.key, label: optionOf(model) });
            entries.set(id, entry);
        }

        // One option: its whole title; several: the name they share, its
        // options smallest first (6, 8, 10 pins)
        for (const entry of entries.values()) {
            if (isDesign(byKey.value.get(entry.options[0].key)!)) {
                entry.options.sort((one, other) =>
                    one.label.localeCompare(other.label, undefined, {
                        numeric: true,
                    }),
                );
            }

            const first = byKey.value.get(entry.options[0].key)!;
            entry.title =
                entry.options.length === 1
                    ? first.title
                    : isDesign(first)
                      ? first.title.split(', ')[0]
                      : (PARTS[first.key]?.family?.name ?? first.title);
        }

        return { name, entries: [...entries.values()] };
    }).filter((group) => group.entries.length),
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
const entryOf = (key: string) =>
    groups.value
        .flatMap((group) => group.entries)
        .find((entry) => entry.options.some((option) => option.key === key));

// ------------------------------------------- Symbols, and what is used as one
// A schematic's symbol (a resistor's zigzag, an LED's triangle) is any part
// of its kind: under it, the parts that can be used as it -- a part's record
// says which symbol it is drawn as. Named in the address "symbol:resistor"
const SYMBOL = 'symbol:';

/** The symbol a part is drawn as on a schematic, if it is one. */
const schematicOf = (key: string) => {
    const id = recordOf(key)?.schematic;
    const found = id ? symbolOf(id) : undefined;

    return found && !found.real ? found : null;
};

/** What a part is called among the others of its symbol. */
const partName = (key: string) => {
    const shown = byKey.value.get(key);
    const family = PARTS[key]?.family;

    return family ? `${family.name}, ${family.type}` : (shown?.title ?? key);
};

// Symbols that are another drawn otherwise -- the US zigzag for a resistor
// -- have the same parts used as them
const SAME_AS: Record<string, string> = { resistor_us: 'resistor' };

const symbolGroups = computed(() =>
    SYMBOL_GROUPS.map((group) => ({
        name: group.name,
        symbols: group.symbols
            .filter((each) => !each.real)
            .map((each) => ({
                id: each.id,
                label: each.label,
                parts: listed.value
                    .filter(
                        (one) =>
                            schematicOf(one.key)?.id ===
                            (SAME_AS[each.id] ?? each.id),
                    )
                    .map((one) => one.key),
            })),
    })).filter((group) => group.symbols.length),
);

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

// ------------------------------------------------- The part shown
const picked = ref(
    props.picked &&
        (byKey.value.has(props.picked) ||
            symbolOf(props.picked.slice(SYMBOL.length)))
        ? props.picked
        : `${SYMBOL}resistor`,
);
// A symbol shown, rather than a part
const symbolShown = computed(() =>
    picked.value.startsWith(SYMBOL)
        ? (symbolOf(picked.value.slice(SYMBOL.length)) ?? null)
        : null,
);
const symbolParts = computed(
    () =>
        symbolGroups.value
            .flatMap((group) => group.symbols)
            .find((each) => each.id === symbolShown.value?.id)?.parts ?? [],
);
// The symbol whose parts are open in the list: the one shown, or the shown part's
const openSymbol = computed(
    () => symbolShown.value?.id ?? schematicOf(picked.value)?.id ?? null,
);
const model = computed(() => byKey.value.get(picked.value) ?? null);
const entry = computed(() => entryOf(picked.value) ?? null);
const record = computed(() => recordOf(picked.value) ?? null);
const symbol = computed(() => symbolOf(picked.value) ?? null);
// A few short kinds side by side as tabs; more, or longer -- the nine jumper
// wires -- chosen from a list, so the one picked is always seen
const kindsFit = computed(
    () =>
        (entry.value?.options.length ?? 0) <= 4 &&
        (entry.value?.options ?? []).reduce(
            (all, option) => all + option.label.length,
            0,
        ) <= 60,
);

// Its address follows it, to send or come back to
watch(picked, (key) => {
    window.history.replaceState(
        window.history.state,
        '',
        partsPage(key).url.replace(/%3A/gi, ':'),
    );
    editing.value = null;
    playing.value = false;
    lightsOut.value = false;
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
const uses = computed(() => (model.value ? usesOf(model.value.source) : []));
const usedBy = computed(() =>
    models.value.filter((each) => usesOf(each.source).includes(picked.value)),
);

// Its symbol on a schematic, drawn beside how it looks on a breadboard
const schematic = computed(() => schematicOf(picked.value));

// The part's pictures, at the top: a value chosen further down shows there
const pictures = ref<HTMLElement | null>(null);
const showValue = (value: string) => {
    drawnAt.value = value;
    pictures.value?.scrollIntoView({ behavior: 'smooth', block: 'start' });
};

// Changing it in place: which part of it, while an admin does; done, who
// changed what is asked for again
const editing = ref<'about' | 'drawing' | 'model' | null>(null);
const doneEditing = () => {
    editing.value = null;
    router.reload({ only: ['edited'] });
};

const changedData = computed(() => props.edited.data[picked.value] ?? null);
const changedArt = computed(() => props.edited.art[picked.value] ?? null);
const changedModel = computed(() =>
    model.value ? (props.edited.designs[model.value.name] ?? null) : null,
);
const changedNote = (changed: Changed | null) =>
    changed
        ? `Changed${changed.by ? ` by ${changed.by}` : ''}${
              changed.updated_at
                  ? `, ${new Date(changed.updated_at).toLocaleDateString(undefined, { dateStyle: 'medium' })}`
                  : ''
          }`
        : '';

// A limit as people read it: "20mA" as 20 mA
const said = (amount?: string) =>
    amount ? amount.replace(/(\d)\s*([mµuk]?[AWV])$/, '$1 $2') : '';
const LIMIT_NAMES = {
    current: 'Current',
    power: 'Power',
    voltage: 'Voltage',
} as const;

// Drawn at a value it comes in: the one chosen to see it at
const drawnAt = ref('');
// Its 3D as large as the window lets it be, and shown working -- in the
// dark, if it shines, lit as soon as the lights go out
const larger = ref(false);
const playing = ref(false);
const lightsOut = ref(false);
const tint = ref<Tint>('warm');
watch(lightsOut, (out) => out && (playing.value = true));
watch(symbol, (now) => (drawnAt.value = now?.value ?? ''), { immediate: true });
const drawingValues = computed(() =>
    (symbol.value?.choices ?? []).map((value) => ({
        value,
        label: symbol.value ? writtenValue(symbol.value, value) : value,
    })),
);
const drawn = computed(() => {
    // Drawn again when the changes come in
    void editedParts.value;

    return symbol.value ? artOf(symbol.value, drawnAt.value) : '';
});

// ------------------------------------------------- Its values
// How many it comes in and between what: "61 values, 10 Ω to 1 MΩ (E12)"
const valuesSummary = computed(() => {
    const choices = symbol.value?.choices ?? [];
    const each = (value: string) =>
        symbol.value ? writtenValue(symbol.value, value) : value;

    if (choices.length < 2) {
        return choices.map(each).join('');
    }

    const series = record.value?.values?.series;

    return `${choices.length} ${record.value?.variants ? 'kinds' : 'values'}, ${each(choices[0])} to ${each(choices[choices.length - 1])}${series ? ` (the ${series} series)` : ''}`;
});
// Each of its values with how it is marked, for the chart
const valueChart = computed(() =>
    (symbol.value?.choices ?? []).map((value) => ({
        value,
        written: symbol.value ? writtenValue(symbol.value, value) : value,
        marked: markedOf(picked.value, value),
    })),
);
const markedNow = computed(() => markedOf(picked.value, drawnAt.value));
// How many pictures of it there are side by side: on a breadboard, on a
// schematic, in 3D
const lookPanes = computed(
    () => 1 + (symbol.value?.art ? 1 : 0) + (schematic.value ? 1 : 0),
);
const modelAt = computed(() => {
    void editedParts.value;

    return modelOf(picked.value, drawnAt.value) ?? '';
});

// A symbol drawn as the board draws it, from the app's own symbols
const pictureOf = (each: Parameters<typeof symbolPicture>[0]) =>
    symbolPicture(each);
</script>

<template>
    <Head title="Parts" />

    <div class="mx-auto w-full max-w-5xl space-y-5 p-4 md:p-6">
        <PageHeader
            :icon="Cpu"
            title="Parts"
            :description="
                canEdit
                    ? 'Every electronic part: what it is and is rated for, how it is drawn, how it looks in 3D. As an admin you change any of it here, for everyone.'
                    : 'Every electronic part: what it is and is rated for, how it is drawn, how it looks in 3D.'
            "
        />

        <div class="grid gap-5 md:grid-cols-[15rem_1fr]">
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
                    <SelectGroup
                        v-for="group in symbolGroups"
                        :key="group.name"
                    >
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
                                'bg-muted font-medium':
                                    picked === `symbol:${each.id}`,
                            }"
                            :aria-current="
                                picked === `symbol:${each.id}`
                                    ? 'true'
                                    : undefined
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
                                each.parts.length &&
                                (openSymbol === each.id || finding)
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
                                :aria-current="
                                    picked === key ? 'true' : undefined
                                "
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
                        :aria-current="
                            each.id === entry?.id ? 'true' : undefined
                        "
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

            <!-- A symbol: drawn as on a schematic, and the parts used as it -->
            <article
                v-if="symbolShown"
                class="min-w-0 space-y-4"
                data-test="symbol"
            >
                <header class="space-y-1">
                    <h2 class="text-lg font-semibold" data-test="symbol-title">
                        {{ symbolShown.label }}
                    </h2>
                    <p class="text-muted-foreground text-sm">
                        A symbol on a schematic: any part of its kind.
                        <template v-if="symbolShown.unit">
                            Its value is in {{ symbolShown.unit }}, such as
                            {{ symbolShown.hint }}.
                        </template>
                    </p>
                </header>
                <div class="grid gap-4 sm:grid-cols-[10rem_minmax(0,1fr)]">
                    <!-- Drawn from the app's own symbols, not anything typed -->
                    <div
                        class="text-foreground flex aspect-square items-center justify-center rounded-lg border p-3 [&>svg]:max-h-full [&>svg]:max-w-full"
                        data-test="symbol-drawing"
                        v-html="pictureOf(symbolShown)"
                    />
                    <dl class="space-y-2 self-start text-sm">
                        <div class="flex flex-wrap items-baseline gap-2">
                            <dt class="text-muted-foreground w-16 text-xs">
                                Pins
                            </dt>
                            <dd class="flex flex-wrap gap-1">
                                <Badge
                                    v-for="pin in symbolShown.pins"
                                    :key="pin.name"
                                    variant="outline"
                                    >{{ pin.name }}</Badge
                                >
                            </dd>
                        </div>
                        <div
                            v-if="symbolShown.aliases.length"
                            class="flex flex-wrap items-baseline gap-2"
                        >
                            <dt class="text-muted-foreground w-16 text-xs">
                                Also
                            </dt>
                            <dd class="text-xs">
                                {{ symbolShown.aliases.join(', ') }}
                            </dd>
                        </div>
                    </dl>
                </div>

                <section class="space-y-2" data-test="symbol-parts">
                    <h3 class="text-sm font-medium">
                        Parts you can use for it
                    </h3>
                    <p
                        v-if="!symbolParts.length"
                        class="text-muted-foreground text-sm"
                    >
                        None in the app yet: on a schematic it is a mark, not a
                        part.
                    </p>
                    <ul class="grid gap-2 sm:grid-cols-2">
                        <li v-for="key in symbolParts" :key="key">
                            <button
                                type="button"
                                class="hover:bg-muted w-full space-y-1 rounded-lg border p-3 text-left"
                                :data-test="`symbol-part-${key}`"
                                @click="picked = key"
                            >
                                <span class="flex items-baseline gap-2">
                                    <span class="flex-1 text-sm font-medium">{{
                                        partName(key)
                                    }}</span>
                                    <Badge
                                        v-if="PARTS[key]"
                                        variant="secondary"
                                        class="text-[10px]"
                                        >Breadboard</Badge
                                    >
                                </span>
                                <span
                                    v-for="row in ratingsOf(key).slice(0, 2)"
                                    :key="row.label"
                                    class="text-muted-foreground block text-xs"
                                    >{{ row.label }}: {{ row.value }}</span
                                >
                            </button>
                        </li>
                    </ul>
                </section>
            </article>

            <article
                v-else-if="model"
                class="min-w-0 space-y-4"
                data-test="part"
            >
                <header class="space-y-2">
                    <h2 class="text-lg font-semibold" data-test="part-title">
                        {{ entry?.title ?? model.title }}
                    </h2>
                    <!-- The same part in each size, colour or kind it comes in -->
                    <Select
                        v-if="entry && entry.options.length > 1 && !kindsFit"
                        v-model="picked"
                    >
                        <SelectTrigger
                            class="w-full sm:w-80"
                            aria-label="Its kinds"
                            data-test="part-kinds"
                        >
                            <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                            <SelectItem
                                v-for="option in entry.options"
                                :key="option.key"
                                :value="option.key"
                                :data-test="`option-${option.key}`"
                                >{{ option.label }}</SelectItem
                            >
                        </SelectContent>
                    </Select>
                    <SegmentTabs
                        v-else-if="entry && entry.options.length > 1"
                        v-model="picked"
                        label="Its kinds"
                        :options="
                            entry.options.map((option) => ({
                                value: option.key,
                                label: option.label,
                                test: `option-${option.key}`,
                            }))
                        "
                    />
                    <p v-if="record?.use" class="text-sm" data-test="part-use">
                        {{ record.use }}
                    </p>
                    <p
                        v-if="record?.option"
                        class="text-muted-foreground text-sm"
                        data-test="part-option"
                    >
                        {{ record.option }}
                    </p>
                </header>

                <!-- ---------------------------------------- How it looks -->
                <section ref="pictures" class="space-y-3" data-test="part-look">
                    <ArtEditor
                        v-if="editing === 'drawing' && symbol"
                        :symbol="symbol"
                        :changed="changedArt"
                        @close="doneEditing"
                    />
                    <PartModelEditor
                        v-else-if="editing === 'model'"
                        :name="model.key"
                        :title="
                            isDesign(model)
                                ? model.title
                                : `${model.title} in 3D`
                        "
                        :source="model.source"
                        :changed="!!changedModel"
                        @close="doneEditing"
                    />
                    <template v-else>
                        <div class="flex flex-wrap items-center gap-2">
                            <PickOrAdd
                                v-if="drawingValues.length"
                                v-model="drawnAt"
                                :options="drawingValues"
                                :adding="false"
                                label="Shown at"
                                class="h-8 w-40 px-2 text-xs"
                                data-test="part-drawn-at"
                            />
                            <MarkingChip :marked="markedNow" />
                            <template v-if="canEdit">
                                <Button
                                    v-if="symbol?.art"
                                    size="sm"
                                    variant="outline"
                                    data-test="part-edit-drawing"
                                    @click="editing = 'drawing'"
                                >
                                    <Pencil /> Change its drawing
                                </Button>
                                <Button
                                    size="sm"
                                    variant="outline"
                                    data-test="part-edit-model"
                                    @click="editing = 'model'"
                                >
                                    <Pencil /> Change it in 3D
                                </Button>
                            </template>
                            <Badge v-if="changedArt" variant="secondary"
                                >Drawing: {{ changedNote(changedArt) }}</Badge
                            >
                            <Badge
                                v-if="changedModel"
                                variant="secondary"
                                data-test="part-changed-model"
                                >3D: {{ changedNote(changedModel) }}</Badge
                            >
                        </div>

                        <!-- How the value shown is marked, in words -->
                        <p
                            v-if="markedNow"
                            class="text-sm"
                            data-test="part-value-reads"
                        >
                            {{ markedNow.said }}
                        </p>

                        <!-- On a breadboard, on a schematic and in the hand, side by side -->
                        <div
                            class="grid gap-3"
                            :class="{
                                'sm:grid-cols-2': lookPanes === 2,
                                'grid-cols-2 lg:grid-cols-3': lookPanes === 3,
                            }"
                        >
                            <figure v-if="symbol?.art" class="space-y-1">
                                <!-- Drawn from the part's own record, or an admin's checked SVG -->
                                <div
                                    class="flex aspect-[4/3] items-center justify-center rounded-lg border bg-[#f4f2ec] p-4 [&>svg]:h-auto [&>svg]:max-h-full [&>svg]:w-full"
                                    data-test="part-drawing"
                                    v-html="drawn"
                                />
                                <figcaption
                                    class="text-muted-foreground text-xs"
                                >
                                    On a breadboard, {{ symbol.width }} ×
                                    {{ symbol.height }}: a hole is 20 across.
                                </figcaption>
                            </figure>
                            <!-- Its symbol on a schematic: any part of its kind -->
                            <figure
                                v-if="schematic"
                                class="space-y-1"
                                data-test="part-schematic"
                            >
                                <div
                                    class="text-foreground flex aspect-[4/3] items-center justify-center rounded-lg border p-6 [&>svg]:h-auto [&>svg]:max-h-full [&>svg]:w-full"
                                    v-html="pictureOf(schematic)"
                                />
                                <figcaption
                                    class="text-muted-foreground text-xs"
                                >
                                    On a schematic, a
                                    <button
                                        type="button"
                                        class="text-foreground underline underline-offset-2"
                                        @click="
                                            picked = `symbol:${schematic.id}`
                                        "
                                    >
                                        {{
                                            schematic.label.toLowerCase()
                                        }}</button
                                    >: the symbol for any part of its kind.
                                </figcaption>
                            </figure>
                            <figure
                                class="space-y-1"
                                :class="{
                                    'col-span-2 lg:col-span-1': lookPanes === 3,
                                }"
                            >
                                <div
                                    class="relative aspect-[4/3] overflow-hidden rounded-lg border"
                                    data-test="part-model-view"
                                >
                                    <PartModel
                                        :key="`${model.key}-${drawnAt}`"
                                        :source="modelAt || model.source"
                                        :motion="record?.motion"
                                        :playing="playing"
                                        :lights-out="lightsOut"
                                        :tint="tint"
                                    />
                                    <div
                                        class="absolute top-2 right-2 flex gap-1"
                                    >
                                        <LightTint
                                            v-if="tints(record?.motion)"
                                            v-model="tint"
                                        />
                                        <RoomLights
                                            v-if="shines(record?.motion)"
                                            v-model="lightsOut"
                                        />
                                        <SeeItWork
                                            v-if="record?.motion?.length"
                                            v-model="playing"
                                        />
                                        <Button
                                            variant="secondary"
                                            size="icon-sm"
                                            class="opacity-80 hover:opacity-100"
                                            aria-label="See it larger"
                                            data-test="part-model-larger"
                                            @click="larger = true"
                                        >
                                            <Maximize2 />
                                        </Button>
                                    </div>
                                </div>
                                <PartModelDialog
                                    v-model:open="larger"
                                    v-model:playing="playing"
                                    v-model:lights-out="lightsOut"
                                    v-model:tint="tint"
                                    :title="entry?.title ?? model.title"
                                    :about="model.about"
                                    :source="modelAt || model.source"
                                    :motion="record?.motion"
                                />
                                <figcaption
                                    class="text-muted-foreground text-xs"
                                >
                                    {{ model.about }}
                                </figcaption>
                            </figure>
                        </div>
                    </template>
                </section>
                <!-- ---------------------------------------- What it is -->
                <section class="space-y-4" data-test="part-about">
                    <div
                        v-if="canEdit && editing !== 'about'"
                        class="flex flex-wrap items-center gap-2"
                    >
                        <Button
                            v-if="record"
                            size="sm"
                            variant="outline"
                            data-test="part-edit-about"
                            @click="editing = 'about'"
                        >
                            <Pencil /> Change what it is
                        </Button>
                        <Badge
                            v-if="changedData"
                            variant="secondary"
                            data-test="part-changed-about"
                            >{{ changedNote(changedData) }}</Badge
                        >
                    </div>

                    <PartDataEditor
                        v-if="editing === 'about' && record"
                        :record="record"
                        :changed="!!changedData"
                        @close="doneEditing"
                    />

                    <template v-else>
                        <!-- Its ratings, as a datasheet gives them -->
                        <dl
                            v-if="ratingsOf(picked).length"
                            class="divide-y rounded-lg border text-sm"
                            data-test="part-ratings-all"
                        >
                            <div
                                v-for="row in ratingsOf(picked)"
                                :key="row.label"
                                class="grid grid-cols-[9rem_minmax(0,1fr)] gap-3 px-3 py-1.5"
                            >
                                <dt class="text-muted-foreground">
                                    {{ row.label }}
                                </dt>
                                <dd>{{ row.value }}</dd>
                            </div>
                        </dl>
                        <p
                            v-if="record?.ratingsOf"
                            class="text-muted-foreground text-xs"
                        >
                            Rated as the
                            <button
                                type="button"
                                class="underline underline-offset-2"
                                @click="picked = record.ratingsOf"
                            >
                                {{
                                    RECORDS_BY_ID[record.ratingsOf]?.label ??
                                    record.ratingsOf
                                }}</button
                            >.
                        </p>

                        <!-- What the bench holds it to, and the most it survives -->
                        <div
                            v-if="record?.limits || record?.peaks"
                            class="grid gap-3 sm:grid-cols-2"
                            data-test="part-limits"
                        >
                            <!-- Only what is said: a part with no peak has no box for it -->
                            <div
                                v-for="[title, limits] in (
                                    [
                                        ['Rated to run at', record.limits],
                                        ['The most it survives', record.peaks],
                                    ] as const
                                ).filter(
                                    ([, each]) =>
                                        each && Object.keys(each).length,
                                )"
                                :key="title"
                                class="rounded-lg border px-3 py-2 text-sm"
                            >
                                <h3 class="text-muted-foreground mb-1 text-xs">
                                    {{ title }}
                                </h3>
                                <p
                                    v-for="(amount, what) in limits ?? {}"
                                    :key="what"
                                >
                                    {{ LIMIT_NAMES[what] }}: {{ said(amount) }}
                                </p>
                            </div>
                        </div>

                        <!-- Each of its kinds: an LED's colours and their volts -->
                        <div
                            v-if="record?.variants"
                            class="space-y-1"
                            data-test="part-variants"
                        >
                            <h3 class="text-muted-foreground text-xs">
                                Each of its kinds
                            </h3>
                            <ul class="flex flex-wrap gap-1.5">
                                <li
                                    v-for="(variant, name) in record.variants"
                                    :key="name"
                                    class="flex items-center gap-1.5 rounded-md border px-2 py-1 text-xs"
                                >
                                    <span
                                        v-if="variant.colour"
                                        class="size-3 rounded-full border"
                                        :style="{ background: variant.colour }"
                                    />
                                    <span class="capitalize">{{ name }}</span>
                                    <span
                                        v-if="variant.drop"
                                        class="text-muted-foreground"
                                        >{{ said(variant.drop) }}</span
                                    >
                                </li>
                            </ul>
                        </div>

                        <dl class="space-y-2 text-sm">
                            <div
                                v-if="symbol && symbol.role !== 'breadboard'"
                                class="flex flex-wrap items-baseline gap-2"
                            >
                                <dt class="text-muted-foreground w-20 text-xs">
                                    Pins
                                </dt>
                                <dd
                                    class="flex flex-wrap gap-1"
                                    data-test="part-pins"
                                >
                                    <Badge
                                        v-for="pin in symbol.pins"
                                        :key="pin.name"
                                        variant="outline"
                                        >{{ pin.name
                                        }}<template v-if="pin.aliases?.length">
                                            · {{ pin.aliases.join(', ') }}
                                        </template></Badge
                                    >
                                </dd>
                            </div>
                            <div
                                v-if="record?.schematic"
                                class="flex flex-wrap items-baseline gap-2"
                            >
                                <dt class="text-muted-foreground w-20 text-xs">
                                    Schematic
                                </dt>
                                <!-- Its symbol, with the others used as it -->
                                <dd class="text-xs">
                                    <button
                                        v-if="schematic"
                                        type="button"
                                        class="underline underline-offset-2"
                                        data-test="part-symbol"
                                        @click="
                                            picked = `symbol:${schematic.id}`
                                        "
                                    >
                                        {{ schematic.label }}
                                    </button>
                                    <template v-else>{{
                                        symbolOf(record.schematic)?.label ??
                                        record.schematic
                                    }}</template>
                                </dd>
                            </div>
                            <div
                                v-if="uses.length"
                                class="flex flex-wrap items-baseline gap-2"
                            >
                                <dt class="text-muted-foreground w-20 text-xs">
                                    Made of
                                </dt>
                                <dd
                                    class="flex flex-wrap gap-1"
                                    data-test="part-uses"
                                >
                                    <button
                                        v-for="key in uses"
                                        :key="key"
                                        type="button"
                                        @click="picked = key"
                                    >
                                        <Badge variant="secondary">{{
                                            byKey.get(key)?.title ?? key
                                        }}</Badge>
                                    </button>
                                </dd>
                            </div>
                            <div
                                v-if="usedBy.length"
                                class="flex flex-wrap items-baseline gap-2"
                            >
                                <dt class="text-muted-foreground w-20 text-xs">
                                    Used in
                                </dt>
                                <dd
                                    class="flex flex-wrap gap-1"
                                    data-test="part-used-by"
                                >
                                    <button
                                        v-for="each in usedBy"
                                        :key="each.key"
                                        type="button"
                                        @click="picked = each.key"
                                    >
                                        <Badge variant="outline">{{
                                            each.title
                                        }}</Badge>
                                    </button>
                                </dd>
                            </div>
                            <div class="flex flex-wrap items-baseline gap-2">
                                <dt class="text-muted-foreground w-20 text-xs">
                                    Kept as
                                </dt>
                                <dd>
                                    <code class="text-xs"
                                        >resources/parts/{{
                                            model.key.replace(/^system:/, '')
                                        }}</code
                                    >
                                </dd>
                            </div>
                        </dl>
                    </template>
                </section>

                <!-- ---------------------------------------- Its values -->
                <section
                    v-if="symbol && (symbol.choices?.length ?? 0) > 1"
                    id="values"
                    class="space-y-5"
                    data-test="part-values-tab"
                >
                    <!-- Every value, each as it is marked -->
                    <section class="space-y-2">
                        <h3 class="text-sm font-medium" data-test="part-values">
                            {{ valuesSummary }}
                        </h3>
                        <ul
                            class="grid grid-cols-2 gap-1.5 sm:grid-cols-3 lg:grid-cols-4"
                            data-test="part-values-chart"
                        >
                            <li v-for="each in valueChart" :key="each.value">
                                <button
                                    type="button"
                                    class="hover:bg-muted flex w-full items-center justify-between gap-2 rounded-md border px-2 py-1.5 text-left text-xs"
                                    :class="{
                                        'bg-muted font-medium':
                                            each.value === drawnAt,
                                    }"
                                    :aria-pressed="each.value === drawnAt"
                                    @click="showValue(each.value)"
                                >
                                    <!-- A colour named, as an LED's; a unit kept as written -->
                                    <span
                                        :class="{
                                            capitalize: !!record?.variants,
                                        }"
                                        >{{ each.written }}</span
                                    >
                                    <MarkingChip :marked="each.marked" />
                                </button>
                            </li>
                        </ul>
                    </section>

                    <!-- And the other way: what is seen on one, as a value -->
                    <ValueReader
                        v-if="
                            record?.marking &&
                            ['bands', 'code'].includes(record.marking.kind)
                        "
                        :marking="record.marking"
                        :unit="symbol.unit ?? ''"
                        :value="drawnAt"
                    />
                </section>

                <!-- Its 3D design, as text -->
                <FoldSection title="Its 3D design">
                    <pre
                        class="bg-muted max-h-96 overflow-auto rounded-md p-3 font-mono text-xs whitespace-pre"
                        data-test="part-source"
                        >{{ model.source }}</pre>
                </FoldSection>
            </article>
        </div>
    </div>
</template>
