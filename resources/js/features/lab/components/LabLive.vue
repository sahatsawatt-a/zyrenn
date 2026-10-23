<script setup lang="ts">
import {
    ArrowLeftRight,
    Camera,
    CameraOff,
    Copy,
    Image as ImageIcon,
    Pause,
    Play,
} from '@lucide/vue';
import { computed, onBeforeUnmount, ref, shallowRef, watch } from 'vue';
import { toast } from 'vue-sonner';
import FoldSection from '@/components/common/FoldSection.vue';
import SegmentTabs from '@/components/common/SegmentTabs.vue';
import Tip from '@/components/common/Tip.vue';
import { Button } from '@/components/ui/button';
import {
    Popover,
    PopoverContent,
    PopoverTrigger,
} from '@/components/ui/popover';
import {
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
    SelectValue,
} from '@/components/ui/select';
import { Spinner } from '@/components/ui/spinner';
import { written } from '@/features/boards/circuit/solve';
import type { LabPick } from '@/features/lab/api';
import LabFile from '@/features/lab/components/LabFile.vue';
import type {
    Balance,
    Colour,
    Found,
    Point,
    Reading,
    Rgb,
    Taught,
} from '@/features/lab/live/resistor';
import {
    alongLine,
    averageOf,
    COLOURS,
    findBands,
    hex,
    readBands,
    Steady,
} from '@/features/lab/live/resistor';
import { useCamera } from '@/features/lab/live/useCamera';
import { copyToClipboard } from '@/lib/utils';

// Live (camera): a resistor's colour bands read as it is held to the camera,
// or in a photo. All of it happens in the browser -- nothing is sent, and the
// GPU is left alone.

type Source = 'camera' | 'photo';

const source = ref<Source>('camera');
const camera = useCamera();
const photo = ref<LabPick | null>(null);
const video = ref<HTMLVideoElement | null>(null);
const picture = ref<HTMLImageElement | null>(null);
const overlay = ref<SVGSVGElement | null>(null);
// The picture's own size, in pixels
const size = ref({ width: 0, height: 0 });

// ------------------------------------------------- What this browser keeps
// How the light is evened out and the colours taught here, for this viewer
// on this device only
const KEPT = 'lab.live.resistor';

const kept = (() => {
    try {
        return JSON.parse(localStorage.getItem(KEPT) ?? '{}') as {
            balance?: Balance;
            taught?: Taught[];
        };
    } catch {
        return {};
    }
})();

const balance = ref<Balance>(kept.balance ?? 'body');
const taught = ref<Taught[]>(kept.taught ?? []);

watch([balance, taught], () => {
    try {
        localStorage.setItem(
            KEPT,
            JSON.stringify({ balance: balance.value, taught: taught.value }),
        );
    } catch {
        // Kept for this visit only
    }
});

const LIGHTS: { value: Balance; label: string }[] = [
    { value: 'body', label: 'By a beige body' },
    { value: 'picture', label: 'By the whole picture' },
    { value: 'off', label: 'As the camera sees it' },
];

// ---------------------------------------------------------- The line
// Drawn along the resistor end to end, as fractions of the picture
const line = ref<{ a: Point; b: Point }>({
    a: { x: 0.3, y: 0.5 },
    b: { x: 0.7, y: 0.5 },
});

const inPixels = (p: Point): Point => ({
    x: p.x * size.value.width,
    y: p.y * size.value.height,
});

// Where on the picture a finger or the mouse is, as a fraction of it
const at = (event: PointerEvent): Point => {
    const box = overlay.value!.getBoundingClientRect();

    return {
        x: Math.min(1, Math.max(0, (event.clientX - box.left) / box.width)),
        y: Math.min(1, Math.max(0, (event.clientY - box.top) / box.height)),
    };
};

const ENDS = ['a', 'b'] as const;
let dragging: 'a' | 'b' | null = null;
let before: { a: Point; b: Point } | null = null;

const down = (event: PointerEvent, end?: 'a' | 'b') => {
    overlay.value?.setPointerCapture(event.pointerId);
    before = line.value;

    if (end) {
        dragging = end;

        return;
    }

    // Anywhere else starts a new line there
    const here = at(event);

    line.value = { a: here, b: here };
    dragging = 'b';
};

const move = (event: PointerEvent) => {
    if (dragging) {
        line.value = { ...line.value, [dragging]: at(event) };
    }
};

const up = () => {
    const { a, b } = line.value;

    // A tap is not a line: the one before stays
    if (before && Math.hypot(b.x - a.x, b.y - a.y) < 0.03) {
        line.value = before;
    } else {
        // A new line is read whichever way its bands say
        reversed.value = null;
    }

    dragging = null;
    before = null;
};

// Drawn round the line: the part of the picture it looks at
const span = computed(() => {
    const [a, b] = [inPixels(line.value.a), inPixels(line.value.b)];
    const length = Math.hypot(b.x - a.x, b.y - a.y) || 1;
    const [px, py] = [
        (-(b.y - a.y) / length) * (length / 12),
        ((b.x - a.x) / length) * (length / 12),
    ];

    return {
        a,
        b,
        handle: Math.max(size.value.width, size.value.height) * 0.014,
        stroke: Math.max(size.value.width, size.value.height) * 0.003,
        area: [
            [a.x + px, a.y + py],
            [b.x + px, b.y + py],
            [b.x - px, b.y - py],
            [a.x - px, a.y - py],
        ]
            .map((p) => p.join(','))
            .join(' '),
    };
});

// Where along the line each band was found
const marks = computed(() => {
    const { a, b } = span.value;

    return (found.value?.bands ?? []).map((band, i) => {
        const t = (band.from + band.to) / 2;

        return {
            x: a.x + (b.x - a.x) * t,
            y: a.y + (b.y - a.y) * t,
            colour: bandColour(i),
        };
    });
});

// ------------------------------------------------------- Reading it
const found = shallowRef<Found | null>(null);
const readings = shallowRef<Reading[]>([]);
const strip = shallowRef<Rgb[]>([]);
const shown = shallowRef<Reading | null>(null);
const steady = ref(false);
// Read from one end, once told: null lets the bands' spacing say
const reversed = ref<boolean | null>(null);
const holding = ref(false);
const steadiness = new Steady();
const keyOf = (reading: Reading) =>
    `${reading.reversed}:${reading.colours.join('-')}`;

let canvas: HTMLCanvasElement | null = null;
let small: HTMLCanvasElement | null = null;

/** Reads the line in what is shown now: one frame of the camera, or the photo. */
const look = () => {
    const shownNow = source.value === 'camera' ? video.value : picture.value;
    const { width, height } = size.value;

    if (!shownNow || !width || !height) {
        return;
    }

    const [a, b] = [inPixels(line.value.a), inPixels(line.value.b)];
    const reach = Math.hypot(b.x - a.x, b.y - a.y) / 12 + 2;
    const left = Math.max(0, Math.floor(Math.min(a.x, b.x) - reach));
    const top = Math.max(0, Math.floor(Math.min(a.y, b.y) - reach));
    const across =
        Math.min(width, Math.ceil(Math.max(a.x, b.x) + reach)) - left;
    const down = Math.min(height, Math.ceil(Math.max(a.y, b.y) + reach)) - top;

    canvas ??= document.createElement('canvas');
    canvas.width = across;
    canvas.height = down;

    const context = canvas.getContext('2d', { willReadFrequently: true })!;

    context.drawImage(shownNow, left, top, across, down, 0, 0, across, down);

    const pixels = {
        data: context.getImageData(0, 0, across, down).data,
        width: across,
        height: down,
        left,
        top,
    };

    let average: Rgb | undefined;

    if (balance.value === 'picture') {
        small ??= Object.assign(document.createElement('canvas'), {
            width: 48,
            height: 27,
        });

        const tiny = small.getContext('2d', { willReadFrequently: true })!;

        tiny.drawImage(shownNow, 0, 0, 48, 27);
        average = averageOf({
            data: tiny.getImageData(0, 0, 48, 27).data,
            width: 48,
            height: 27,
        });
    }

    strip.value = alongLine(pixels, a, b);
    found.value = findBands(strip.value, balance.value, average);
    readings.value = found.value ? readBands(found.value, taught.value) : [];

    const best =
        readings.value.find(
            (one) => reversed.value === null || one.reversed === reversed.value,
        ) ?? null;

    if (source.value === 'photo') {
        shown.value = best;
        steady.value = !!best;

        return;
    }

    // The camera: what most of the last frames agree on
    const verdict = steadiness.add(best ? keyOf(best) : null);

    steady.value = verdict.steady;

    if (verdict.key === null) {
        shown.value = null;
    } else if (best && keyOf(best) === verdict.key) {
        shown.value = best;
    }
};

// The camera is read eight times a second: enough to follow a hand, and light on the laptop
const EVERY = 125;
let timer: number | null = null;

const stopLooking = () => {
    if (timer !== null) {
        window.clearInterval(timer);
        timer = null;
    }
};

const startLooking = () => {
    stopLooking();
    steadiness.clear();
    timer = window.setInterval(() => {
        if (!holding.value && video.value?.readyState === 4) {
            look();
        }
    }, EVERY);
};

onBeforeUnmount(stopLooking);

watch(
    () => camera.stream.value,
    (stream) => {
        if (video.value) {
            video.value.srcObject = stream;
        }

        if (stream) {
            startLooking();
        } else {
            stopLooking();
        }
    },
);

const videoReady = () => {
    size.value = {
        width: video.value!.videoWidth,
        height: video.value!.videoHeight,
    };
};

const pictureReady = () => {
    size.value = {
        width: picture.value!.naturalWidth,
        height: picture.value!.naturalHeight,
    };
    look();
};

watch(source, (next) => {
    shown.value = null;
    found.value = null;

    if (next === 'photo') {
        camera.stop();
    }
});

// A new line, light or colour is read again at once in a photo; on the camera the next frame does it
watch([line, balance, taught, reversed], () => {
    if (source.value === 'photo') {
        look();
    } else {
        steadiness.clear();
    }
});

// --------------------------------------------------- What it says
const SWATCH: Record<Colour, string> = {
    black: '#111111',
    brown: '#7b3f1d',
    red: '#d92323',
    orange: '#f07a12',
    yellow: '#f5d20c',
    green: '#1f9d45',
    blue: '#1f5fd9',
    violet: '#8a3fc7',
    gray: '#8c8c8c',
    white: '#ffffff',
    gold: '#c9a227',
    silver: '#c4c4c8',
};

/** The colour band i of the line (in the line's own order) was read as. */
const bandColour = (i: number): Colour | null => {
    const reading = shown.value;

    if (!reading) {
        return null;
    }

    return reading.colours[
        reading.reversed ? reading.colours.length - 1 - i : i
    ];
};

const ohms = (value: number) =>
    value < 1 ? `${Number(value.toPrecision(3))} Ω` : written(value, 'Ω');

const said = (reading: Reading) => `${ohms(reading.ohms)} ±${reading.within}%`;

// The bands as read, each with the band it came from to correct it by
const chips = computed(() => {
    const reading = shown.value;
    const bands = found.value?.bands ?? [];

    if (!reading || bands.length !== reading.colours.length) {
        return [];
    }

    return reading.colours.map((colour, i) => ({
        colour,
        band: bands[reading.reversed ? bands.length - 1 - i : i],
    }));
});

// What else the bands could be, each once
const others = computed(() => {
    const seen = new Set(shown.value ? [said(shown.value)] : []);

    return readings.value
        .filter((one) => {
            const words = said(one);

            if (seen.has(words)) {
                return false;
            }

            seen.add(words);

            return true;
        })
        .slice(0, 3);
});

// So many are kept that an old light's colours give way to the new
const TAUGHT_MAX = 60;

const teach = (more: Taught[]) => {
    taught.value = [...taught.value, ...more].slice(-TAUGHT_MAX);
};

/** A band said to be another colour: that colour, in this light, is what the band looks like. */
const correct = (rgb: Rgb, colour: Colour) => teach([{ colour, rgb }]);

/** Another reading chosen: each band it reads differently is taught. */
const choose = (other: Reading) => {
    const bands = found.value?.bands ?? [];

    teach(
        other.colours
            .map((colour, i) => ({
                colour,
                rgb: bands[other.reversed ? bands.length - 1 - i : i]?.colour,
            }))
            .filter(
                (one, i): one is Taught =>
                    !!one.rgb && shown.value?.colours[i] !== one.colour,
            ),
    );
    reversed.value = other.reversed;
};

const flip = () => {
    reversed.value = !(shown.value?.reversed ?? false);
};

const copy = async () => {
    if (shown.value) {
        await copyToClipboard(said(shown.value));
        toast.success('Copied');
    }
};

const forget = () => {
    taught.value = [];
};

const state = computed(() => {
    if (!found.value) {
        return 'Lay the line along a resistor, end to end';
    }

    if (!shown.value) {
        return `${found.value.bands.length} bands found: that isn’t a resistor’s 3 to 6`;
    }

    return steady.value ? null : 'Hold it still…';
});

const SOURCES = [
    {
        value: 'camera' as const,
        label: 'Camera',
        icon: Camera,
        test: 'live-camera',
    },
    {
        value: 'photo' as const,
        label: 'A photo',
        icon: ImageIcon,
        test: 'live-photo',
    },
];
</script>

<template>
    <div class="flex flex-col gap-5">
        <p class="text-muted-foreground text-sm">
            Reads a resistor’s colour bands. Hold it to the camera, or give a
            photo, and draw a line along it from end to end. Your browser does
            the reading; nothing is sent.
        </p>

        <div class="flex flex-wrap items-center gap-3">
            <SegmentTabs v-model="source" :options="SOURCES" label="From" />

            <template v-if="source === 'camera'">
                <Select
                    v-if="camera.devices.value.length > 1"
                    :model-value="camera.chosen.value"
                    @update:model-value="camera.start(String($event))"
                >
                    <SelectTrigger class="w-full sm:w-56" aria-label="Camera">
                        <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                        <SelectItem
                            v-for="one in camera.devices.value"
                            :key="one.id"
                            :value="one.id"
                            >{{ one.label }}</SelectItem
                        >
                    </SelectContent>
                </Select>
                <Button
                    v-if="camera.stream.value"
                    variant="outline"
                    data-test="live-stop"
                    @click="camera.stop()"
                >
                    <CameraOff /> Stop
                </Button>
                <Button
                    v-else
                    :disabled="camera.starting.value"
                    data-test="live-start"
                    @click="camera.start()"
                >
                    <Spinner v-if="camera.starting.value" />
                    <Camera v-else />
                    Start the camera
                </Button>
            </template>
        </div>

        <p
            v-if="source === 'camera' && camera.problem.value"
            class="text-destructive text-sm"
        >
            {{ camera.problem.value }}
        </p>

        <LabFile
            v-if="source === 'photo'"
            v-model="photo"
            label="A photo of a resistor"
            accept="image/*"
            :kinds="['image']"
        />

        <div
            v-show="
                (source === 'camera' && camera.stream.value) ||
                (source === 'photo' && photo)
            "
            class="grid gap-4 lg:grid-cols-[minmax(0,1fr)_18rem]"
        >
            <div
                class="relative self-start overflow-hidden rounded-md border bg-black"
            >
                <video
                    v-if="source === 'camera'"
                    ref="video"
                    class="block h-auto w-full"
                    autoplay
                    muted
                    playsinline
                    @loadedmetadata="videoReady"
                />
                <img
                    v-else-if="photo"
                    ref="picture"
                    :src="photo.url"
                    alt=""
                    class="block h-auto w-full"
                    @load="pictureReady"
                />
                <svg
                    v-if="size.width"
                    ref="overlay"
                    class="absolute inset-0 size-full cursor-crosshair touch-none"
                    :viewBox="`0 0 ${size.width} ${size.height}`"
                    data-test="live-line"
                    @pointerdown="down($event)"
                    @pointermove="move"
                    @pointerup="up"
                    @pointercancel="up"
                >
                    <polygon
                        :points="span.area"
                        fill="white"
                        fill-opacity="0.08"
                        stroke="white"
                        stroke-opacity="0.5"
                        :stroke-width="span.stroke / 2"
                        stroke-dasharray="6 6"
                    />
                    <line
                        :x1="span.a.x"
                        :y1="span.a.y"
                        :x2="span.b.x"
                        :y2="span.b.y"
                        stroke="black"
                        stroke-opacity="0.6"
                        :stroke-width="span.stroke * 2"
                    />
                    <line
                        :x1="span.a.x"
                        :y1="span.a.y"
                        :x2="span.b.x"
                        :y2="span.b.y"
                        stroke="white"
                        :stroke-width="span.stroke"
                    />
                    <circle
                        v-for="(mark, i) in marks"
                        :key="i"
                        :cx="mark.x"
                        :cy="mark.y"
                        :r="span.handle * 0.55"
                        :fill="
                            mark.colour ? SWATCH[mark.colour] : 'transparent'
                        "
                        stroke="white"
                        :stroke-width="span.stroke"
                    />
                    <circle
                        v-for="end in ENDS"
                        :key="end"
                        :cx="span[end].x"
                        :cy="span[end].y"
                        :r="span.handle"
                        fill="white"
                        fill-opacity="0.85"
                        stroke="black"
                        :stroke-width="span.stroke"
                        class="cursor-grab"
                        @pointerdown.stop="down($event, end)"
                    />
                </svg>
            </div>

            <div class="flex flex-col gap-4" data-test="live-reading">
                <div class="flex flex-col gap-3 rounded-md border p-4">
                    <div v-if="chips.length" class="flex flex-wrap gap-1.5">
                        <span v-for="(chip, i) in chips" :key="i">
                            <Popover>
                                <PopoverTrigger as-child>
                                    <button
                                        type="button"
                                        class="hover:bg-muted flex items-center gap-1.5 rounded-full border py-0.5 pr-2 pl-0.5 text-xs"
                                        :aria-label="`${chip.colour}: say what colour it is`"
                                    >
                                        <span
                                            class="size-4 rounded-full border"
                                            :style="{
                                                background: SWATCH[chip.colour],
                                            }"
                                        />
                                        {{ chip.colour }}
                                    </button>
                                </PopoverTrigger>
                                <PopoverContent class="w-56 p-2">
                                    <p
                                        class="text-muted-foreground mb-2 px-1 text-xs"
                                    >
                                        It is really…
                                    </p>
                                    <div class="grid grid-cols-2 gap-1">
                                        <button
                                            v-for="colour in COLOURS"
                                            :key="colour"
                                            type="button"
                                            class="hover:bg-muted flex items-center gap-1.5 rounded px-1.5 py-1 text-left text-xs"
                                            @click="
                                                correct(
                                                    chip.band.colour,
                                                    colour,
                                                )
                                            "
                                        >
                                            <span
                                                class="size-3.5 rounded-full border"
                                                :style="{
                                                    background: SWATCH[colour],
                                                }"
                                            />
                                            {{ colour }}
                                        </button>
                                    </div>
                                </PopoverContent>
                            </Popover>
                        </span>
                    </div>

                    <p
                        class="text-3xl font-semibold tabular-nums"
                        :class="{ 'text-muted-foreground': !shown }"
                        data-test="live-value"
                    >
                        {{ shown ? ohms(shown.ohms) : '–' }}
                        <span
                            v-if="shown"
                            class="text-muted-foreground text-lg font-normal"
                        >
                            ±{{ shown.within }}%
                        </span>
                    </p>

                    <p
                        v-if="shown?.drift"
                        class="text-muted-foreground text-sm"
                    >
                        {{ shown.drift }} ppm/°C
                    </p>
                    <p
                        v-if="shown && !shown.made"
                        class="text-muted-foreground text-sm"
                    >
                        Resistors aren’t usually made in this value: a colour
                        may be misread.
                    </p>
                    <p
                        v-if="shown?.within === 20"
                        class="text-muted-foreground text-sm"
                    >
                        No tolerance band was seen. A gold or silver one can
                        shine as pale as the body.
                    </p>
                    <p
                        v-if="state"
                        class="text-muted-foreground text-sm"
                        data-test="live-state"
                    >
                        {{ state }}
                    </p>

                    <div class="flex flex-wrap gap-2">
                        <Tip text="Read it from the other end">
                            <Button
                                variant="outline"
                                size="icon"
                                aria-label="Read it from the other end"
                                :disabled="!shown"
                                @click="flip"
                            >
                                <ArrowLeftRight />
                            </Button>
                        </Tip>
                        <Tip text="Copy the value">
                            <Button
                                variant="outline"
                                size="icon"
                                aria-label="Copy the value"
                                :disabled="!shown"
                                @click="copy"
                            >
                                <Copy />
                            </Button>
                        </Tip>
                        <Tip
                            v-if="source === 'camera'"
                            :text="
                                holding ? 'Go on reading' : 'Hold this reading'
                            "
                        >
                            <Button
                                variant="outline"
                                size="icon"
                                :aria-label="
                                    holding
                                        ? 'Go on reading'
                                        : 'Hold this reading'
                                "
                                @click="holding = !holding"
                            >
                                <Play v-if="holding" />
                                <Pause v-else />
                            </Button>
                        </Tip>
                    </div>
                </div>

                <FoldSection title="Not right?" boxed>
                    <div class="flex flex-col gap-4 px-3 pb-3 text-sm">
                        <div v-if="others.length" class="flex flex-col gap-1.5">
                            <p class="text-muted-foreground text-xs">
                                It could also be (choosing one teaches its
                                colours):
                            </p>
                            <button
                                v-for="other in others"
                                :key="keyOf(other)"
                                type="button"
                                class="hover:bg-muted flex items-center justify-between gap-2 rounded border px-2 py-1 text-left"
                                @click="choose(other)"
                            >
                                <span class="tabular-nums">{{
                                    said(other)
                                }}</span>
                                <span class="flex gap-0.5">
                                    <span
                                        v-for="(colour, i) in other.colours"
                                        :key="i"
                                        class="h-3.5 w-2 rounded-sm border"
                                        :style="{ background: SWATCH[colour] }"
                                    />
                                </span>
                            </button>
                        </div>

                        <p class="text-muted-foreground text-xs">
                            Or tap a colour above to say what it really is. It
                            is remembered in this browser, for this light.
                        </p>

                        <div v-if="strip.length" class="flex flex-col gap-1">
                            <p class="text-muted-foreground text-xs">
                                What it sees along the line
                            </p>
                            <svg
                                class="h-6 w-full rounded-sm"
                                :viewBox="`0 0 ${strip.length} 10`"
                                preserveAspectRatio="none"
                                shape-rendering="crispEdges"
                            >
                                <rect
                                    v-for="(colour, i) in strip"
                                    :key="i"
                                    :x="i"
                                    y="0"
                                    width="1.05"
                                    height="10"
                                    :fill="hex(colour)"
                                />
                                <template v-if="found">
                                    <rect
                                        v-for="(band, i) in found.bands"
                                        :key="`b${i}`"
                                        :x="band.from * strip.length"
                                        y="0"
                                        :width="
                                            (band.to - band.from) * strip.length
                                        "
                                        height="10"
                                        fill="none"
                                        stroke="white"
                                        stroke-width="0.6"
                                    />
                                </template>
                            </svg>
                        </div>

                        <div class="flex flex-col gap-1.5">
                            <p class="text-muted-foreground text-xs">
                                The light’s colour is taken out
                            </p>
                            <Select v-model="balance">
                                <SelectTrigger
                                    class="w-full"
                                    aria-label="The light"
                                >
                                    <SelectValue />
                                </SelectTrigger>
                                <SelectContent>
                                    <SelectItem
                                        v-for="light in LIGHTS"
                                        :key="light.value"
                                        :value="light.value"
                                        >{{ light.label }}</SelectItem
                                    >
                                </SelectContent>
                            </Select>
                        </div>

                        <Button
                            v-if="taught.length"
                            variant="outline"
                            size="sm"
                            class="self-start"
                            @click="forget"
                        >
                            Forget the {{ taught.length }} colours taught
                        </Button>
                    </div>
                </FoldSection>
            </div>
        </div>
    </div>
</template>
