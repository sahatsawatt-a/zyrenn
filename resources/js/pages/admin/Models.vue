<script setup lang="ts">
import { Head } from '@inertiajs/vue3';
import { Box } from '@lucide/vue';
import { computed, ref } from 'vue';
import FoldSection from '@/components/common/FoldSection.vue';
import PageHeader from '@/components/common/PageHeader.vue';
import SegmentTabs from '@/components/common/SegmentTabs.vue';
import { Badge } from '@/components/ui/badge';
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
import { MODELLED, modelOf } from '@/features/circuits/models';
import PartModel from '@/features/circuits/PartModel.vue';
import { BREADBOARD_PARTS } from '@/features/circuits/parts';
import { symbolPicture } from '@/features/circuits/symbolPicture';
import { SYSTEM_DESIGNS, aboutOf, titleOf } from '@/features/designs/system';

// The system's 3D store, for the app's admins: its own designs, kept with
// the code -- the pieces (an AA cell, a battery holder, an Uno) and the
// breadboard parts a circuit shows in 3D, some made of those pieces. Each
// one turned in 3D, with its text, what it uses and what uses it.

type Model = {
    // How it is named: "system:aa_cell", or a part's symbol
    key: string;
    title: string;
    about: string;
    source: string;
    group: 'Components' | 'Breadboard parts';
};

const models: Model[] = [
    ...Object.entries(SYSTEM_DESIGNS).map(([key, design]) => ({
        key,
        title: design.title,
        about: aboutOf(design.source),
        source: design.source,
        group: 'Components' as const,
    })),
    ...MODELLED.map((id) => {
        const part = BREADBOARD_PARTS.find((each) => each.id === id)!;
        const source = modelOf(id, part.value ?? '')!;

        return {
            key: id,
            title: part.label,
            about: titleOf(source),
            source,
            group: 'Breadboard parts' as const,
        };
    }),
];

/** The system designs a design's text uses whole. */
const usesOf = (source: string) => [
    ...new Set(
        [...source.matchAll(/\bcomponent\s+(system:[a-z0-9_]+)/g)].map(
            (match) => match[1],
        ),
    ),
];

const byKey = new Map(models.map((model) => [model.key, model]));
const groups = (['Components', 'Breadboard parts'] as const).map((name) => ({
    name,
    models: models.filter((model) => model.group === name),
}));

// 3D designs, or 2D drawings: every symbol a circuit draws, a breadboard
// part as it looks
const view = ref<'3d' | '2d'>('3d');
const drawings = SYMBOL_GROUPS.map((group) => ({
    group: group.name,
    symbols: group.symbols.map((symbol) => ({
        symbol,
        picture: symbolPicture(symbol),
    })),
}));

const picked = ref(models[0]?.key ?? '');
const model = computed(() => byKey.get(picked.value) ?? null);
const uses = computed(() => (model.value ? usesOf(model.value.source) : []));
const usedBy = computed(() =>
    models.filter((each) => usesOf(each.source).includes(picked.value)),
);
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
                            :class="{ 'rounded bg-[#f4f2ec]': symbol.real }"
                            v-html="picture"
                        />
                        <p class="mt-1 truncate text-xs font-medium">
                            {{ symbol.label }}
                        </p>
                        <p class="text-muted-foreground truncate text-[11px]">
                            {{ symbol.id }} · {{ symbol.pins.length }}
                            {{ symbol.pins.length === 1 ? 'pin' : 'pins' }}
                        </p>
                    </li>
                </ul>
            </section>
        </div>

        <div v-else class="grid gap-5 md:grid-cols-[15rem_1fr]">
            <!-- On a phone, a list to choose from, not a column to scroll past -->
            <Select v-model="picked">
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
                            v-for="each in group.models"
                            :key="each.key"
                            :value="each.key"
                        >
                            {{ each.title }}
                        </SelectItem>
                    </SelectGroup>
                </SelectContent>
            </Select>

            <nav class="space-y-4 max-md:hidden" aria-label="System designs">
                <section
                    v-for="group in groups"
                    :key="group.name"
                    class="space-y-1"
                >
                    <h2 class="text-muted-foreground px-2 text-xs font-medium">
                        {{ group.name }} · {{ group.models.length }}
                    </h2>
                    <button
                        v-for="each in group.models"
                        :key="each.key"
                        type="button"
                        class="hover:bg-muted w-full rounded-md px-2 py-1.5 text-left text-sm"
                        :class="{ 'bg-muted font-medium': each.key === picked }"
                        :aria-current="each.key === picked ? 'true' : undefined"
                        :data-test="`model-${each.key}`"
                        @click="picked = each.key"
                    >
                        {{ each.title }}
                    </button>
                </section>
            </nav>

            <article v-if="model" class="min-w-0 space-y-3" data-test="model">
                <div>
                    <h2 class="text-lg font-semibold">
                        {{ model.title }}
                    </h2>
                    <p class="text-muted-foreground text-sm">
                        {{ model.about }}
                    </p>
                </div>

                <div
                    class="aspect-[4/3] overflow-hidden rounded-lg border"
                    data-test="model-view"
                >
                    <PartModel :key="model.key" :source="model.source" />
                </div>

                <dl class="space-y-2 text-sm">
                    <div class="flex flex-wrap items-baseline gap-2">
                        <dt class="text-muted-foreground w-16 text-xs">Name</dt>
                        <dd>
                            <code class="text-xs">{{
                                model.group === 'Components'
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
    </div>
</template>
