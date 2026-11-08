<script setup lang="ts">
import { ChevronDown, CircuitBoard, Plus, Trash2 } from '@lucide/vue';
import { computed, ref, watch } from 'vue';
import NumberField from '@/components/common/NumberField.vue';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
    SelectValue,
} from '@/components/ui/select';
import { Switch } from '@/components/ui/switch';
import { thingCall } from '@/features/things/things';
import type {
    CircuitParts,
    SettingRule,
    Thing,
    ThingCatalogue,
    ThingPart,
    ThingSettings,
} from '@/features/things/things';
import {
    fromCircuit,
    latest as latestRoute,
    parts as partsRoute,
} from '@/routes/things';

// What is wired to a thing (#168): each part by its kind, on its pins, with
// the settings its kind takes -- the everyday ones shown, the rest under
// "Expert settings". Kept on the server, which checks them: what is wired
// so it won't work comes back said beside the part, not refused. A
// Circuits drawing can be read in, looked at, and then used.

const props = defineProps<{
    thing: Thing;
    catalogue: ThingCatalogue;
    canManage: boolean;
}>();
const emit = defineEmits<{ saved: [thing: Thing] }>();

const clone = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;
const parts = ref<ThingPart[]>(clone(props.thing.parts));
const settings = ref<ThingSettings>(clone(props.thing.settings));
const open = ref<string | null>(null);
const expert = ref<Record<string, boolean>>({});
const said = ref('');
const saving = ref(false);

// The thing sent again -- kept, or asked again in the background: what is
// being changed here and not kept yet stays as it is, unless it was just kept
let justKept = false;

watch(
    () => props.thing,
    (thing, before) => {
        const editing =
            JSON.stringify([parts.value, settings.value]) !==
            JSON.stringify([before?.parts, before?.settings]);

        if (!editing || justKept) {
            justKept = false;
            parts.value = clone(thing.parts);
            settings.value = clone(thing.settings);
        }
    },
);

const changed = computed(
    () =>
        JSON.stringify(parts.value) !== JSON.stringify(props.thing.parts) ||
        JSON.stringify(settings.value) !== JSON.stringify(props.thing.settings),
);
const pins = computed(() =>
    Object.keys(props.catalogue.boards[settings.value.board] ?? {}),
);

// ---- what each setting is called, and in what
const WORDS: Record<string, [string, string?]> = {
    turn: ['Turns'],
    min_us: ['Shortest pulse', 'µs'],
    max_us: ['Longest pulse', 'µs'],
    frequency: ['PWM frequency', 'Hz'],
    active: ['On when'],
    pwm: ['Dims (PWM)'],
    resolution: ['ADC resolution', 'bits'],
    attenuation: ['Attenuation'],
    module: ['3-pin module, its pull-up on its board'],
    echo_divided: ['ECHO brought down to 3.3 V'],
    max_cm: ['Farthest', 'cm'],
    pull: ['Pull'],
    debounce_ms: ['Debounce', 'ms'],
    address: ['I²C address'],
    analog: ['Reads volts'],
    interval_ms: ['Read every', 'ms'],
    smoothing: ['Average of', 'readings'],
    unit: ['Unit'],
    decimals: ['Decimals'],
    calibration: ['Calibration'],
    rest: ['At rest'],
    most_on: ['On for at most', 's'],
};
// Shown with the part; the rest are an expert's
const EVERYDAY = [
    'turn',
    'active',
    'module',
    'echo_divided',
    'unit',
    'rest',
    'most_on',
];

const kindOf = (part: ThingPart) => props.catalogue.kinds[part.kind];
const rulesOf = (part: ThingPart) =>
    Object.entries(kindOf(part)?.settings ?? {});
const everyday = (part: ThingPart) =>
    rulesOf(part).filter(([key]) => EVERYDAY.includes(key));
const experts = (part: ThingPart) =>
    rulesOf(part).filter(([key]) => !EVERYDAY.includes(key));

const isNumber = (rule: SettingRule): rule is (string | number)[] =>
    Array.isArray(rule) && (rule[0] === 'int' || rule[0] === 'number');
const choicesOf = (rule: SettingRule) =>
    Array.isArray(rule) && !isNumber(rule) ? (rule as string[]) : [];

/** A setting as it stands: as set, or its kind's default. */
const valueOf = (part: ThingPart, key: string, rule: SettingRule) =>
    part.settings[key] ??
    (isNumber(rule)
        ? rule[1]
        : rule === 'bool'
          ? false
          : rule === 'calibration'
            ? []
            : (choicesOf(rule)[0] ?? ''));

const set = (part: ThingPart, key: string, value: unknown) => {
    part.settings = { ...part.settings, [key]: value };
};

// ---- calibration: two points, raw and what it really is
type Point = { raw: number; value: number };

// "Set from now" (#172): a point's raw reading filled from what the part says
// now -- asked of the app, so nothing else on the page is redrawn
const fromNow = ref('');

async function setFromNow(part: ThingPart, key: string, at: number) {
    fromNow.value = '';

    const got = await thingCall<{
        message: { sensors?: Record<string, unknown> } | null;
    }>(latestRoute(props.thing.ref_id));
    const raw =
        typeof got === 'string' ? null : got.message?.sensors?.[part.name];

    if (typeof raw !== 'number') {
        fromNow.value =
            typeof got === 'string'
                ? got
                : `It hasn't said a reading for ${part.name} yet: is it on, and wired as it says here?`;

        return;
    }

    setPoint(part, key, at, 'raw', raw);
}
const pointsOf = (part: ThingPart, key: string) =>
    (Array.isArray(part.settings[key]) ? part.settings[key] : []) as Point[];
const pointOf = (
    part: ThingPart,
    key: string,
    at: number,
    field: keyof Point,
): number | null => pointsOf(part, key)[at]?.[field] ?? null;
const setPoint = (
    part: ThingPart,
    key: string,
    at: number,
    field: keyof Point,
    given: number | null,
) => {
    const points = [...pointsOf(part, key)];

    points[at] = {
        raw: points[at]?.raw ?? 0,
        value: points[at]?.value ?? 0,
        [field]: given ?? 0,
    };
    // Both left empty: none
    set(
        part,
        key,
        points.every((point) => point.raw === 0 && point.value === 0)
            ? []
            : points,
    );
};

// ---- what the server said is wrong, beside the part it is about
const saidOf = (part: ThingPart, list: string[]) =>
    list.filter(
        (line) =>
            line.startsWith(`${part.name} (`) ||
            line.startsWith(`${part.name}:`),
    );
const pinWords = (pin: string) => {
    const what = props.catalogue.boards[settings.value.board]?.[pin] ?? {};

    return [
        pin,
        what.in_only ? 'reads only' : '',
        what.adc === 1 ? 'ADC1' : what.adc === 2 ? 'ADC2' : '',
        what.strapping ? 'strapping' : '',
    ]
        .filter(Boolean)
        .join(' · ');
};

// ---- adding one: named after its kind, free of the others' names
const adding = ref('');

const add = (kind: string) => {
    const base = kind === 'analog' ? 'sensor' : kind;
    let name = base;

    for (let n = 2; parts.value.some((part) => part.name === name); n++) {
        name = `${base}_${n}`;
    }

    parts.value.push({ name, kind, pins: {}, settings: {} });
    open.value = name;
    adding.value = '';
};

const remove = (part: ThingPart) => {
    parts.value = parts.value.filter((each) => each !== part);
};

async function save() {
    saving.value = true;
    said.value = '';

    const answer = await thingCall<{ thing: Thing }>(
        partsRoute(props.thing.ref_id),
        {
            parts: parts.value.map((part) => ({
                name: part.name,
                kind: part.kind,
                pins: part.pins,
                settings: part.settings,
            })),
            settings: settings.value,
        },
    );

    saving.value = false;

    if (typeof answer === 'string') {
        said.value = answer;

        return;
    }

    // Kept: what comes back next is what was kept (its defaults filled in), taken as it is
    justKept = true;
    emit('saved', answer.thing);
}

// ---- read off a Circuits drawing, looked at first
const circuit = ref('');
const read = ref<CircuitParts | null>(null);
const reading = ref(false);

async function readCircuit() {
    const ref = circuit.value.trim().match(/([a-z0-9]{10})\/?$/i)?.[1];

    if (!ref) {
        said.value =
            'Paste the circuit’s address, or its ref (10 letters and digits).';

        return;
    }

    reading.value = true;
    said.value = '';

    const answer = await thingCall<CircuitParts>(
        fromCircuit(props.thing.ref_id, { query: { circuit: ref } }),
    );

    reading.value = false;

    if (typeof answer === 'string') {
        said.value = answer;
    } else {
        read.value = answer;
    }
}

const useRead = () => {
    if (!read.value) return;

    settings.value = { ...settings.value, board: read.value.settings.board };
    parts.value = read.value.parts.map(({ name, kind, pins, settings }) => ({
        name,
        kind,
        pins,
        settings,
    }));
    read.value = null;
    circuit.value = '';
};
</script>

<template>
    <section class="grid gap-3" data-test="thing-parts">
        <div class="flex flex-wrap items-center gap-2">
            <h3 class="text-sm font-medium">Wired to it</h3>
            <span class="text-muted-foreground text-xs">{{
                parts.length
                    ? `${parts.length} ${parts.length === 1 ? 'part' : 'parts'}`
                    : 'Nothing yet'
            }}</span>
            <Select
                v-model="settings.board"
                :disabled="!canManage"
                class="ml-auto"
            >
                <SelectTrigger
                    class="ml-auto h-8 w-36"
                    aria-label="Board"
                    data-test="thing-board"
                >
                    <SelectValue />
                </SelectTrigger>
                <SelectContent>
                    <SelectItem value="esp32">ESP32 DevKit</SelectItem>
                    <SelectItem value="uno">Arduino Uno</SelectItem>
                </SelectContent>
            </Select>
        </div>

        <ul class="grid gap-2">
            <li
                v-for="part in parts"
                :key="part.name"
                class="rounded-lg border"
                data-test="thing-part"
                :data-name="part.name"
            >
                <button
                    type="button"
                    class="flex w-full items-center gap-2 px-3 py-2 text-left"
                    :aria-expanded="open === part.name"
                    @click="open = open === part.name ? null : part.name"
                >
                    <span class="font-mono text-sm">{{ part.name }}</span>
                    <span
                        class="text-muted-foreground min-w-0 flex-1 truncate text-xs"
                        >{{ kindOf(part)?.label ?? part.kind }} ·
                        {{
                            Object.values(part.pins).join(', ') || 'no pins yet'
                        }}</span
                    >
                    <span
                        v-if="saidOf(part, thing.checks.problems).length"
                        class="bg-destructive size-2 rounded-full"
                        aria-label="Won't work as wired"
                    />
                    <span
                        v-else-if="saidOf(part, thing.checks.cautions).length"
                        class="size-2 rounded-full bg-amber-500"
                        aria-label="Worth a look"
                    />
                    <ChevronDown
                        class="text-muted-foreground size-4 transition-transform"
                        :class="{ 'rotate-180': open === part.name }"
                    />
                </button>

                <p
                    v-for="line in [
                        ...saidOf(part, thing.checks.problems),
                        ...saidOf(part, thing.checks.cautions),
                    ]"
                    :key="line"
                    class="border-t px-3 py-1.5 text-xs"
                    :class="
                        thing.checks.problems.includes(line)
                            ? 'text-destructive'
                            : 'text-amber-700 dark:text-amber-400'
                    "
                    data-test="thing-part-check"
                >
                    {{ line.replace(/^[^:]+: /, '') }}
                </p>

                <div
                    v-if="open === part.name"
                    class="grid gap-3 border-t px-3 py-3 sm:grid-cols-2"
                >
                    <label class="grid gap-1 text-xs font-medium">
                        Name
                        <Input
                            :model-value="part.name"
                            :disabled="!canManage"
                            maxlength="24"
                            data-test="thing-part-name"
                            @change="
                                part.name = String(
                                    ($event.target as HTMLInputElement).value,
                                )
                                    .trim()
                                    .toLowerCase();
                                open = part.name;
                            "
                        />
                    </label>
                    <label
                        v-for="slot in kindOf(part)?.pins ?? []"
                        :key="slot"
                        class="grid gap-1 text-xs font-medium"
                    >
                        {{ slot.replace('?', '') }} pin
                        <Select
                            :model-value="
                                part.pins[slot.replace('?', '')] ?? ''
                            "
                            :disabled="!canManage"
                            @update:model-value="
                                part.pins = {
                                    ...part.pins,
                                    [slot.replace('?', '')]: String($event),
                                }
                            "
                        >
                            <SelectTrigger
                                :data-test="`thing-part-pin-${slot.replace('?', '')}`"
                            >
                                <SelectValue placeholder="Pick a pin" />
                            </SelectTrigger>
                            <SelectContent>
                                <SelectItem
                                    v-for="pin in pins"
                                    :key="pin"
                                    :value="pin"
                                    >{{ pinWords(pin) }}</SelectItem
                                >
                            </SelectContent>
                        </Select>
                    </label>

                    <template
                        v-for="[key, rule] in [
                            ...everyday(part),
                            ...(expert[part.name] ? experts(part) : []),
                        ]"
                        :key="key"
                    >
                        <label
                            v-if="rule === 'bool'"
                            class="flex items-center gap-2 text-xs font-medium sm:col-span-2"
                        >
                            <Switch
                                :model-value="!!valueOf(part, key, rule)"
                                :disabled="!canManage"
                                :data-test="`thing-part-${key}`"
                                @update:model-value="set(part, key, $event)"
                            />
                            {{ WORDS[key]?.[0] ?? key }}
                        </label>
                        <div
                            v-else-if="rule === 'calibration'"
                            class="grid gap-1 text-xs font-medium sm:col-span-2"
                        >
                            {{ WORDS[key]?.[0] }}
                            <span class="text-muted-foreground font-normal"
                                >Two raw readings and what each really is: the
                                line between them makes the rest. Left empty, as
                                read. Set from now fills a raw reading from what
                                it says now.</span
                            >
                            <span
                                v-if="fromNow"
                                class="text-destructive font-normal"
                                data-test="thing-part-from-now-said"
                                >{{ fromNow }}</span
                            >
                            <div
                                v-for="at in [0, 1]"
                                :key="at"
                                class="flex items-center gap-2"
                            >
                                <NumberField
                                    :model-value="pointOf(part, key, at, 'raw')"
                                    label="Raw"
                                    nullable
                                    placeholder="Raw"
                                    compact
                                    :disabled="!canManage"
                                    :data-test="`thing-part-raw-${at}`"
                                    @update:model-value="
                                        setPoint(part, key, at, 'raw', $event)
                                    "
                                />
                                is
                                <NumberField
                                    :model-value="
                                        pointOf(part, key, at, 'value')
                                    "
                                    label="Really"
                                    nullable
                                    placeholder="Really"
                                    compact
                                    :disabled="!canManage"
                                    :data-test="`thing-part-value-${at}`"
                                    @update:model-value="
                                        setPoint(part, key, at, 'value', $event)
                                    "
                                />
                                <Button
                                    v-if="canManage && part.kind !== 'dht22'"
                                    type="button"
                                    variant="ghost"
                                    size="sm"
                                    class="h-7 px-2 text-xs"
                                    :data-test="`thing-part-from-now-${at}`"
                                    @click="setFromNow(part, key, at)"
                                    >Set from now</Button
                                >
                            </div>
                        </div>
                        <label v-else class="grid gap-1 text-xs font-medium">
                            {{ WORDS[key]?.[0] ?? key }}
                            <NumberField
                                v-if="isNumber(rule)"
                                :model-value="Number(valueOf(part, key, rule))"
                                :label="WORDS[key]?.[0] ?? key"
                                :min="Number(rule[2])"
                                :max="
                                    key === 'most_on'
                                        ? settings.most_on_cap
                                        : Number(rule[3])
                                "
                                :unit="WORDS[key]?.[1]"
                                compact
                                class="w-full"
                                :disabled="!canManage"
                                :data-test="`thing-part-${key}`"
                                @update:model-value="set(part, key, $event)"
                            />
                            <Select
                                v-else-if="choicesOf(rule).length"
                                :model-value="String(valueOf(part, key, rule))"
                                :disabled="!canManage"
                                @update:model-value="
                                    set(part, key, String($event))
                                "
                            >
                                <SelectTrigger :data-test="`thing-part-${key}`">
                                    <SelectValue />
                                </SelectTrigger>
                                <SelectContent>
                                    <SelectItem
                                        v-for="choice in choicesOf(rule)"
                                        :key="choice"
                                        :value="choice"
                                        >{{
                                            key === 'turn'
                                                ? `${choice}°`
                                                : choice
                                        }}</SelectItem
                                    >
                                </SelectContent>
                            </Select>
                            <Input
                                v-else
                                :model-value="String(valueOf(part, key, rule))"
                                :disabled="!canManage"
                                maxlength="24"
                                :data-test="`thing-part-${key}`"
                                @update:model-value="
                                    set(part, key, String($event))
                                "
                            />
                        </label>
                    </template>

                    <div class="flex items-center gap-2 sm:col-span-2">
                        <Button
                            v-if="experts(part).length"
                            variant="ghost"
                            size="sm"
                            :aria-expanded="!!expert[part.name]"
                            data-test="thing-part-expert"
                            @click="
                                expert = {
                                    ...expert,
                                    [part.name]: !expert[part.name],
                                }
                            "
                        >
                            {{
                                expert[part.name]
                                    ? 'Fewer settings'
                                    : 'Expert settings'
                            }}
                        </Button>
                        <Button
                            v-if="canManage"
                            variant="ghost"
                            size="sm"
                            class="text-destructive ml-auto"
                            data-test="thing-part-remove"
                            @click="remove(part)"
                        >
                            <Trash2 /> Take off
                        </Button>
                    </div>
                </div>
            </li>
        </ul>

        <template v-if="canManage">
            <div class="flex flex-wrap items-center gap-2">
                <Select
                    v-model="adding"
                    @update:model-value="add(String($event))"
                >
                    <SelectTrigger class="h-8 w-48" data-test="thing-part-add">
                        <Plus class="size-4" />
                        <SelectValue placeholder="Add a part" />
                    </SelectTrigger>
                    <SelectContent>
                        <SelectItem
                            v-for="(kind, key) in catalogue.kinds"
                            :key="key"
                            :value="String(key)"
                            :data-test="`thing-part-add-${key}`"
                            >{{ kind.label }}</SelectItem
                        >
                    </SelectContent>
                </Select>
                <Button
                    size="sm"
                    :disabled="!changed || saving"
                    data-test="thing-parts-save"
                    @click="save"
                >
                    Keep
                </Button>
                <Button
                    v-if="changed"
                    size="sm"
                    variant="ghost"
                    @click="
                        parts = JSON.parse(JSON.stringify(thing.parts));
                        settings = JSON.parse(JSON.stringify(thing.settings));
                    "
                >
                    Undo
                </Button>
            </div>

            <!-- Read off a Circuits drawing -->
            <div class="flex flex-wrap items-center gap-2">
                <CircuitBoard class="text-muted-foreground size-4" />
                <Input
                    v-model="circuit"
                    class="h-8 min-w-0 flex-1"
                    placeholder="A circuit’s address, to read its parts"
                    data-test="thing-parts-circuit"
                    @keydown.enter="readCircuit"
                />
                <Button
                    size="sm"
                    variant="outline"
                    :disabled="reading || !circuit.trim()"
                    data-test="thing-parts-read"
                    @click="readCircuit"
                >
                    Read
                </Button>
            </div>
            <div
                v-if="read"
                class="bg-muted/40 grid gap-2 rounded-lg border p-3 text-sm"
                data-test="thing-parts-read-out"
            >
                <p>
                    On its
                    {{ read.settings.board === 'uno' ? 'Uno' : 'ESP32' }}:
                    {{
                        read.parts
                            .map(
                                (part) =>
                                    `${part.name} (${catalogue.kinds[part.kind]?.label ?? part.kind}, ${Object.values(part.pins).join(', ')})`,
                            )
                            .join('; ') || 'nothing wired to its pins'
                    }}.
                </p>
                <p
                    v-if="read.left.length"
                    class="text-muted-foreground text-xs"
                >
                    Not placed: {{ read.left.join(', ') }}.
                </p>
                <div class="flex gap-2">
                    <Button
                        size="sm"
                        data-test="thing-parts-use"
                        @click="useRead"
                    >
                        Use these, in place of its parts
                    </Button>
                    <Button size="sm" variant="ghost" @click="read = null">
                        Not these
                    </Button>
                </div>
            </div>

            <label class="flex flex-wrap items-center gap-2 text-xs">
                <span class="text-muted-foreground"
                    >Any output stays on {{ catalogue.on_for }} s unless its
                    part says otherwise, and never more than</span
                >
                <NumberField
                    v-model="settings.most_on_cap"
                    label="Cap"
                    :min="1"
                    :max="catalogue.most_cap"
                    unit="s"
                    compact
                    data-test="thing-most-on-cap"
                />
            </label>
        </template>

        <p
            v-if="said"
            class="text-destructive text-sm"
            data-test="thing-parts-said"
        >
            {{ said }}
        </p>
    </section>
</template>
