<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';
import RangeField from '@/components/common/RangeField.vue';
import { Label } from '@/components/ui/label';
import {
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
    SelectValue,
} from '@/components/ui/select';
import { Switch } from '@/components/ui/switch';
import { DEFAULT_COMP, DEFAULT_EQ, DEFAULT_LIMIT } from '../../lib/masterChain';

// The master chain's settings, each part folded away until it is switched on, and
// off the path altogether until then.

const props = defineProps<{
    // What holds the settings, and under what: the song's "mastering", a track's
    // or a bus's "chain"
    holder: object;
    field: string;
    editable: boolean;
    // How much is being taken off now, where it can be read
    reading?: () => { comp: number; limit: number };
    playing: boolean;
    // What its compressor could listen to
    keys?: { id: string; name: string }[];
    // What it is called: "Master" or nothing
    named?: string;
}>();

const testName = computed(() =>
    props.field === 'mastering' ? 'master' : 'own',
);
const db = (value: number) => `${value > 0 ? '+' : ''}${value} dB`;
const hz = (value: number) =>
    value >= 1000 ? `${(value / 1000).toFixed(1)} kHz` : `${value} Hz`;
const ms = (value: number) => `${value} ms`;
const toOne = (value: number) => `${value} : 1`;

type Part = 'eq' | 'comp' | 'limit';
type Settings = Record<string, number | boolean | string | undefined>;

const USUAL: Record<Part, Settings> = {
    eq: DEFAULT_EQ,
    comp: DEFAULT_COMP,
    limit: DEFAULT_LIMIT,
};

const held = () =>
    props.holder as Record<string, Partial<Record<Part, Settings>> | undefined>;
const partOf = (part: Part): Settings | undefined =>
    held()[props.field]?.[part];
const settingsOf = (part: Part): Settings => {
    const chain = (held()[props.field] ??= {});

    return (chain[part] ??= { ...USUAL[part] });
};
const numberOf = (part: Part, name: string) =>
    Number(partOf(part)?.[name] ?? USUAL[part][name]);
const setNumber = (part: Part, name: string, value: number) => {
    settingsOf(part)[name] = value;
};

const listensTo = computed({
    get: () => String(partOf('comp')?.key ?? 'itself'),
    set: (id: string) => {
        settingsOf('comp').key = id === 'itself' ? undefined : id;
    },
});

const parts: {
    key: Part;
    label: string;
    rows: {
        name: string;
        label: string;
        min: number;
        max: number;
        step: number;
        format?: (value: number) => string;
    }[];
}[] = [
    {
        key: 'eq',
        label: 'EQ',
        rows: [
            {
                name: 'low',
                label: 'Low',
                min: -12,
                max: 12,
                step: 0.5,
                format: db,
            },
            {
                name: 'lowFreq',
                label: 'Low frequency',
                min: 20,
                max: 500,
                step: 5,
                format: hz,
            },
            {
                name: 'mid',
                label: 'Middle',
                min: -12,
                max: 12,
                step: 0.5,
                format: db,
            },
            {
                name: 'midFreq',
                label: 'Middle frequency',
                min: 200,
                max: 8000,
                step: 50,
                format: hz,
            },
            {
                name: 'midQ',
                label: 'Middle width (Q)',
                min: 0.3,
                max: 5,
                step: 0.1,
            },
            {
                name: 'high',
                label: 'High',
                min: -12,
                max: 12,
                step: 0.5,
                format: db,
            },
            {
                name: 'highFreq',
                label: 'High frequency',
                min: 2000,
                max: 16000,
                step: 100,
                format: hz,
            },
        ],
    },
    {
        key: 'comp',
        label: 'Compressor',
        rows: [
            {
                name: 'threshold',
                label: 'Threshold',
                min: -60,
                max: 0,
                step: 0.5,
                format: db,
            },
            {
                name: 'ratio',
                label: 'Ratio',
                min: 1,
                max: 20,
                step: 0.5,
                format: toOne,
            },
            {
                name: 'knee',
                label: 'Knee',
                min: 0,
                max: 12,
                step: 1,
                format: db,
            },
            {
                name: 'attack',
                label: 'Attack',
                min: 0.1,
                max: 100,
                step: 0.1,
                format: ms,
            },
            {
                name: 'release',
                label: 'Release',
                min: 10,
                max: 1000,
                step: 10,
                format: ms,
            },
            {
                name: 'makeup',
                label: 'Make-up',
                min: 0,
                max: 24,
                step: 0.5,
                format: db,
            },
        ],
    },
    {
        key: 'limit',
        label: 'Limiter',
        rows: [
            {
                name: 'gain',
                label: 'Gain into it',
                min: 0,
                max: 24,
                step: 0.5,
                format: db,
            },
            {
                name: 'ceiling',
                label: 'Ceiling',
                min: -6,
                max: 0,
                step: 0.1,
                format: db,
            },
        ],
    },
];

// What the compressor and limiter take off, read ten times a second
const taken = ref({ comp: 0, limit: 0 });
let timer = 0;

onMounted(() => {
    timer = window.setInterval(() => {
        taken.value =
            props.playing && props.reading
                ? props.reading()
                : { comp: 0, limit: 0 };
    }, 100);
});
onBeforeUnmount(() => window.clearInterval(timer));
</script>

<template>
    <div
        class="grid gap-3 border-t pt-3"
        :data-test="`music-${testName}-chain`"
    >
        <!-- A part: its switch, and its settings once it is on -->
        <section v-for="part in parts" :key="part.key" class="grid gap-2">
            <label class="flex items-center justify-between gap-2">
                <Label>{{
                    named ? `${named} ${part.label.toLowerCase()}` : part.label
                }}</Label>
                <Switch
                    :model-value="Boolean(partOf(part.key)?.on)"
                    :disabled="!editable"
                    :data-test="`music-${testName}-${part.key}`"
                    @update:model-value="
                        settingsOf(part.key).on = Boolean($event)
                    "
                />
            </label>
            <div v-if="partOf(part.key)?.on" class="grid gap-1.5">
                <div
                    v-for="row in part.rows"
                    :key="row.name"
                    class="grid gap-0.5"
                >
                    <span class="text-muted-foreground text-xs">{{
                        row.label
                    }}</span>
                    <RangeField
                        :model-value="numberOf(part.key, row.name)"
                        :label="row.label"
                        :min="row.min"
                        :max="row.max"
                        :step="row.step"
                        :format="row.format"
                        :disabled="!editable"
                        :data-test="`music-${testName}-${part.key}-${row.name}`"
                        @update:model-value="
                            setNumber(part.key, row.name, $event)
                        "
                    />
                </div>
                <div
                    v-if="part.key === 'comp' && keys?.length"
                    class="grid gap-0.5"
                >
                    <span class="text-muted-foreground text-xs"
                        >Listens to</span
                    >
                    <Select v-model="listensTo" :disabled="!editable">
                        <SelectTrigger
                            class="w-full"
                            :data-test="`music-${field}-key`"
                        >
                            <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                            <SelectItem value="itself"
                                >Its own sound</SelectItem
                            >
                            <SelectItem
                                v-for="one in keys"
                                :key="one.id"
                                :value="one.id"
                            >
                                {{ one.name }}
                            </SelectItem>
                        </SelectContent>
                    </Select>
                </div>
                <p
                    v-if="part.key !== 'eq'"
                    class="text-muted-foreground text-xs"
                    :data-test="`music-${testName}-${part.key}-taken`"
                >
                    Taking off {{ taken[part.key].toFixed(1) }} dB{{
                        part.key === 'limit'
                            ? ". Adds 5 ms of delay while it's on."
                            : ''
                    }}
                </p>
            </div>
        </section>
    </div>
</template>
