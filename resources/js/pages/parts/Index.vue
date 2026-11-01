<script setup lang="ts">
import { Head, router } from '@inertiajs/vue3';
import { Cpu } from '@lucide/vue';
import { computed, ref, useTemplateRef, watch } from 'vue';
import FoldSection from '@/components/common/FoldSection.vue';
import PageHeader from '@/components/common/PageHeader.vue';
import SegmentTabs from '@/components/common/SegmentTabs.vue';
import {
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
    SelectValue,
} from '@/components/ui/select';
import { symbolOf } from '@/features/boards/circuit/symbols';
import { recordOf } from '@/features/circuits/catalogue';
import type { Tint } from '@/features/circuits/motion';
import {
    SYMBOL,
    byKey,
    entryOf,
    schematicOf,
    shownSymbol,
} from '@/features/parts/list';
import type { Changed } from '@/features/parts/list';
import PartAbout from '@/features/parts/PartAbout.vue';
import PartLook from '@/features/parts/PartLook.vue';
import PartsNav from '@/features/parts/PartsNav.vue';
import PartSymbol from '@/features/parts/PartSymbol.vue';
import PartValues from '@/features/parts/PartValues.vue';
import { index as partsPage } from '@/routes/parts';

// Every electronic part in one place, each from its one record
// (resources/parts): what it is and is for, what it is rated for and held
// to, the values and kinds it comes in, its pins; how it is drawn in 2D; how
// it looks in 3D, and what it is made of or used in. Anyone reads it; the
// app's admins change any of it in place, kept for everyone over what is
// built in (PartController, SystemParts), and can put the built-in back.
// The list and each part's sections are in features/parts.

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

// ------------------------------------------------- The part shown
const picked = ref(
    props.picked &&
        (byKey.value.has(props.picked) ||
            symbolOf(props.picked.slice(SYMBOL.length)))
        ? props.picked
        : `${SYMBOL}resistor`,
);
// A symbol shown, rather than a part
const symbolShown = computed(() => shownSymbol(picked.value));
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

// Changing it in place: which part of it, while an admin does; done, who
// changed what is asked for again
const editing = ref<'about' | 'drawing' | 'model' | null>(null);
const doneEditing = () => {
    editing.value = null;
    router.reload({ only: ['edited'] });
};

// Its address follows it, to send or come back to
watch(picked, (key) => {
    window.history.replaceState(
        window.history.state,
        '',
        partsPage(key).url.replace(/%3A/gi, ':'),
    );
    editing.value = null;
});

// Its symbol on a schematic, drawn beside how it looks on a breadboard
const schematic = computed(() => schematicOf(picked.value));

const changedData = computed(() => props.edited.data[picked.value] ?? null);
const changedArt = computed(() => props.edited.art[picked.value] ?? null);
const changedModel = computed(() =>
    model.value ? (props.edited.designs[model.value.name] ?? null) : null,
);

// Drawn at a value it comes in: the one chosen to see it at; and the light
// its 3D is lit by, kept from part to part
const drawnAt = ref('');
const tint = ref<Tint>('warm');
watch(symbol, (now) => (drawnAt.value = now?.value ?? ''), { immediate: true });

// The part's pictures, at the top: a value chosen further down shows there
const look = useTemplateRef<InstanceType<typeof PartLook>>('look');
const showValue = (value: string) => {
    drawnAt.value = value;
    (look.value?.$el as HTMLElement | undefined)?.scrollIntoView({
        behavior: 'smooth',
        block: 'start',
    });
};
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
            <PartsNav v-model:picked="picked" />

            <!-- A symbol: drawn as on a schematic, and the parts used as it -->
            <PartSymbol
                v-if="symbolShown"
                :symbol="symbolShown"
                @pick="picked = $event"
            />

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
                <PartLook
                    ref="look"
                    v-model:editing="editing"
                    v-model:drawn-at="drawnAt"
                    v-model:tint="tint"
                    :model="model"
                    :title="entry?.title ?? model.title"
                    :record="record"
                    :symbol="symbol"
                    :schematic="schematic"
                    :can-edit="canEdit"
                    :changed-art="changedArt"
                    :changed-model="changedModel"
                    @done="doneEditing"
                    @pick="picked = $event"
                />
                <!-- ---------------------------------------- What it is -->
                <PartAbout
                    v-model:editing="editing"
                    :model="model"
                    :record="record"
                    :symbol="symbol"
                    :schematic="schematic"
                    :can-edit="canEdit"
                    :changed-data="changedData"
                    @done="doneEditing"
                    @pick="picked = $event"
                />

                <!-- ---------------------------------------- Its values -->
                <PartValues
                    v-if="symbol && (symbol.choices?.length ?? 0) > 1"
                    :part-key="picked"
                    :record="record"
                    :symbol="symbol"
                    :drawn-at="drawnAt"
                    @show="showValue"
                />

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
