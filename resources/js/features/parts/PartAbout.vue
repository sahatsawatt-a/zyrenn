<script setup lang="ts">
import { Pencil } from '@lucide/vue';
import { computed } from 'vue';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { symbolOf } from '@/features/boards/circuit/symbols';
import type { SymbolDef } from '@/features/boards/circuit/symbols';
import { RECORDS_BY_ID, ratingsOf } from '@/features/circuits/catalogue';
import type { PartRecord } from '@/features/circuits/catalogue';
import { byKey, changedNote, models, usesOf } from './list';
import type { Changed, Model } from './list';
import PartDataEditor from './PartDataEditor.vue';

// What a part is, on its page: its ratings as a datasheet gives them, what
// the bench holds it to, its kinds, pins and symbol, what it is made of and
// used in, and where its record is kept; an admin changes the record here.

const props = defineProps<{
    model: Model;
    record: PartRecord | null;
    symbol: SymbolDef | null;
    schematic: SymbolDef | null;
    canEdit: boolean;
    changedData: Changed | null;
}>();
const emit = defineEmits<{ done: []; pick: [key: string] }>();

const editing = defineModel<'about' | 'drawing' | 'model' | null>('editing', {
    required: true,
});

const uses = computed(() => usesOf(props.model.source));
const usedBy = computed(() =>
    models.value.filter((each) =>
        usesOf(each.source).includes(props.model.key),
    ),
);

// A limit as people read it: "20mA" as 20 mA
const said = (amount?: string) =>
    amount ? amount.replace(/(\d)\s*([mµuk]?[AWV])$/, '$1 $2') : '';
const LIMIT_NAMES = {
    current: 'Current',
    power: 'Power',
    voltage: 'Voltage',
} as const;
</script>

<template>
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
            @close="emit('done')"
        />

        <template v-else>
            <!-- Its ratings, as a datasheet gives them -->
            <dl
                v-if="ratingsOf(model.key).length"
                class="divide-y rounded-lg border text-sm"
                data-test="part-ratings-all"
            >
                <div
                    v-for="row in ratingsOf(model.key)"
                    :key="row.label"
                    class="grid grid-cols-[9rem_minmax(0,1fr)] gap-3 px-3 py-1.5"
                >
                    <dt class="text-muted-foreground">
                        {{ row.label }}
                    </dt>
                    <dd>{{ row.value }}</dd>
                </div>
            </dl>
            <p v-if="record?.ratingsOf" class="text-muted-foreground text-xs">
                Rated as the
                <button
                    type="button"
                    class="underline underline-offset-2"
                    @click="emit('pick', record.ratingsOf)"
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
                    ).filter(([, each]) => each && Object.keys(each).length)"
                    :key="title"
                    class="rounded-lg border px-3 py-2 text-sm"
                >
                    <h3 class="text-muted-foreground mb-1 text-xs">
                        {{ title }}
                    </h3>
                    <p v-for="(amount, what) in limits ?? {}" :key="what">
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
                <h3 class="text-muted-foreground text-xs">Each of its kinds</h3>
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
                    <dt class="text-muted-foreground w-20 text-xs">Pins</dt>
                    <dd class="flex flex-wrap gap-1" data-test="part-pins">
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
                            @click="emit('pick', `symbol:${schematic.id}`)"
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
                    <dt class="text-muted-foreground w-20 text-xs">Made of</dt>
                    <dd class="flex flex-wrap gap-1" data-test="part-uses">
                        <button
                            v-for="key in uses"
                            :key="key"
                            type="button"
                            @click="emit('pick', key)"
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
                    <dt class="text-muted-foreground w-20 text-xs">Used in</dt>
                    <dd class="flex flex-wrap gap-1" data-test="part-used-by">
                        <button
                            v-for="each in usedBy"
                            :key="each.key"
                            type="button"
                            @click="emit('pick', each.key)"
                        >
                            <Badge variant="outline">{{ each.title }}</Badge>
                        </button>
                    </dd>
                </div>
                <div class="flex flex-wrap items-baseline gap-2">
                    <dt class="text-muted-foreground w-20 text-xs">Kept as</dt>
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
</template>
