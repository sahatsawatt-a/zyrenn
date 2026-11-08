<script setup lang="ts">
import { useMediaQuery } from '@vueuse/core';
import {
    AlertTriangle,
    ChevronDown,
    CircuitBoard,
    Code,
    Flame,
    Highlighter,
    LoaderCircle,
    Play,
    Square,
    Wrench,
} from '@lucide/vue';
import { computed, onBeforeUnmount, ref, watch } from 'vue';
import CodeEditor from '@/components/common/CodeEditor.vue';
import RangeField from '@/components/common/RangeField.vue';
import SegmentTabs from '@/components/common/SegmentTabs.vue';
import Tip from '@/components/common/Tip.vue';
import { Button } from '@/components/ui/button';
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle,
} from '@/components/ui/dialog';
import { symbolOf, wordsOf } from '@/features/boards/circuit/symbols';
import type { Item } from '@/features/boards/model/items';
import { compileSketch, runSketch } from './arduino';
import { boardOf, logicOf } from './boards';
import type { ArduinoRun } from './arduino';
import type { GuideStep } from './guide';
import { partsBreak } from './breaking';
import { netHoverOn } from './netHover';
import type { Change } from './fixes';
import BatteryLife from './BatteryLife.vue';
import type { Bench, PinDrive, PinDrives } from './simulate';
import ScopeView from './ScopeView.vue';
import { sketchRunning } from './twin';
import UploadToUno from './UploadToUno.vue';
import CircuitRobot from '@/features/robots/components/CircuitRobot.vue';
import WiringGuide from './WiringGuide.vue';
import { distanceOfKnob, useRangers } from './world';

// What a circuit built on a breadboard is doing, and the hands on it: each
// Arduino's pins set by hand or by a sketch running on it, each knob turned,
// and what would be harmed said in words. The board works the rest out
// (simulate.ts) and draws it: an LED lit, a motor turning.
const props = defineProps<{
    items: Item[];
    bench: Bench;
    drives: PinDrives;
    // How far each knob is turned, 0 to 1, by item id
    turned: Map<string, number>;
    editable: boolean;
}>();

const emit = defineEmits<{
    drive: [key: string, drive: PinDrive];
    // ...and the last pulse on each pin that pulses, in ms: a servo's angle
    drives: [drives: PinDrives, pulses: Map<string, number>];
    knob: [id: string, to: number];
    // A sketch kept on its Uno
    sketch: [id: string, text: string];
    // The step of its wiring guide shown, to light up on the board
    guide: [step: GuideStep | null];
    relay: [];
    // A fix's change made on the board
    fix: [change: Change];
}>();

// What to do about each warning, under it
const fixesOf = (warning: string) =>
    props.bench.fixes.filter((fix) => fix.problem === warning);

const view = ref<'run' | 'build'>('run');

const phone = useMediaQuery('(max-width: 767px)');
const open = ref(!phone.value);

const unos = computed(() =>
    props.items.filter((item) => symbolOf(item.symbol)?.sim === 'arduino'),
);
// Knobs turned, light sensors' light and what is in front of a distance
// sensor, each a slider
const pots = computed(() =>
    props.items.filter((item) =>
        ['pot', 'ldr', 'ultrasonic', 'soil'].includes(
            symbolOf(item.symbol)?.sim ?? '',
        ),
    ),
);
const knobLabel = (knob: Item) => {
    const name = wordsOf(knob).name;
    const sim = symbolOf(knob.symbol)?.sim;

    return sim === 'ldr'
        ? `Light on ${name}`
        : sim === 'ultrasonic'
          ? `In front of ${name}`
          : sim === 'soil'
            ? `How wet round ${name}`
            : `${name} turned`;
};
const knobSaid = (knob: Item) =>
    symbolOf(knob.symbol)?.sim === 'ultrasonic'
        ? (value: number) => `${distanceOfKnob(value / 100)} cm`
        : undefined;
const lines = computed(() =>
    props.items.some((item) => symbolOf(item.symbol)?.sim === 'irline'),
);
const sensors = computed(() =>
    props.items.some((item) => symbolOf(item.symbol)?.sim === 'pir'),
);
const buttons = computed(() =>
    props.items.some((item) => symbolOf(item.symbol)?.sim === 'button'),
);

/** The pins of an Uno that are wired to something, in its own order. */
const pinsOf = (uno: Item) => {
    const name = wordsOf(uno).name;

    return props.bench.pins.filter((pin) => pin.part === name);
};

type Hand = 'input' | 'low' | 'high';
// HIGH is what its board gives: 5 V on an Uno, 3.3 V on an ESP32
const handOf = (key: string): Hand => {
    const drive = props.drives.get(key);

    return drive === logicOf(props.items, key)
        ? 'high'
        : drive === 0
          ? 'low'
          : 'input';
};
const HANDS = [
    { value: 'input' as const, label: 'Input' },
    { value: 'low' as const, label: 'LOW' },
    { value: 'high' as const, label: 'HIGH' },
];
// A pin that only reads is only ever an input
const handsFor = (uno: Item, pin: string) =>
    boardOf(uno.symbol).inputOnly.includes(pin) ? HANDS.slice(0, 1) : HANDS;
const setHand = (key: string, hand: Hand) =>
    emit(
        'drive',
        key,
        hand === 'high' ? logicOf(props.items, key) : hand === 'low' ? 0 : null,
    );

const milliamps = (amps: number) =>
    amps < 0.0005 ? '' : `${Math.round(amps * 1000)} mA`;

// ------------------------------------------------------------- A sketch

const STARTER = `// Runs on this Uno. Upload it to watch the breadboard follow.
void setup() {
  pinMode(9, OUTPUT);
}

void loop() {
  digitalWrite(9, HIGH);
  delay(1000);
  digitalWrite(9, LOW);
  delay(1000);
}
`;

const mode = ref<'hand' | 'sketch'>('hand');
const editing = ref<Item | null>(null);
const draft = ref('');
const compiling = ref(false);
const problems = ref<{ line: number; message: string }[]>([]);
const failed = ref('');
const serial = ref('');
const runningOn = ref<string | null>(null);
let run: ArduinoRun | null = null;
let unhook: (() => void)[] = [];
// The program last run, for a real Uno on USB
const compiled = ref<{ uno: string; hex: string } | null>(null);
// HC-SR04s each Uno triggers, answered in its own cycles
const rangersOf = useRangers(
    () => props.items,
    () => props.bench,
    () => props.turned,
);

const openSketch = (uno: Item) => {
    editing.value = uno;
    draft.value = uno.notes?.trim() ? uno.notes : STARTER;
    problems.value = [];
    failed.value = '';
};

const stop = () => {
    unhook.forEach((off) => off());
    unhook = [];
    run?.stop();
    run = null;

    if (runningOn.value) {
        sketchRunning(runningOn.value, false);
    }

    runningOn.value = null;
    // Back to what was set by hand: nothing driven
    emit('drives', new Map(), new Map());
};

const PIN_NAMES = Array.from({ length: 20 }, (_, at) =>
    at < 14 ? `D${at}` : `A${at - 14}`,
);

/** Its sketch compiled and run: the one being written, or the one it keeps. */
const upload = async (uno: Item | null = editing.value) => {
    if (!uno) {
        return;
    }

    const name = wordsOf(uno).name;
    const source = editing.value
        ? draft.value
        : uno.notes?.trim()
          ? uno.notes
          : STARTER;

    if (props.editable && editing.value) {
        emit('sketch', uno.id, draft.value);
    }

    compiling.value = true;
    problems.value = [];
    failed.value = '';

    try {
        const made = await compileSketch(source);

        if ('errors' in made) {
            problems.value = made.errors;

            // Run from the panel, its mistakes are shown where it is written
            if (!editing.value) {
                openSketch(uno);
                problems.value = made.errors;
            }

            return;
        }

        stop();
        serial.value = '';
        mode.value = 'sketch';

        // What its inputs see is what the breadboard's simulator works out
        const volts = (pin: string) =>
            props.bench.volts.get(`${name}.${pin}`) ?? 0;

        run = runSketch(made.hex, {
            // Pulled up inside the chip before the breadboard was worked out
            // so: high at once, as a real pin is, not low until it catches up
            readDigital: (pin, pulledUp) =>
                pulledUp &&
                props.drives.get(`${name}.${PIN_NAMES[pin]}`) !== 'pullup'
                    ? true
                    : volts(PIN_NAMES[pin] ?? '') > 2.5,
            readAnalog: (channel) => volts(`A${channel}`),
            rangers: rangersOf(name),
        });
        runningOn.value = uno.id;
        sketchRunning(uno.id, true);
        compiled.value = { uno: uno.id, hex: made.hex };

        // Its pins change thousands of times a second; the breadboard is
        // worked out again at most every 50 ms, and only for a change
        let waiting = false;
        let last = '';
        const follow = () => {
            if (waiting) {
                return;
            }

            waiting = true;
            setTimeout(() => {
                waiting = false;
                followNow();
            }, 50);
        };
        const followNow = () => {
            const pins = run?.pins();

            if (!pins) {
                return;
            }

            const drives: PinDrives = new Map();
            const pulses = new Map<string, number>();
            // A pin's duty is measured over its last 60 ms: one just stopped
            // reads partway down until that has passed, with no change on
            // any pin to read it again then -- so it is read again
            let settling = false;

            PIN_NAMES.forEach((pin, at) => {
                // An output as it is on average: its timer's PWM, or how long
                // it was high of late -- a pin switched in software too
                const pwm = pins.pwm[at] ?? pins.duty?.[at] ?? null;

                if (
                    pins.output[at] &&
                    pins.pwm[at] === null &&
                    pwm !== null &&
                    pwm > 0.01 &&
                    pwm < 0.99
                ) {
                    settling = true;
                }

                drives.set(
                    `${name}.${pin}`,
                    pins.output[at]
                        ? pwm !== null
                            ? Math.round(5 * pwm * 100) / 100
                            : pins.level[at]
                              ? 5
                              : 0
                        : pins.level[at]
                          ? 'pullup'
                          : null,
                );

                const pulse = pins.pulse?.[at];

                if (pins.output[at] && pulse !== null && pulse !== undefined) {
                    pulses.set(`${name}.${pin}`, Math.round(pulse * 100) / 100);
                }
            });

            const now = JSON.stringify([[...drives], [...pulses]]);

            if (now !== last) {
                last = now;
                emit('drives', drives, pulses);
            }

            if (settling) {
                follow();
            }
        };

        unhook = [
            run.onChange(follow),
            run.onSerial((text) => {
                serial.value = (serial.value + text).slice(-4000);
            }),
        ];
        followNow();
        editing.value = null;
    } catch (error) {
        failed.value =
            (error as Error).message || 'It couldn’t be compiled just now.';
    } finally {
        compiling.value = false;
    }
};

const saveOnly = () => {
    if (editing.value && props.editable) {
        emit('sketch', editing.value.id, draft.value);
    }

    editing.value = null;
};

// Set by hand again: the sketch stops
watch(mode, (now) => {
    if (now === 'hand' && run) {
        stop();
    }
});

onBeforeUnmount(stop);

const marks = computed(() => problems.value.map((problem) => problem.line));
</script>

<template>
    <aside class="breadboard-panel" data-test="breadboard-panel">
        <button
            type="button"
            class="flex w-full items-center gap-2 px-3 py-2 text-left text-sm font-medium"
            :aria-expanded="open"
            data-test="breadboard-panel-toggle"
            @click="open = !open"
        >
            <CircuitBoard class="size-4 shrink-0 text-emerald-600" />
            <span class="flex-1">Breadboard</span>
            <span
                v-if="bench.warnings.length || !bench.ok"
                class="flex items-center gap-1 text-xs text-red-600"
            >
                <AlertTriangle class="size-3.5" />
                {{ bench.ok ? bench.warnings.length : '!' }}
            </span>
            <span
                v-else
                class="size-2 rounded-full bg-emerald-500"
                aria-label="Running"
            />
            <ChevronDown
                class="text-muted-foreground size-4 transition-transform"
                :class="{ 'rotate-180': open }"
            />
        </button>

        <div v-if="open" class="space-y-3 px-3 pb-3 text-sm">
            <!-- Run it, or build it for real, step by step -->
            <div class="flex items-center gap-2">
                <SegmentTabs
                    v-model="view"
                    label="What the panel shows"
                    :options="[
                        { value: 'run', label: 'Run', test: 'breadboard-run' },
                        {
                            value: 'build',
                            label: 'Build',
                            test: 'breadboard-build',
                        },
                    ]"
                />
                <!-- A wire's net lit on hover, for whoever finds it in the way -->
                <Tip
                    :text="
                        netHoverOn
                            ? 'Stop lighting up what a wire joins when pointed at'
                            : 'Light up what a wire joins when pointed at'
                    "
                >
                    <Button
                        variant="ghost"
                        size="icon"
                        class="ml-auto size-8"
                        :class="{ 'bg-primary/10 text-primary': netHoverOn }"
                        :aria-pressed="netHoverOn"
                        aria-label="Light up a wire's net on hover"
                        data-test="breadboard-net-hover"
                        @click="netHoverOn = !netHoverOn"
                    >
                        <Highlighter class="size-4" />
                    </Button>
                </Tip>
                <!-- Parts past what they survive broken, as real ones are,
                     or only warned about -->
                <Tip
                    :text="
                        partsBreak
                            ? 'Parts break past what they survive, as real ones do: click to only warn'
                            : 'Parts are only warned about: click to have them break as real ones do'
                    "
                >
                    <Button
                        variant="ghost"
                        size="icon"
                        class="size-8"
                        :class="{ 'bg-primary/10 text-primary': partsBreak }"
                        :aria-pressed="partsBreak"
                        aria-label="Parts can break"
                        data-test="breadboard-parts-break"
                        @click="partsBreak = !partsBreak"
                    >
                        <Flame class="size-4" />
                    </Button>
                </Tip>
            </div>
            <WiringGuide
                v-if="view === 'build'"
                :items="items"
                @step="emit('guide', $event)"
                @relay="emit('relay')"
            />
            <template v-else>
                <p
                    v-if="!bench.ok"
                    class="rounded-md bg-red-50 p-2 text-red-700 dark:bg-red-950/50 dark:text-red-300"
                    data-test="breadboard-error"
                >
                    {{ bench.error }}
                </p>
                <BatteryLife :bench="bench" :items="items" />
                <ul
                    v-if="bench.warnings.length"
                    class="space-y-1.5"
                    data-test="breadboard-warnings"
                >
                    <li
                        v-for="warning in bench.warnings"
                        :key="warning"
                        class="space-y-1.5 rounded-md bg-red-50 p-2 text-xs text-red-700 dark:bg-red-950/50 dark:text-red-300"
                    >
                        <p class="flex gap-1.5">
                            <AlertTriangle class="mt-0.5 size-3.5 shrink-0" />
                            {{ warning }}
                        </p>
                        <div
                            v-for="fix in fixesOf(warning)"
                            :key="fix.fix"
                            class="text-foreground/80 ml-5 space-y-1 border-l-2 border-red-200 pl-2 dark:border-red-900"
                            data-test="breadboard-fix"
                        >
                            <p class="flex gap-1.5">
                                <Wrench class="mt-0.5 size-3 shrink-0" />
                                {{ fix.fix }}
                            </p>
                            <Button
                                v-if="fix.change && editable"
                                size="sm"
                                variant="outline"
                                class="bg-background h-7 text-xs"
                                data-test="breadboard-fix-it"
                                @click="emit('fix', fix.change)"
                            >
                                {{ fix.change.label }}
                            </Button>
                        </div>
                    </li>
                </ul>

                <ScopeView :items="items" :bench="bench" />

                <section
                    v-for="uno in unos"
                    :key="uno.id"
                    class="space-y-2"
                    :data-test="`breadboard-uno-${wordsOf(uno).name}`"
                >
                    <div class="flex items-center gap-2">
                        <span class="flex-1 text-xs font-medium">
                            {{ wordsOf(uno).name }} ·
                            {{ boardOf(uno.symbol).label }}
                        </span>
                        <SegmentTabs
                            v-if="boardOf(uno.symbol).sketch"
                            v-model="mode"
                            label="Its pins, set by"
                            :options="[
                                {
                                    value: 'hand',
                                    label: 'By hand',
                                    test: 'breadboard-by-hand',
                                },
                                {
                                    value: 'sketch',
                                    label: 'Sketch',
                                    test: 'breadboard-by-sketch',
                                },
                            ]"
                        />
                    </div>

                    <!-- The robot its sketch drives (#146), by hand or by sketch -->
                    <CircuitRobot
                        v-if="uno.id === unos[0]?.id"
                        :items="items"
                        :editable="editable"
                        @sketch="(id, text) => emit('sketch', id, text)"
                    />

                    <template
                        v-if="mode === 'hand' || !boardOf(uno.symbol).sketch"
                    >
                        <p
                            v-if="!pinsOf(uno).length"
                            class="text-muted-foreground text-xs"
                        >
                            Wire one of its pins to the breadboard to set it
                            here.
                        </p>
                        <div
                            v-for="pin in pinsOf(uno)"
                            :key="pin.pin"
                            class="flex items-center gap-2"
                            :data-test="`breadboard-pin-${pin.pin}`"
                        >
                            <span class="w-14 font-mono text-xs">{{
                                pin.pin
                            }}</span>
                            <SegmentTabs
                                :model-value="handOf(`${pin.part}.${pin.pin}`)"
                                :label="`Pin ${pin.pin}`"
                                :options="handsFor(uno, pin.pin)"
                                @update:model-value="
                                    setHand(`${pin.part}.${pin.pin}`, $event)
                                "
                            />
                            <span
                                class="text-muted-foreground ml-auto text-xs tabular-nums"
                            >
                                {{ milliamps(pin.current) }}
                            </span>
                        </div>
                    </template>

                    <template v-else>
                        <div class="flex flex-wrap gap-1.5">
                            <Button
                                size="sm"
                                variant="outline"
                                data-test="breadboard-sketch-edit"
                                @click="openSketch(uno)"
                            >
                                <Code class="size-4" /> Sketch
                            </Button>
                            <Button
                                v-if="runningOn === uno.id"
                                size="sm"
                                variant="outline"
                                data-test="breadboard-sketch-stop"
                                @click="stop"
                            >
                                <Square class="size-4" /> Stop
                            </Button>
                            <Button
                                v-else
                                size="sm"
                                data-test="breadboard-sketch-run"
                                @click="upload(uno)"
                            >
                                <Play class="size-4" /> Run
                            </Button>
                        </div>
                        <p
                            v-if="runningOn === uno.id"
                            class="text-xs text-emerald-700 dark:text-emerald-400"
                        >
                            Running its sketch: the breadboard follows its pins.
                        </p>
                        <UploadToUno
                            v-if="compiled?.uno === uno.id"
                            :hex="compiled.hex"
                        />
                        <pre
                            v-if="runningOn === uno.id || serial"
                            class="bg-muted max-h-32 overflow-auto rounded-md p-2 font-mono text-[11px] whitespace-pre-wrap"
                            aria-label="Serial monitor"
                            data-test="breadboard-serial"
                            >{{
                                serial || 'Serial monitor: nothing printed yet.'
                            }}</pre>
                    </template>
                </section>

                <section v-if="pots.length" class="space-y-2">
                    <RangeField
                        v-for="knob in pots"
                        :key="knob.id"
                        :model-value="
                            Math.round(100 * (turned.get(knob.id) ?? 0.5))
                        "
                        :label="knobLabel(knob)"
                        :format="knobSaid(knob)"
                        unit="%"
                        :data-test="`breadboard-knob-${wordsOf(knob).name}`"
                        @update:model-value="
                            emit('knob', knob.id, $event / 100)
                        "
                    />
                </section>

                <p v-if="buttons" class="text-muted-foreground text-xs">
                    Hold a push button down on the board to press it.
                </p>
                <p v-if="sensors" class="text-muted-foreground text-xs">
                    Click a motion sensor on the board to make it see something.
                </p>
                <p v-if="lines" class="text-muted-foreground text-xs">
                    Click a line sensor on the board to put it over a dark line.
                </p>
            </template>
        </div>

        <Dialog
            :open="!!editing"
            @update:open="(now) => !now && (editing = null)"
        >
            <DialogContent
                class="sm:max-w-3xl"
                data-test="breadboard-sketch-dialog"
            >
                <DialogHeader>
                    <DialogTitle>
                        Sketch for {{ editing ? wordsOf(editing).name : '' }}
                    </DialogTitle>
                    <DialogDescription>
                        Arduino C++, as in the Arduino IDE. Upload runs it on
                        the board here, its pins driving the breadboard.
                    </DialogDescription>
                </DialogHeader>
                <CodeEditor
                    v-model="draft"
                    language="arduino"
                    label="Sketch"
                    :height="360"
                    :marks="marks"
                    data-test="breadboard-sketch-text"
                />
                <ul
                    v-if="problems.length"
                    class="space-y-1 text-sm text-red-600"
                    data-test="breadboard-sketch-problems"
                >
                    <li
                        v-for="problem in problems"
                        :key="problem.line + problem.message"
                    >
                        {{ problem.line ? `Line ${problem.line}: ` : ''
                        }}{{ problem.message }}
                    </li>
                </ul>
                <p v-if="failed" class="text-sm text-red-600">{{ failed }}</p>
                <DialogFooter>
                    <Button variant="outline" @click="saveOnly">Save</Button>
                    <Button
                        :disabled="compiling"
                        data-test="breadboard-sketch-upload"
                        @click="upload()"
                    >
                        <LoaderCircle
                            v-if="compiling"
                            class="size-4 animate-spin"
                        />
                        <Play v-else class="size-4" />
                        Upload and run
                    </Button>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    </aside>
</template>

<style scoped>
.breadboard-panel {
    position: absolute;
    left: 0.75rem;
    bottom: 4rem;
    z-index: 30;
    width: min(22rem, calc(100% - 1.5rem));
    max-height: calc(100% - 6rem);
    overflow-y: auto;
    border: 1px solid var(--border);
    border-radius: var(--radius-lg);
    background-color: var(--background);
    box-shadow: 0 8px 24px rgb(0 0 0 / 0.12);
}

/* On a phone the zoom sits at the same height, on the right: room for it */
.breadboard-panel.is-compact {
    width: calc(100% - 1.5rem - 4.25rem);
}
</style>
