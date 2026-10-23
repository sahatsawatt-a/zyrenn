<script setup lang="ts">
import {
    GestureRecognizer,
    type GestureRecognizerResult,
} from '@mediapipe/tasks-vision';
import wasmLoader from '@mediapipe/tasks-vision/vision_wasm_internal.js?url';
import wasmBinary from '@mediapipe/tasks-vision/vision_wasm_internal.wasm?url';
import { Camera, CameraOff, Copy, Eraser } from '@lucide/vue';
import { onBeforeUnmount, ref, shallowRef, watch } from 'vue';
import { toast } from 'vue-sonner';
import { Button } from '@/components/ui/button';
import {
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
    SelectValue,
} from '@/components/ui/select';
import { Spinner } from '@/components/ui/spinner';
import { Switch } from '@/components/ui/switch';
import {
    arrow,
    BONES,
    fingersUp,
    GESTURES,
    kept,
    motion,
    palm,
    pinching,
    shown,
    swipe,
    TIPS,
} from '@/features/lab/live/hands';
import type { Point, Sample, Swipe } from '@/features/lab/live/hands';
import { useCamera } from '@/features/lab/live/useCamera';
import { copyToClipboard } from '@/lib/utils';

// Hands in front of the camera, followed as they move: each one drawn over
// the picture -- its bones, its fingertips, where its palm has been -- with
// what it is doing: its gesture, a pinch, how fast and which way, a swipe.
// MediaPipe's model runs in this browser, on its graphics card when it can;
// nothing is sent anywhere.

// The model, kept on this server once fetched; MediaPipe's own address when it is not
const MODEL = '/models/hands/gesture_recognizer.task';
const MODEL_FROM =
    'https://storage.googleapis.com/mediapipe-models/gesture_recognizer/gesture_recognizer/float16/1/gesture_recognizer.task';

type Hand = {
    // Which hand, and which of them when two of one side are in the picture: Right, Right 2
    key: string;
    side: 'Left' | 'Right';
    gesture: string;
    score: number;
    fingers: number;
    pinch: boolean;
    speed: number;
    angle: number | null;
    swipe: Swipe | null;
};

type Told = { at: number; text: string };

const camera = useCamera({ facing: 'user', width: 1280, height: 720 });
const video = ref<HTMLVideoElement | null>(null);
const canvas = ref<HTMLCanvasElement | null>(null);
const drawing = ref<HTMLCanvasElement | null>(null);

// --- What is shown, kept for next time ---
const KEPT = 'lab.live.hands';
const options = ref({
    bones: true,
    trail: true,
    mirror: true,
    two: true,
    draw: false,
});

try {
    Object.assign(
        options.value,
        JSON.parse(localStorage.getItem(KEPT) ?? '{}'),
    );
} catch {
    // Nothing kept, or nowhere to keep it: as it starts
}

watch(
    options,
    (now) => {
        try {
            localStorage.setItem(KEPT, JSON.stringify(now));
        } catch {
            // Kept for this visit only
        }
    },
    { deep: true },
);

const OPTIONS: { key: keyof typeof options.value; label: string }[] = [
    { key: 'bones', label: 'Bones' },
    { key: 'trail', label: 'Trail' },
    { key: 'mirror', label: 'Mirror' },
    { key: 'two', label: 'Two hands' },
    { key: 'draw', label: 'Draw with a pinch' },
];

// --- The model ---
let recognizer: GestureRecognizer | null = null;
const loading = ref(false);
const on = ref<'GPU' | 'CPU' | null>(null);
const failed = ref<string | null>(null);

async function model(): Promise<GestureRecognizer> {
    if (recognizer) {
        return recognizer;
    }

    loading.value = true;
    failed.value = null;

    try {
        const files = {
            wasmLoaderPath: wasmLoader,
            wasmBinaryPath: wasmBinary,
        };
        const here = await fetch(MODEL, { method: 'HEAD' })
            .then((answer) => answer.ok)
            .catch(() => false);
        const make = (delegate: 'GPU' | 'CPU') =>
            GestureRecognizer.createFromOptions(files, {
                baseOptions: {
                    modelAssetPath: here ? MODEL : MODEL_FROM,
                    delegate,
                },
                runningMode: 'VIDEO',
                numHands: 2,
                // Looser than MediaPipe's 0.5: a hand turned or blurred by moving is kept, not lost
                minHandDetectionConfidence: 0.35,
                minHandPresenceConfidence: 0.35,
                minTrackingConfidence: 0.35,
            });

        // The graphics card where the browser lends it, else the processor
        const made = await make('GPU')
            .then((one) => ({ one, on: 'GPU' as const }))
            .catch(() =>
                make('CPU').then((one) => ({ one, on: 'CPU' as const })),
            );
        recognizer = made.one;
        on.value = made.on;

        return made.one;
    } catch (error) {
        failed.value = `The hand model could not be loaded: ${(error as Error).message}`;
        throw error;
    } finally {
        loading.value = false;
    }
}

// --- Following them ---
const hands = shallowRef<Hand[]>([]);
const told = shallowRef<Told[]>([]);
const fps = ref(0);
const last = shallowRef<GestureRecognizerResult | null>(null);
const trails = new Map<string, Sample[]>();
// What each hand was last said to be doing; a gesture counts once it has
// held a few frames, so one that flickers is not told again and again
const HELD = 4;
const states = new Map<
    string,
    {
        gesture: string;
        seeing: string;
        frames: number;
        pinch: boolean;
        swipedAt: number;
    }
>();
// Each hand's points as drawn: smoothed, and kept a moment once it is lost
// so a frame or two the model misses is not a hand gone and back
const LOST = 400;
const tracked = new Map<
    string,
    { points: Point[]; seenAt: number; side: Hand['side'] }
>();
let pen: Point | null = null;
let frame = 0;
let timer = 0;
let lastVideoTime = -1;
let frames: number[] = [];

// Right, Right 2: "Right hand", "Right hand 2"
const named = (key: string) => key.replace(/^(\w+)( 2)?$/, '$1 hand$2');

function tell(text: string) {
    told.value = [{ at: Date.now(), text }, ...told.value].slice(0, 8);
}

// The next look: with the page shown, at the screen's pace; hidden, where a
// browser stops animation frames, on a timer, so it keeps following
function next() {
    if (document.hidden) {
        timer = window.setTimeout(follow, 66);
    } else {
        frame = requestAnimationFrame(follow);
    }
}

function halt() {
    cancelAnimationFrame(frame);
    clearTimeout(timer);
}

function follow() {
    const v = video.value;

    if (!v || !recognizer || v.readyState < 2) {
        next();

        return;
    }

    const now = performance.now();

    if (v.currentTime !== lastVideoTime) {
        lastVideoTime = v.currentTime;
        const result = recognizer.recognizeForVideo(v, now);
        last.value = result;
        read(result, now);
        draw(now);
        frames = [...frames.filter((at) => now - at < 1000), now];
        fps.value = frames.length;
    }

    next();
}

// Steadier the stiller it is, quick to catch up when it moves
function smoothed(was: Point[] | undefined, now: Point[]): Point[] {
    if (!was || was.length !== now.length) {
        return now;
    }

    const moved = Math.hypot(now[0].x - was[0].x, now[0].y - was[0].y);
    const alpha = Math.min(1, 0.35 + moved * 12);

    return now.map((p, i) => ({
        x: was[i].x + (p.x - was[i].x) * alpha,
        y: was[i].y + (p.y - was[i].y) * alpha,
        z: p.z,
    }));
}

function read(result: GestureRecognizerResult, now: number) {
    const mirror = options.value.mirror;
    const seen: Hand[] = [];
    const most = options.value.two ? 2 : 1;

    result.landmarks.slice(0, most).forEach((raw, i) => {
        const points = shown(raw, mirror);
        // MediaPipe names the hand as the camera sees it; mirrored, that is the person's own
        const called =
            result.handedness[i]?.[0]?.categoryName === 'Left'
                ? 'Left'
                : 'Right';
        const side: Hand['side'] = mirror
            ? called
            : called === 'Left'
              ? 'Right'
              : 'Left';
        const key = seen.some((one) => one.side === side) ? `${side} 2` : side;
        tracked.set(key, {
            points: smoothed(tracked.get(key)?.points, points),
            seenAt: now,
            side,
        });
        const centre = palm(points);
        const trail = kept(trails.get(key) ?? [], { at: now, ...centre });
        trails.set(key, trail);
        const state = states.get(key) ?? {
            gesture: '',
            seeing: '',
            frames: 0,
            pinch: false,
            swipedAt: 0,
        };
        const top = result.gestures[i]?.[0];
        const gesture =
            GESTURES[top?.categoryName ?? 'None'] ??
            top?.categoryName ??
            'Hand';
        const pinch = pinching(points, state.pinch);
        const moving = motion(trail);
        const swiped = now - state.swipedAt > 700 ? swipe(trail) : null;

        // A gesture is taken once it has held: one that flickers is not told again and again
        const holding = gesture === state.seeing ? state.frames + 1 : 1;
        const held =
            holding >= HELD && gesture !== 'Hand' ? gesture : state.gesture;

        if (held !== state.gesture) {
            tell(`${named(key)}: ${held}`);
        }

        if (pinch !== state.pinch) {
            tell(`${named(key)}: ${pinch ? 'pinch' : 'let go'}`);
        }

        if (swiped) {
            tell(`${named(key)}: swipe ${swiped}`);
        }

        states.set(key, {
            gesture: held,
            seeing: gesture,
            frames: holding,
            pinch,
            swipedAt: swiped ? now : state.swipedAt,
        });
        seen.push({
            key,
            side,
            gesture: held || gesture,
            score: top?.score ?? 0,
            fingers: fingersUp(points),
            pinch,
            speed: moving.speed,
            angle: moving.angle,
            swipe: swiped ?? null,
        });

        // Drawing in the air: the pinch, where the thumb and index meet, is the pen
        if (options.value.draw && i === 0) {
            ink(
                pinch
                    ? {
                          x: (points[4].x + points[8].x) / 2,
                          y: (points[4].y + points[8].y) / 2,
                      }
                    : null,
            );
        }
    });

    // A hand missed for a moment keeps its trail and what it was doing; gone longer, it is let go
    for (const [key, one] of tracked) {
        if (now - one.seenAt > LOST) {
            tracked.delete(key);
            trails.delete(key);
            states.delete(key);
        }
    }

    if (seen.length === 0 && options.value.draw) {
        ink(null);
    }

    hands.value = seen;
}

const COLOURS = { Left: '#22d3ee', Right: '#f472b6' };

function draw(now: number) {
    const c = canvas.value;
    const v = video.value;

    if (!c || !v) {
        return;
    }

    c.width = v.videoWidth;
    c.height = v.videoHeight;
    const g = c.getContext('2d')!;
    g.clearRect(0, 0, c.width, c.height);
    const px = (p: Point) => [p.x * c.width, p.y * c.height] as const;

    for (const [key, { points, seenAt, side }] of tracked) {
        const colour = COLOURS[side];
        // Faded while it is missed, so a lost hand reads as one being looked for
        g.globalAlpha = now - seenAt < 1 ? 1 : 0.4;

        if (options.value.trail) {
            const trail = trails.get(key) ?? [];
            g.lineWidth = Math.max(3, c.width / 220);
            g.lineCap = 'round';

            trail.forEach((s, at) => {
                if (at === 0) {
                    return;
                }

                g.strokeStyle = `${colour}${Math.round(
                    (at / trail.length) * 200 + 30,
                )
                    .toString(16)
                    .padStart(2, '0')}`;
                g.beginPath();
                g.moveTo(trail[at - 1].x * c.width, trail[at - 1].y * c.height);
                g.lineTo(s.x * c.width, s.y * c.height);
                g.stroke();
            });
        }

        if (options.value.bones) {
            g.strokeStyle = colour;
            g.lineWidth = Math.max(2, c.width / 400);

            for (const [a, b] of BONES) {
                g.beginPath();
                g.moveTo(...px(points[a]));
                g.lineTo(...px(points[b]));
                g.stroke();
            }

            points.forEach((p, at) => {
                g.fillStyle = TIPS.includes(at) ? '#ffffff' : colour;
                g.beginPath();
                g.arc(
                    ...px(p),
                    TIPS.includes(at) ? c.width / 160 : c.width / 260,
                    0,
                    Math.PI * 2,
                );
                g.fill();
            });
        }
    }

    g.globalAlpha = 1;
}

// What a pinch drew, on its own layer, kept until cleared
function ink(at: Point | null) {
    const d = drawing.value;
    const v = video.value;

    if (!d || !v || !at) {
        pen = null;

        return;
    }

    if (d.width !== v.videoWidth) {
        d.width = v.videoWidth;
        d.height = v.videoHeight;
    }

    const g = d.getContext('2d')!;
    const here = { x: at.x * d.width, y: at.y * d.height };

    if (pen) {
        g.strokeStyle = '#facc15';
        g.lineWidth = Math.max(4, d.width / 160);
        g.lineCap = 'round';
        g.beginPath();
        g.moveTo(pen.x, pen.y);
        g.lineTo(here.x, here.y);
        g.stroke();
    }

    pen = here;
}

function clear() {
    const d = drawing.value;
    d?.getContext('2d')?.clearRect(0, 0, d.width, d.height);
    pen = null;
}

async function copy() {
    const result = last.value;

    if (!result || result.landmarks.length === 0) {
        toast.info('No hand in the picture just now.');

        return;
    }

    await copyToClipboard(
        JSON.stringify(
            result.landmarks.map((points, i) => ({
                hand: hands.value[i]?.side,
                gesture: hands.value[i]?.gesture,
                points: shown(points, options.value.mirror).map((p) => ({
                    x: +p.x.toFixed(4),
                    y: +p.y.toFixed(4),
                    z: +(p.z ?? 0).toFixed(4),
                })),
            })),
            null,
            2,
        ),
    );
    toast.success('The points are copied, as JSON.');
}

// --- The camera ---
watch(
    () => camera.stream.value,
    async (stream) => {
        if (video.value) {
            video.value.srcObject = stream;
        }

        halt();

        if (!stream) {
            hands.value = [];
            tracked.clear();

            return;
        }

        try {
            await model();
            next();
        } catch {
            camera.stop();
        }
    },
);

onBeforeUnmount(() => {
    halt();
    recognizer?.close();
    recognizer = null;
});

const speedWords = (speed: number) =>
    speed < 0.05
        ? 'still'
        : speed < 0.5
          ? 'slow'
          : speed < 1.5
            ? 'moving'
            : 'fast';
</script>

<template>
    <div class="flex flex-col gap-5">
        <p class="text-muted-foreground text-sm">
            Follows your hands in front of the camera: their bones, their
            gesture, a pinch, how they move and which way they swipe. Your
            browser does it; nothing is sent.
        </p>

        <div class="flex flex-wrap items-center gap-3">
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
                data-test="hands-stop"
                @click="camera.stop()"
            >
                <CameraOff /> Stop
            </Button>
            <Button
                v-else
                :disabled="camera.starting.value || loading"
                data-test="hands-start"
                @click="camera.start()"
            >
                <Spinner v-if="camera.starting.value || loading" />
                <Camera v-else />
                {{ loading ? 'Loading the hand model…' : 'Start the camera' }}
            </Button>
        </div>

        <p
            v-if="camera.problem.value || failed"
            class="text-destructive text-sm"
        >
            {{ camera.problem.value ?? failed }}
        </p>

        <div
            v-show="camera.stream.value"
            class="grid gap-4 lg:grid-cols-[minmax(0,1fr)_18rem]"
        >
            <div
                class="relative self-start overflow-hidden rounded-md border bg-black"
            >
                <video
                    ref="video"
                    class="block h-auto w-full"
                    :class="{ '-scale-x-100': options.mirror }"
                    autoplay
                    muted
                    playsinline
                />
                <canvas
                    ref="drawing"
                    class="pointer-events-none absolute inset-0 size-full"
                />
                <canvas
                    ref="canvas"
                    class="pointer-events-none absolute inset-0 size-full"
                    data-test="hands-overlay"
                />
                <span
                    class="absolute top-2 right-2 rounded bg-black/60 px-1.5 py-0.5 font-mono text-[11px] text-white"
                    data-test="hands-fps"
                    >{{ fps }} fps<template v-if="on">
                        · {{ on }}</template
                    ></span
                >
            </div>

            <div class="flex flex-col gap-4">
                <div class="flex flex-col gap-2" data-test="hands-found">
                    <p
                        v-if="hands.length === 0"
                        class="text-muted-foreground text-sm"
                    >
                        No hand in the picture yet: hold one up.
                    </p>
                    <div
                        v-for="hand in hands"
                        :key="hand.key"
                        class="rounded-md border p-3"
                        :data-test="`hands-${hand.key.toLowerCase().replace(' ', '-')}`"
                    >
                        <div class="flex items-center gap-2">
                            <span
                                class="size-2.5 rounded-full"
                                :style="{ background: COLOURS[hand.side] }"
                            />
                            <span class="text-sm font-medium"
                                >{{ hand.side }} hand{{
                                    hand.key.endsWith(' 2') ? ' 2' : ''
                                }}</span
                            >
                            <span class="text-muted-foreground ml-auto text-xs"
                                >{{ Math.round(hand.score * 100) }}%</span
                            >
                        </div>
                        <p
                            class="mt-1 text-lg font-semibold"
                            data-test="hands-gesture"
                        >
                            {{ hand.gesture }}
                        </p>
                        <p class="text-muted-foreground text-xs">
                            {{ hand.fingers }}
                            {{ hand.fingers === 1 ? 'finger' : 'fingers' }} up
                            <template v-if="hand.pinch"> · pinching</template>
                            · {{ speedWords(hand.speed) }}
                            {{ arrow(hand.angle) }}
                        </p>
                    </div>
                </div>

                <div class="flex flex-col gap-1.5">
                    <p class="text-muted-foreground text-xs font-medium">
                        Just now
                    </p>
                    <p
                        v-if="told.length === 0"
                        class="text-muted-foreground text-xs"
                    >
                        Gestures, pinches and swipes show here.
                    </p>
                    <p
                        v-for="one in told"
                        :key="one.at + one.text"
                        class="text-sm"
                        data-test="hands-told"
                    >
                        {{ one.text }}
                    </p>
                </div>

                <div class="flex flex-col gap-2 border-t pt-3">
                    <label
                        v-for="one in OPTIONS"
                        :key="one.key"
                        class="flex items-center justify-between gap-3 text-sm"
                    >
                        {{ one.label }}
                        <Switch
                            v-model="options[one.key]"
                            :data-test="`hands-option-${one.key}`"
                        />
                    </label>
                    <div class="flex flex-wrap gap-2 pt-1">
                        <Button
                            v-if="options.draw"
                            variant="outline"
                            size="sm"
                            @click="clear"
                            ><Eraser /> Clear the drawing</Button
                        >
                        <Button
                            variant="outline"
                            size="sm"
                            data-test="hands-copy"
                            @click="copy"
                            ><Copy /> Copy the points</Button
                        >
                    </div>
                </div>
            </div>
        </div>
    </div>
</template>
