<script setup lang="ts">
import { Plus, X } from '@lucide/vue';
import { ref, watch } from 'vue';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import type { Limits, PartRecord, Rating } from '@/features/circuits/catalogue';
import dataRoutes from '@/routes/parts/data';
import { sendChange } from './sendChange';

// What a part is, changed in place by an admin: what it is for, its lines of
// ratings, the limits the bench holds it to and the most it survives, and
// what each of its variants -- an LED's colours -- makes different. Kept,
// it stands over its record for everyone: the bench, schematics, MCP.
const props = defineProps<{
    record: PartRecord;
    changed: boolean;
}>();
const emit = defineEmits<{ close: [] }>();

type Variant = { drop: string; ratings: Rating[] };

const use = ref('');
const option = ref('');
const ratings = ref<Rating[]>([]);
const limits = ref<Required<Limits>>({ current: '', power: '', voltage: '' });
const peaks = ref<Required<Limits>>({ current: '', power: '', voltage: '' });
const variants = ref<Record<string, Variant>>({});
const problem = ref('');
const busy = ref(false);

const LIMITS = [
    ['current', 'Current', '20mA'],
    ['power', 'Power', '0.25W'],
    ['voltage', 'Voltage', '9V'],
] as const;

// Begun from the part as it is now, for each part opened
watch(
    () => props.record.id,
    () => {
        const record = props.record;
        use.value = record.use ?? '';
        option.value = record.option ?? '';
        ratings.value = (record.ratings ?? []).map((row) => ({ ...row }));
        limits.value = {
            current: '',
            power: '',
            voltage: '',
            ...record.limits,
        };
        peaks.value = { current: '', power: '', voltage: '', ...record.peaks };
        variants.value = Object.fromEntries(
            Object.entries(record.variants ?? {}).map(([name, variant]) => [
                name,
                {
                    drop: variant.drop ?? '',
                    ratings: (variant.ratings ?? []).map((row) => ({ ...row })),
                },
            ]),
        );
        problem.value = '';
    },
    { immediate: true },
);

const filled = (rows: Rating[]) =>
    rows.filter((row) => row.label.trim() && row.value.trim());
const amounts = (written: Required<Limits>) =>
    Object.fromEntries(
        Object.entries(written).filter(([, value]) => value.trim()),
    );

const save = async () => {
    busy.value = true;
    problem.value =
        (await sendChange(
            dataRoutes.save(props.record.id),
            {
                use: use.value.trim() || null,
                ...(props.record.option !== undefined || option.value.trim()
                    ? { option: option.value.trim() || null }
                    : {}),
                ratings: filled(ratings.value),
                limits: amounts(limits.value),
                peaks: amounts(peaks.value),
                ...(Object.keys(variants.value).length
                    ? {
                          variants: Object.fromEntries(
                              Object.entries(variants.value).map(
                                  ([name, variant]) => [
                                      name,
                                      {
                                          drop: variant.drop.trim() || null,
                                          ratings: filled(variant.ratings),
                                      },
                                  ],
                              ),
                          ),
                      }
                    : {}),
            },
            `${props.record.label ?? props.record.id}: changed for everyone.`,
        )) ?? '';
    busy.value = false;

    if (!problem.value) {
        emit('close');
    }
};

const reset = async () => {
    busy.value = true;
    problem.value =
        (await sendChange(
            dataRoutes.reset(props.record.id),
            null,
            `${props.record.label ?? props.record.id}: back to what is built in.`,
        )) ?? '';
    busy.value = false;

    if (!problem.value) {
        emit('close');
    }
};
</script>

<template>
    <section class="space-y-4 text-sm" data-test="data-editor">
        <label class="block space-y-1">
            <span class="text-muted-foreground text-xs">What it is for</span>
            <textarea
                v-model="use"
                rows="3"
                class="bg-background w-full rounded-md border px-2.5 py-1.5 text-sm"
                data-test="data-use"
            />
        </label>
        <label
            v-if="record.option !== undefined || record.family"
            class="block space-y-1"
        >
            <span class="text-muted-foreground text-xs"
                >How this one differs from its others</span
            >
            <Input v-model="option" data-test="data-option" />
        </label>

        <!-- Its lines of ratings, as a datasheet gives them -->
        <fieldset class="space-y-1.5">
            <legend class="text-muted-foreground mb-1 text-xs">Ratings</legend>
            <div
                v-for="(row, at) in ratings"
                :key="at"
                class="grid grid-cols-[8rem_minmax(0,1fr)_auto] gap-1.5"
            >
                <Input
                    v-model="row.label"
                    placeholder="Forward current"
                    :aria-label="`Rating ${at + 1}: what`"
                    data-test="data-rating-label"
                />
                <Input
                    v-model="row.value"
                    placeholder="20 mA, 30 mA at most"
                    :aria-label="`Rating ${at + 1}: how much`"
                    data-test="data-rating-value"
                />
                <Button
                    variant="ghost"
                    size="icon"
                    :aria-label="`Take rating ${at + 1} away`"
                    @click="ratings.splice(at, 1)"
                >
                    <X class="size-3.5" />
                </Button>
            </div>
            <Button
                variant="outline"
                size="sm"
                data-test="data-rating-add"
                @click="ratings.push({ label: '', value: '' })"
            >
                <Plus /> A rating
            </Button>
        </fieldset>

        <!-- What the bench holds it to, and the most it survives -->
        <div class="grid gap-3 sm:grid-cols-2">
            <fieldset
                v-for="[kind, title, about] in [
                    [
                        limits,
                        'Rated to run at',
                        'Past it by a tenth, a caution',
                    ],
                    [peaks, 'The most it survives', 'Past it, a danger'],
                ] as const"
                :key="title"
                class="space-y-1.5"
            >
                <legend class="text-muted-foreground mb-1 text-xs">
                    {{ title }} · {{ about }}
                </legend>
                <label
                    v-for="[key, name, example] in LIMITS"
                    :key="key"
                    class="grid grid-cols-[4.5rem_minmax(0,1fr)] items-center gap-1.5 text-xs"
                >
                    {{ name }}
                    <Input
                        v-model="kind[key]"
                        :placeholder="example"
                        :data-test="`data-${title === 'Rated to run at' ? 'limit' : 'peak'}-${key}`"
                    />
                </label>
            </fieldset>
        </div>

        <!-- What each of its variants makes different: an LED's colours -->
        <fieldset v-if="Object.keys(variants).length" class="space-y-2">
            <legend class="text-muted-foreground mb-1 text-xs">
                Each of its kinds
            </legend>
            <div
                v-for="(variant, name) in variants"
                :key="name"
                class="space-y-1.5 rounded-md border p-2"
            >
                <label
                    class="grid grid-cols-[4.5rem_minmax(0,1fr)] items-center gap-1.5 text-xs"
                >
                    <span class="font-medium capitalize">{{ name }}</span>
                    <Input
                        v-model="variant.drop"
                        placeholder="Volts it drops, 1.8V"
                        :data-test="`data-variant-${name}-drop`"
                    />
                </label>
                <div
                    v-for="(row, at) in variant.ratings"
                    :key="at"
                    class="grid grid-cols-[8rem_minmax(0,1fr)] gap-1.5"
                >
                    <Input v-model="row.label" :aria-label="`${name}: what`" />
                    <Input
                        v-model="row.value"
                        :aria-label="`${name}: how much`"
                    />
                </div>
            </div>
        </fieldset>

        <p
            v-if="problem"
            class="text-destructive text-xs"
            data-test="data-problem"
        >
            {{ problem }}
        </p>
        <footer class="flex flex-wrap justify-between gap-2">
            <Button
                v-if="changed"
                variant="outline"
                :disabled="busy"
                data-test="data-reset"
                @click="reset"
            >
                Back to built-in
            </Button>
            <span v-else />
            <div class="flex gap-2">
                <Button variant="secondary" @click="emit('close')">
                    Cancel
                </Button>
                <Button :disabled="busy" data-test="data-save" @click="save">
                    Save for everyone
                </Button>
            </div>
        </footer>
    </section>
</template>
