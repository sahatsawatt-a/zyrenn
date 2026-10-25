<script setup lang="ts">
import { Head, router } from '@inertiajs/vue3';
import { Box, Pencil, RotateCcw } from '@lucide/vue';
import { computed, ref } from 'vue';
import FoldSection from '@/components/common/FoldSection.vue';
import PageHeader from '@/components/common/PageHeader.vue';
import SegmentTabs from '@/components/common/SegmentTabs.vue';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle,
} from '@/components/ui/dialog';
import {
    Select,
    SelectContent,
    SelectGroup,
    SelectItem,
    SelectLabel,
    SelectTrigger,
    SelectValue,
} from '@/components/ui/select';
import { SYMBOL_GROUPS } from '@/features/boards/circuit/symbols';
import type { SymbolDef } from '@/features/boards/circuit/symbols';
import ArtEditor from '@/features/circuits/ArtEditor.vue';
import { MODELLED, builtModelOf, modelOf } from '@/features/circuits/models';
import PartModel from '@/features/circuits/PartModel.vue';
import { BREADBOARD_PARTS } from '@/features/circuits/parts';
import { symbolPicture } from '@/features/circuits/symbolPicture';
import {
    SYSTEM_DESIGNS,
    aboutOf,
    systemDesigns,
    titleOf,
} from '@/features/designs/system';
import { edited as editedParts } from '@/features/designs/system/edited';
import USES from '@/features/designs/system/uses.json';
import { edit as editRoute, reset as resetRoute } from '@/routes/admin/models';
import { show as designPage } from '@/routes/designs';

// The system's parts store, for the app's admins: its own designs, kept
// with the code -- the pieces (an AA cell, a battery holder, an Uno) and the
// breadboard parts a circuit shows in 3D, some made of those pieces -- and
// how each part is drawn in 2D. Each one turned in 3D, with its text, what it
// uses and what uses it. Any of them can be changed: a design in the
// builder, a drawing here; the change is drawn for everyone, and taken back
// puts the built-in one back (SystemParts.php).

type Changed = { updated_at: string | null; by: string | null };

const props = defineProps<{
    // What admins have changed, by name: the rest is as built
    edited: {
        designs: Record<string, Changed & { ref_id: string }>;
        art: Record<string, Changed>;
    };
}>();

type Model = {
    // How it is named: "system:aa_cell", or a part's symbol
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

// Built-in designs, those made of other parts apart from the single parts
// they are made of; then the breadboard parts drawn in 3D
const GROUPS = [
    'Boards and assemblies',
    'Components',
    'Breadboard parts',
] as const;
type Group = (typeof GROUPS)[number];

/** A built-in design's own, rather than a breadboard part's. */
const isDesign = (model: { group: Group }) =>
    model.group !== 'Breadboard parts';

const models = computed<Model[]>(() => {
    // Read again when the changes come in
    void editedParts.value;
    const now = systemDesigns();

    return [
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
    ];
});

/** The system designs a design's text uses whole. */
const usesOf = (source: string) => [
    ...new Set(
        [...source.matchAll(/\bcomponent\s+(system:[a-z0-9_]+)/g)].map(
            (match) => match[1],
        ),
    ),
];

const byKey = computed(
    () => new Map(models.value.map((model) => [model.key, model])),
);

// The same part in other sizes, colours or kinds, kept as one entry with
// its options to choose from: a component by its title, "Name, option" --
// "SMD LED, 0805 red" beside "SMD LED, 5050 RGB"; the breadboard parts as
// listed here
const PART_OPTIONS: Record<
    string,
    [family: string, title: string, option: string]
> = {
    bb_half: ['breadboard', 'Breadboard', 'half, 30 columns'],
    bb_full: ['breadboard', 'Breadboard', 'full, 63 columns'],
    bb_battery_2aa: ['aa_pack', 'AA battery pack', '2 cells, 3 V'],
    bb_battery_4aa: ['aa_pack', 'AA battery pack', '4 cells, 6 V'],
};

type Entry = {
    id: string;
    title: string;
    options: { key: string; label: string }[];
};

const familyOf = (model: Model) =>
    isDesign(model)
        ? model.title.split(', ')[0]
        : (PART_OPTIONS[model.key]?.[0] ?? model.key);
const optionOf = (model: Model) =>
    isDesign(model)
        ? model.title.split(', ').slice(1).join(', ')
        : (PART_OPTIONS[model.key]?.[2] ?? '');

/**
 * What each part is for, and what each of its options does, by its key
 * (uses.json): an entry says what the first of its options to say it does.
 */
const PART_USES: Record<string, { use?: string; option?: string }> = USES;
const purposeOf = (chosen: Entry) =>
    chosen.options.map((option) => PART_USES[option.key]?.use).find(Boolean) ??
    '';

// What the list is narrowed to, by a part's name, what it is or is for
const finding = ref('');

const groups = GROUPS.map((name) => {
    const entries = new Map<string, Entry>();

    for (const model of models.value.filter((each) => each.group === name)) {
        const id = familyOf(model);
        const entry = entries.get(id) ?? { id, title: '', options: [] };
        entry.options.push({ key: model.key, label: optionOf(model) });
        entries.set(id, entry);
    }

    // One option: its whole title; several: the name they share, its
    // options smallest first (6, 8, 10 pins)
    for (const entry of entries.values()) {
        entry.options.sort((one, other) =>
            one.label.localeCompare(other.label, undefined, { numeric: true }),
        );
        const first = byKey.value.get(entry.options[0].key)!;
        entry.title =
            entry.options.length === 1
                ? first.title
                : isDesign(first)
                  ? first.title.split(', ')[0]
                  : PART_OPTIONS[first.key][1];
    }

    return { name, entries: [...entries.values()] };
}).filter((group) => group.entries.length);

const found = computed(() => {
    const words = finding.value.trim().toLowerCase();

    if (!words) {
        return groups;
    }

    return groups
        .map((group) => ({
            ...group,
            entries: group.entries.filter((each) =>
                each.options.some((option) => {
                    const model = byKey.value.get(option.key);

                    return `${each.title} ${model?.title ?? ''} ${model?.about ?? ''} ${purposeOf(each)} ${PART_USES[option.key]?.option ?? ''} ${option.key}`
                        .toLowerCase()
                        .includes(words);
                }),
            ),
        }))
        .filter((group) => group.entries.length);
});
const entryOf = (key: string) =>
    groups
        .flatMap((group) => group.entries)
        .find((entry) => entry.options.some((option) => option.key === key));

// 3D designs, or 2D drawings: every symbol a circuit draws, a breadboard
// part as it looks
const view = ref<'3d' | '2d'>('3d');
const drawings = computed(() => {
    // Drawn again when the changes come in
    void editedParts.value;

    return SYMBOL_GROUPS.map((group) => ({
        group: group.name,
        symbols: group.symbols.map((symbol) => ({
            symbol,
            picture: symbolPicture(symbol),
        })),
    }));
});

const picked = ref(models.value[0]?.key ?? '');
const model = computed(() => byKey.value.get(picked.value) ?? null);
const entry = computed(() => entryOf(picked.value) ?? null);
// An entry chosen: its first option, unless one of its own is shown already
const choose = (chosen: Entry) => {
    if (!chosen.options.some((option) => option.key === picked.value)) {
        picked.value = chosen.options[0].key;
    }
};
const chosenEntry = computed({
    get: () => entry.value?.id ?? '',
    set: (id: string) => {
        const found = groups
            .flatMap((group) => group.entries)
            .find((each) => each.id === id);

        if (found) {
            choose(found);
        }
    },
});
const uses = computed(() => (model.value ? usesOf(model.value.source) : []));
const usedBy = computed(() =>
    models.value.filter((each) => usesOf(each.source).includes(picked.value)),
);

// ------------------------------------------------- Changing one of them
/** The one shown, as an admin changed it; null while it is as built. */
const changedModel = computed(() =>
    model.value ? (props.edited.designs[model.value.name] ?? null) : null,
);

const when = (at: string | null) =>
    at
        ? new Date(at).toLocaleDateString(undefined, { dateStyle: 'medium' })
        : '';

/** Into the builder: the design that stands in for it, made the first time. */
const change = () => {
    const shown = model.value;

    if (!shown) {
        return;
    }

    if (changedModel.value) {
        router.visit(designPage(changedModel.value.ref_id));

        return;
    }

    router.post(editRoute(), {
        name: shown.name,
        title: isDesign(shown) ? shown.title : `${shown.title} in 3D`,
        source: shown.built,
    });
};

// Taking a change back: asked first, in the app's own dialog
const resetting = ref(false);
const reset = () => {
    const shown = model.value;

    if (shown) {
        router.delete(resetRoute(shown.name), {
            preserveScroll: true,
            onFinish: () => (resetting.value = false),
        });
    }
};

// A drawing being changed
const drawing = ref<SymbolDef | null>(null);
const drawingOpen = computed({
    get: () => drawing.value !== null,
    set: (open: boolean) => {
        if (!open) {
            drawing.value = null;
        }
    },
});
const reloadEdited = () => router.reload({ only: ['edited'] });
</script>

<template>
    <Head title="Parts store" />

    <div class="mx-auto w-full max-w-5xl space-y-5 p-4 md:p-6">
        <PageHeader
            :icon="Box"
            title="Parts store"
            description="The system's own parts: their 3D designs and the pieces they are made of, and how each is drawn in 2D. Kept with the code. Only admins see this."
        />

        <SegmentTabs
            v-model="view"
            label="What the store shows"
            :options="[
                { value: '3d', label: '3D designs', test: 'store-3d' },
                { value: '2d', label: '2D drawings', test: 'store-2d' },
            ]"
        />

        <div v-if="view === '2d'" class="space-y-6" data-test="store-drawings">
            <section
                v-for="{ group, symbols } in drawings"
                :key="group"
                class="space-y-2"
            >
                <h2 class="text-muted-foreground text-xs font-medium">
                    {{ group }} · {{ symbols.length }}
                </h2>
                <ul
                    class="grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-6"
                >
                    <li
                        v-for="{ symbol, picture } in symbols"
                        :key="symbol.id"
                        class="rounded-lg border p-2"
                        :data-test="`drawing-${symbol.id}`"
                    >
                        <!-- Drawn from the app's own symbols, not anything typed -->
                        <div
                            class="text-foreground flex aspect-[4/3] items-center justify-center [&>svg]:max-h-full [&>svg]:max-w-full"
                            data-test="drawing-picture"
                            :class="{ 'rounded bg-[#f4f2ec]': symbol.real }"
                            v-html="picture"
                        />
                        <div class="mt-1 flex items-center gap-1">
                            <p
                                class="min-w-0 flex-1 truncate text-xs font-medium"
                            >
                                {{ symbol.label }}
                            </p>
                            <!-- A breadboard part's drawing, changed here -->
                            <Button
                                v-if="symbol.real && symbol.art"
                                variant="ghost"
                                size="icon"
                                class="size-6"
                                :aria-label="`Change the drawing of the ${symbol.label}`"
                                :data-test="`drawing-change-${symbol.id}`"
                                @click="drawing = symbol"
                            >
                                <Pencil class="size-3.5" />
                            </Button>
                        </div>
                        <p class="text-muted-foreground truncate text-[11px]">
                            {{ symbol.id }} · {{ symbol.pins.length }}
                            {{ symbol.pins.length === 1 ? 'pin' : 'pins' }}
                        </p>
                        <Badge
                            v-if="edited.art[symbol.id]"
                            variant="secondary"
                            class="mt-1"
                            :data-test="`drawing-changed-${symbol.id}`"
                            >Changed</Badge
                        >
                    </li>
                </ul>
            </section>
        </div>

        <div v-else class="grid gap-5 md:grid-cols-[15rem_1fr]">
            <!-- On a phone, a list to choose from, not a column to scroll past -->
            <Select v-model="chosenEntry">
                <SelectTrigger
                    class="w-full md:hidden"
                    aria-label="System design"
                    data-test="model-choose"
                >
                    <SelectValue />
                </SelectTrigger>
                <SelectContent>
                    <SelectGroup v-for="group in groups" :key="group.name">
                        <SelectLabel>{{ group.name }}</SelectLabel>
                        <SelectItem
                            v-for="each in group.entries"
                            :key="each.id"
                            :value="each.id"
                        >
                            {{ each.title }}
                        </SelectItem>
                    </SelectGroup>
                </SelectContent>
            </Select>

            <!-- Beside the part, kept in view and scrolled on its own, found by name -->
            <nav
                class="space-y-4 self-start max-md:hidden md:sticky md:top-4 md:max-h-[calc(100dvh-2rem)] md:overflow-y-auto md:pr-1"
                aria-label="System designs"
            >
                <input
                    v-model="finding"
                    type="search"
                    class="bg-background focus-visible:ring-ring sticky top-0 z-10 w-full rounded-md border px-2.5 py-1.5 text-sm outline-none focus-visible:ring-2"
                    placeholder="Find a part"
                    aria-label="Find a part"
                    data-test="model-find"
                />
                <p
                    v-if="!found.length"
                    class="text-muted-foreground px-2 text-xs"
                >
                    No part is called that.
                </p>
                <section
                    v-for="group in found"
                    :key="group.name"
                    class="space-y-1"
                >
                    <h2 class="text-muted-foreground px-2 text-xs font-medium">
                        {{ group.name }} · {{ group.entries.length }}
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
                        :data-test="`model-${each.options[0].key}`"
                        @click="choose(each)"
                    >
                        <span class="flex-1">{{ each.title }}</span>
                        <span
                            v-if="each.options.length > 1"
                            class="text-muted-foreground text-xs font-normal"
                            >{{ each.options.length }} options</span
                        >
                    </button>
                </section>
            </nav>

            <article v-if="model" class="min-w-0 space-y-3" data-test="model">
                <div class="space-y-2">
                    <h2 class="text-lg font-semibold">
                        {{ entry?.title ?? model.title }}
                    </h2>
                    <p
                        v-if="entry && purposeOf(entry)"
                        class="text-sm"
                        data-test="model-use"
                    >
                        {{ purposeOf(entry) }}
                    </p>
                    <!-- The same part in each size, colour or kind it comes in -->
                    <SegmentTabs
                        v-if="entry && entry.options.length > 1"
                        v-model="picked"
                        label="Its options"
                        :options="
                            entry.options.map((option) => ({
                                value: option.key,
                                label: option.label,
                                test: `option-${option.key}`,
                            }))
                        "
                    />
                    <p
                        v-if="
                            entry &&
                            entry.options.length > 1 &&
                            PART_USES[model.key]?.option
                        "
                        class="text-sm"
                        data-test="model-option"
                    >
                        {{ PART_USES[model.key].option }}
                    </p>
                </div>

                <div
                    class="aspect-[4/3] overflow-hidden rounded-lg border"
                    data-test="model-view"
                >
                    <PartModel :key="model.key" :source="model.source" />
                </div>
                <!-- What is drawn -->
                <p class="text-muted-foreground text-xs">
                    {{ model.about }}
                </p>

                <!-- Changed in the builder, for everyone; or taken back -->
                <div class="flex flex-wrap items-center gap-2">
                    <Button size="sm" data-test="model-change" @click="change">
                        <Pencil /> Change in the builder
                    </Button>
                    <template v-if="changedModel">
                        <Badge variant="secondary" data-test="model-changed">
                            Changed{{
                                changedModel.by ? ` by ${changedModel.by}` : ''
                            }}
                            {{ when(changedModel.updated_at) }}
                        </Badge>
                        <Button
                            size="sm"
                            variant="outline"
                            data-test="model-reset"
                            @click="resetting = true"
                        >
                            <RotateCcw /> Back to built-in
                        </Button>
                    </template>
                </div>

                <dl class="space-y-2 text-sm">
                    <div class="flex flex-wrap items-baseline gap-2">
                        <dt class="text-muted-foreground w-16 text-xs">Name</dt>
                        <dd>
                            <code class="text-xs">{{
                                isDesign(model)
                                    ? model.key
                                    : `breadboard part ${model.key}`
                            }}</code>
                        </dd>
                    </div>
                    <div
                        v-if="uses.length"
                        class="flex flex-wrap items-baseline gap-2"
                    >
                        <dt class="text-muted-foreground w-16 text-xs">Uses</dt>
                        <dd class="flex flex-wrap gap-1" data-test="model-uses">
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
                        <dt class="text-muted-foreground w-16 text-xs">
                            Used by
                        </dt>
                        <dd
                            class="flex flex-wrap gap-1"
                            data-test="model-used-by"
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
                </dl>

                <FoldSection title="Its design">
                    <pre
                        class="bg-muted max-h-96 overflow-auto rounded-md p-3 font-mono text-xs whitespace-pre"
                        data-test="model-source"
                        >{{ model.source }}</pre>
                </FoldSection>
            </article>
        </div>

        <ArtEditor
            v-if="drawing"
            v-model:open="drawingOpen"
            :symbol="drawing"
            :changed="edited.art[drawing.id] ?? null"
            @saved="reloadEdited"
        />

        <!-- Taking a change back, asked first -->
        <Dialog v-model:open="resetting">
            <DialogContent class="sm:max-w-md">
                <DialogHeader>
                    <DialogTitle>Back to the built-in design?</DialogTitle>
                    <DialogDescription>
                        {{ model?.title }} will be drawn as the app has it
                        again, for everyone. The changed design is deleted.
                    </DialogDescription>
                </DialogHeader>
                <DialogFooter>
                    <Button variant="secondary" @click="resetting = false">
                        Cancel
                    </Button>
                    <Button
                        variant="destructive"
                        data-test="model-reset-confirm"
                        @click="reset"
                    >
                        Back to built-in
                    </Button>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    </div>
</template>
