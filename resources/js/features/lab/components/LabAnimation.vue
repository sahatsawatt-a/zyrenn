<script setup lang="ts">
import {
    Download,
    Redo2,
    Undo2,
    Info,
    Hand,
    Maximize2,
    Minimize2,
    LoaderCircle,
    Mic,
    Video,
    VideoOff,
    Pause,
    Play,
    Sparkles,
} from '@lucide/vue';
import { FaceLandmarker, PoseLandmarker } from '@mediapipe/tasks-vision';
import wasmLoader from '@mediapipe/tasks-vision/vision_wasm_internal.js?url';
import wasmBinary from '@mediapipe/tasks-vision/vision_wasm_internal.wasm?url';
import { useRafFn, useResizeObserver } from '@vueuse/core';
import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import {
    computed,
    onBeforeUnmount,
    onMounted,
    ref,
    shallowRef,
    watch,
} from 'vue';
import { toast } from 'vue-sonner';
import Tip from '@/components/common/Tip.vue';
import { Button } from '@/components/ui/button';
import { Switch } from '@/components/ui/switch';
import {
    MOUTHS,
    keyed,
    keyedPose,
    mouthKeys,
    pose as poseAt,
    valueAt,
} from '@/features/animation/timeline';
import type { Tracks } from '@/features/animation/timeline';
import { loadPerson } from '@/features/animation/person';
import type { BodyRules, Person } from '@/features/animation/person';
import { withEase } from '@/features/animation/easing';
import { movedKey, withoutKey } from '@/features/animation/timelineView';
import { PARTS, PART_BONES, partAt } from '@/features/animation/parts';
import type { Part } from '@/features/animation/parts';
import {
    shownRange,
    shownValue,
    storedValue,
} from '@/features/animation/shown';
import { useAnimationHistory } from '@/features/animation/useAnimationHistory';
import LabAnimationControls from './LabAnimationControls.vue';
import LabKeyEasing from './LabKeyEasing.vue';
import LabTimeline from './LabTimeline.vue';
import LabAnimationWalk from './LabAnimationWalk.vue';
import { walkKeys } from '@/features/animation/gait';
import { fromFace, fromPose, thinned } from '@/features/animation/capture';
import { useCamera } from '@/features/lab/live/useCamera';

// A first look at animation (#141), to try before it goes into boards and
// designs: a cut-out character whose parts turn at their joints, keyed on a
// timeline, poses keyed at once, a mouth that follows a sound, faint frames
// either side, a scene whose layers move at their own speeds, the same joints
// on a lifelike 3D person (or a flat, outlined figure), and either as a video.
// Nothing is kept.

// How long the animation is, in seconds (1 to 30)
const duration = ref(4);
const FPS = 24;

// Joints, in degrees, each within what a body can do (REACH in person.ts);
// "x" walks it along, "camera" pans the scene
const JOINTS = [
    { key: 'lean', label: 'Body', group: 'Character', min: -30, max: 30 },
    { key: 'head', label: 'Head', group: 'Character', min: -45, max: 45 },
    {
        key: 'hipsTilt',
        label: 'Hips tipped forward',
        group: 'Character',
        min: -15,
        max: 15,
    },
    {
        key: 'hipsDrop',
        label: 'Hips dropped left',
        group: 'Character',
        min: -10,
        max: 10,
    },
    {
        key: 'hipsTurn',
        label: 'Hips turned (left forward)',
        group: 'Character',
        min: -15,
        max: 15,
    },
    {
        key: 'armL',
        label: 'Left shoulder',
        group: 'Character',
        min: -180,
        max: 60,
    },
    {
        key: 'elbowL',
        label: 'Left elbow',
        group: 'Character',
        min: -150,
        max: 0,
    },
    {
        key: 'armR',
        label: 'Right shoulder',
        group: 'Character',
        min: -60,
        max: 180,
    },
    {
        key: 'elbowR',
        label: 'Right elbow',
        group: 'Character',
        min: 0,
        max: 150,
    },
    {
        key: 'outL',
        label: 'Left arm out',
        group: 'Character',
        min: -30,
        max: 180,
    },
    {
        key: 'twistL',
        label: 'Left arm turn',
        group: 'Character',
        min: -70,
        max: 90,
    },
    {
        key: 'outR',
        label: 'Right arm out',
        group: 'Character',
        min: -30,
        max: 180,
    },
    {
        key: 'twistR',
        label: 'Right arm turn',
        group: 'Character',
        min: -70,
        max: 90,
    },
    {
        key: 'palmL',
        label: 'Left forearm turn',
        group: 'Character',
        min: -80,
        max: 80,
    },
    {
        key: 'palmR',
        label: 'Right forearm turn',
        group: 'Character',
        min: -80,
        max: 80,
    },
    {
        key: 'openL',
        label: 'Left hand open',
        group: 'Character',
        min: 0,
        max: 100,
    },
    {
        key: 'openR',
        label: 'Right hand open',
        group: 'Character',
        min: 0,
        max: 100,
    },
    { key: 'legL', label: 'Left hip', group: 'Character', min: -30, max: 120 },
    {
        key: 'legOutL',
        label: 'Left leg out',
        group: 'Character',
        min: -30,
        max: 45,
    },
    { key: 'kneeL', label: 'Left knee', group: 'Character', min: 0, max: 135 },
    { key: 'legR', label: 'Right hip', group: 'Character', min: -30, max: 120 },
    {
        key: 'legOutR',
        label: 'Right leg out',
        group: 'Character',
        min: -30,
        max: 45,
    },
    { key: 'kneeR', label: 'Right knee', group: 'Character', min: 0, max: 135 },
    {
        key: 'legTwistL',
        label: 'Left thigh turn',
        group: 'Character',
        min: -45,
        max: 45,
    },
    {
        key: 'footRollL',
        label: 'Left foot roll',
        group: 'Character',
        min: -15,
        max: 35,
    },
    {
        key: 'toesL',
        label: 'Left toes',
        group: 'Character',
        min: -40,
        max: 70,
    },
    {
        key: 'legTwistR',
        label: 'Right thigh turn',
        group: 'Character',
        min: -45,
        max: 45,
    },
    {
        key: 'footRollR',
        label: 'Right foot roll',
        group: 'Character',
        min: -15,
        max: 35,
    },
    {
        key: 'toesR',
        label: 'Right toes',
        group: 'Character',
        min: -40,
        max: 70,
    },
    // A foot's tilt against the ground, toes down positive: a walk's roll
    {
        key: 'ankleL',
        label: 'Left foot tilt',
        group: 'Character',
        min: -30,
        max: 40,
    },
    {
        key: 'ankleR',
        label: 'Right foot tilt',
        group: 'Character',
        min: -30,
        max: 40,
    },
    { key: 'x', label: 'Position', group: 'Character', min: -160, max: 160 },
    { key: 'camera', label: 'Pan', group: 'Camera', min: -220, max: 220 },
    { key: 'turn', label: 'Turn (3D)', group: 'Camera', min: -180, max: 180 },
] as const;

type Joint = (typeof JOINTS)[number]['key'];

// Relaxed: arms hanging a little forward, elbows soft (left keyed mirrored)
const STAND = {
    lean: 0,
    head: 0,
    armL: -4,
    elbowL: -12,
    outL: 0,
    twistL: 0,
    armR: 4,
    elbowR: 12,
    outR: 0,
    twistR: 0,
    palmL: 0,
    palmR: 0,
    openL: 0,
    openR: 0,
    legL: 0,
    kneeL: 0,
    legR: 0,
    kneeR: 0,
};

// Poses as people hold them; out and turn shape the 3D arms (the drawing
// shows the forward swing and the elbow)
const POSES: Record<string, Partial<Record<Joint, number>>> = {
    Stand: STAND,
    // Mid-stride, each arm swinging with the other leg: the left leg forward,
    // the left arm back and the right arm forward
    Stride: {
        ...STAND,
        lean: 2,
        head: -2,
        armL: 22,
        elbowL: -10,
        armR: 22,
        elbowR: 28,
        legL: 24,
        kneeL: 6,
        legR: -16,
        kneeR: 30,
    },
    // An open hand toward something on the right, the forearm reaching out
    Present: {
        ...STAND,
        lean: -2,
        head: -8,
        armR: 35,
        outR: 42,
        elbowR: 55,
        twistR: 25,
        // Palm up, the hand open toward it
        palmR: 70,
        openR: 100,
        armL: -8,
        elbowL: -18,
    },
    // The arm out to the side, turned so the forearm stands up
    Wave: {
        ...STAND,
        head: -6,
        armR: 15,
        outR: 80,
        twistR: 85,
        elbowR: 105,
        openR: 100,
    },
    // Hand to the chin, the elbow in front of the chest; the other arm across
    // the waist under it
    Think: {
        ...STAND,
        head: 8,
        // The elbow just in front of the chest, the forearm standing up from
        // it, turned in a little so the hand meets the chin
        armL: -30,
        outL: -8,
        twistL: -35,
        elbowL: -140,
        palmL: 30,
        // Hanging nearly straight, bent square and turned well in: the
        // forearm lies across the waist, under the other elbow
        armR: 15,
        outR: 0,
        twistR: -75,
        elbowR: 95,
    },
};

// A walk in, facing the way it goes, a turn to the camera, a point at
// something, a wave, a blink: something to see at once. The walk is a real
// one (gait.ts), its feet planted where they land
const WALK_ENDS = 1.5;

const start = (): Tracks => {
    const across = walkKeys({ from: 0, to: WALK_ENDS, x: 0 }).x;
    const walk = walkKeys({ from: 0, to: WALK_ENDS, x: -across });
    let tracks: Tracks = { ...walk.tracks };

    tracks = keyedPose(tracks, 0, {
        lean: 0,
        head: 0,
        outL: 0,
        outR: 0,
        twistL: 0,
        twistR: 0,
        camera: -across * 0.6,
        turn: 90,
    });
    tracks = keyedPose(tracks, WALK_ENDS - 0.15, { turn: 90 });
    tracks = keyedPose(tracks, WALK_ENDS, { camera: 0 });
    tracks = keyedPose(tracks, WALK_ENDS + 0.45, { ...STAND, turn: 0 });
    tracks = keyedPose(tracks, 2.3, POSES.Present);
    tracks = keyedPose(tracks, 2.7, { ...POSES.Present, armR: 40 });
    // A wave: the forearm sways from the elbow
    tracks = keyedPose(tracks, 3.05, { ...POSES.Wave, elbowR: 90 });
    tracks = keyedPose(tracks, 3.3, { ...POSES.Wave, elbowR: 120 });
    tracks = keyedPose(tracks, 3.55, { ...POSES.Wave, elbowR: 90 });
    tracks = keyedPose(tracks, 3.8, { ...POSES.Wave, elbowR: 115, turn: 15 });
    tracks = keyed(tracks, 'eyes', 0, 1, 'step');
    tracks = keyed(tracks, 'eyes', 2.0, 0, 'step');
    tracks = keyed(tracks, 'eyes', 2.08, 1, 'step');
    tracks = keyed(tracks, 'mouth', 0, 0, 'step');

    return tracks;
};

const tracks = ref<Tracks>(start());
// Undo and redo (Ctrl+Z, Ctrl+Shift+Z): every change to the keys is a step,
// a slider's whole drag one step
const edits = useAnimationHistory(tracks, { keys: true });
let gesture = 0;
let sliding: string | null = null;

watch(
    tracks,
    (next) => {
        edits.record(next, sliding ? { merge: sliding } : {});
        sliding = null;
    },
    { flush: 'sync' },
);
const at = ref(0);
const playing = ref(false);
const onion = ref(false);
const chosen = ref<Joint>('armR');
const now = computed(() => poseAt(tracks.value, at.value));
const value = (key: string, when = at.value) =>
    when === at.value
        ? (now.value[key] ?? 0)
        : valueAt(tracks.value[key] ?? [], when);

// ---- playing, with its sound ----
let audio: AudioContext | null = null;
const sound = shallowRef<AudioBuffer | null>(null);
let source: AudioBufferSourceNode | null = null;
let startedAt = 0;
let startedFrom = 0;

const play = () => {
    if (playing.value) {
        playing.value = false;
        source?.stop();
        source = null;

        return;
    }

    if (at.value >= duration.value) {
        at.value = 0;
    }

    audio ??= new AudioContext();
    startedAt = audio.currentTime;
    startedFrom = at.value;

    if (sound.value) {
        source = audio.createBufferSource();
        source.buffer = sound.value;
        source.connect(audio.destination);
        source.start(0, at.value);
    }

    playing.value = true;
};

useRafFn(() => {
    if (!playing.value || !audio) {
        return;
    }

    at.value = Math.min(
        duration.value,
        startedFrom + audio.currentTime - startedAt,
    );

    if (at.value >= duration.value) {
        playing.value = false;
        source = null;
    }
});

// ---- keying ----
const chosenJoint = computed(() =>
    JOINTS.find((one) => one.key === chosen.value)!,
);
const frameTime = () => Math.round(at.value * FPS) / FPS;

const setJoint = (degrees: number) => {
    sliding = `slider-${chosen.value}-${gesture}`;
    tracks.value = keyed(tracks.value, chosen.value, frameTime(), degrees);
};

// The chosen joint's slider, read the same way on both sides (a left arm
// raised forward reads positive, as a right one does), kept as stored
const sliderRange = computed(() =>
    shownRange(
        chosen.value,
        limits.value || chosenJoint.value.min >= 0
            ? [chosenJoint.value.min, chosenJoint.value.max]
            : [-180, 180],
    ),
);

// Poses whose hands go to places on the body: solved for this body once it
// is in, rather than angles guessed at
const REACHES: Record<string, ['L' | 'R', string][]> = {
    Think: [
        ['L', 'chin'],
        ['R', 'elbowL'],
    ],
};

// A walk made for a stretch of time: on the tracks it moves, it takes the
// place of whatever keys were in that stretch, and leaves the rest
const addWalk = (walk: Tracks) => {
    const times = Object.values(walk).flatMap((keys) =>
        keys.map((one) => one.at),
    );
    const [from, to] = [Math.min(...times), Math.max(...times)];
    const next: Tracks = { ...tracks.value };

    for (const [key, keys] of Object.entries(walk)) {
        next[key] = [
            ...(next[key] ?? []).filter(
                (one) => one.at < from - 1e-6 || one.at > to + 1e-6,
            ),
            ...keys,
        ].sort((a, b) => a.at - b.at);
    }

    tracks.value = next;
};

// A pose keyed for the whole body, or just its arms or legs
const poseScope = ref<'body' | 'arms' | 'legs'>('body');
const SCOPES = {
    body: () => true,
    arms: (key: string) => /^(arm|elbow|out|twist|palm|open)/.test(key),
    legs: (key: string) => /^(leg|knee|ankle)/.test(key),
};

const keyPose = (name: string) => {
    const keep = SCOPES[poseScope.value];

    tracks.value = keyedPose(
        tracks.value,
        frameTime(),
        Object.fromEntries(
            Object.entries(POSES[name]).filter(([key]) => keep(key)),
        ),
    );

    if (poseScope.value === 'legs') {
        return;
    }

    for (const [side, where] of person.value ? (REACHES[name] ?? []) : []) {
        draw3d();
        const { joints } = person.value!.reach('arm', side, where, now.value);

        tracks.value = keyedPose(tracks.value, frameTime(), joints);
    }
};

const keysOf = (key: string) => tracks.value[key] ?? [];
// A part of the body, picked by clicking it or from the list: the timeline
// and the slider show only its joints; none picked, all of them
const part = ref<Part | 'all'>('all');
const partTracks = computed(() =>
    part.value === 'all'
        ? null
        : new Set(PARTS.find((one) => one.key === part.value)!.tracks),
);

const pickPart = (picked: Part | 'all') => {
    part.value = picked;
    const first = JOINTS.find((one) => partTracks.value?.has(one.key));

    if (first) {
        chosen.value = first.key;
    }
};

// The timeline's rows: every joint, keyed or not, then the mouth -- or the
// picked part's alone
const timelineTracks = computed<Tracks>(() => {
    const row = (one: (typeof JOINTS)[number]) => [one.key, keysOf(one.key)];
    const shown = (key: string) =>
        !partTracks.value || partTracks.value.has(key);

    return Object.fromEntries(
        [
            ...JOINTS.filter((one) => one.group === 'Character').map(row),
            ['mouth', keysOf('mouth')],
            ...JOINTS.filter((one) => one.group !== 'Character').map(row),
        ].filter(([key]) => shown(key as string)),
    );
});
const TRACK_LABELS: Record<string, string> = {
    ...Object.fromEntries(JOINTS.map((one) => [one.key, one.label])),
    mouth: 'Mouth',
};
const TRACK_GROUPS: Record<string, string> = {
    ...Object.fromEntries(JOINTS.map((one) => [one.key, one.group])),
    mouth: 'Character',
};
// Whether the chosen joint has a key at the playhead already
const keyHere = computed(() =>
    keysOf(chosen.value).some(
        (one) => Math.abs(one.at - frameTime()) < 1 / (2 * FPS),
    ),
);
// The chosen joint's key at the playhead, to change how it eases
const chosenKey = computed(() => ({
    track: chosen.value,
    at: Math.round(at.value * FPS) / FPS,
}));
const GROUPS = ['Character', 'Camera'] as const;

// ---- a mouth that follows a sound ----
const listening = ref(false);

const fromSound = (buffer: AudioBuffer) => {
    const samples = buffer.getChannelData(0);
    const step = Math.round(buffer.sampleRate / FPS);
    const levels: number[] = [];

    for (let i = 0; i < samples.length; i += step) {
        let sum = 0;

        for (let j = i; j < Math.min(samples.length, i + step); j++) {
            sum += samples[j] * samples[j];
        }

        levels.push(Math.sqrt(sum / step));
    }

    sound.value = buffer;
    tracks.value = { ...tracks.value, mouth: mouthKeys(levels, 1 / FPS) };
};

// A line spoken without a microphone: bursts like syllables, louder and softer
const sample = () => {
    audio ??= new AudioContext();
    const rate = audio.sampleRate;
    const buffer = audio.createBuffer(
        1,
        Math.round(rate * duration.value),
        rate,
    );
    const data = buffer.getChannelData(0);
    const syllables = [
        [1.75, 0.16, 0.5],
        [1.95, 0.12, 0.25],
        [2.12, 0.22, 0.7],
        [2.45, 0.15, 0.45],
        [2.68, 0.25, 0.8],
        [3.0, 0.1, 0.2],
        [3.3, 0.3, 0.9],
    ];

    for (const [begin, length, loudness] of syllables) {
        for (let i = 0; i < length * rate; i++) {
            const t = i / rate;
            const shape = Math.sin((Math.PI * t) / length);
            data[Math.round(begin * rate) + i] =
                loudness *
                    shape *
                    0.5 *
                    Math.sin(2 * Math.PI * (140 + 30 * shape) * t) +
                loudness * shape * 0.05 * (Math.random() - 0.5);
        }
    }

    fromSound(buffer);
    toast.success(
        'A sample line: the mouth follows it. Press Play to hear it.',
    );
};

const record = async () => {
    try {
        const stream = await navigator.mediaDevices.getUserMedia({
            audio: true,
        });
        const recorder = new MediaRecorder(stream);
        const pieces: Blob[] = [];

        recorder.ondataavailable = (event) => pieces.push(event.data);
        recorder.onstop = async () => {
            stream.getTracks().forEach((track) => track.stop());
            audio ??= new AudioContext();
            fromSound(
                await audio.decodeAudioData(
                    await new Blob(pieces).arrayBuffer(),
                ),
            );
            listening.value = false;
            toast.success(
                'The mouth follows your line. Press Play to hear it.',
            );
        };
        listening.value = true;
        recorder.start();
        setTimeout(() => recorder.stop(), duration.value * 1000);
    } catch {
        toast.error('No microphone could be opened. Try the sample line.');
    }
};

// ---- the 2D figure ----
const svg = ref<SVGSVGElement | null>(null);
const W = 640;
const H = 360;
const INK = '#273043';
const SKIN = '#d7a98c';
const SKIN_DARK = '#c08f72';
const SHIRT = '#eef1f5';
const JACKET = '#3d4a63';
const JACKET_DARK = '#323d53';
const TROUSERS = '#2c3446';
const SHOES = '#1c212c';

const turn = (degrees: number, x: number, y: number) =>
    `rotate(${degrees} ${x} ${y})`;
const ghosts = computed(() =>
    onion.value && !playing.value
        ? [at.value - 0.2, at.value + 0.2].filter(
              (one) => one >= 0 && one <= duration.value,
          )
        : [],
);
const mouthOf = (when: number) =>
    MOUTHS[Math.round(value('mouth', when))] ?? 'closed';

// ---- the same joints in 3D, flat-shaded with an outline ----
const stage = ref<HTMLDivElement | null>(null);
let renderer: THREE.WebGLRenderer | null = null;
let scene: THREE.Scene | null = null;
let camera: THREE.PerspectiveCamera | null = null;
const parts: Record<string, THREE.Object3D> = {};

// A lifelike person in a lit studio: a MakeHuman character (CC0) made in
// Blender, lit by a room's reflections, a warm key light and a cool rim
const look = ref<'lifelike' | 'drawn'>('lifelike');
// What makes the person move like a body, each a switch
const rules = ref<BodyRules>({
    guard: true,
    rhythm: true,
    curl: 100,
    limits: true,
});
const limits = computed({
    get: () => rules.value.limits,
    set: (on: boolean) => (rules.value = { ...rules.value, limits: on }),
});
const person = shallowRef<Person | null>(null);
const personFailed = ref(false);
let studio: THREE.Scene | null = null;
const PERSON_URL = '/lab/person.glb';

const makeStudio = (renderer: THREE.WebGLRenderer) => {
    const room = new THREE.Scene();
    const environment = new THREE.PMREMGenerator(renderer);

    room.background = new THREE.Color('#c9ccd0');
    room.fog = new THREE.Fog('#c9ccd0', 8, 16);
    room.environment = environment.fromScene(
        new RoomEnvironment(),
        0.04,
    ).texture;
    room.environmentIntensity = 0.55;
    environment.dispose();

    const key = new THREE.DirectionalLight('#fff1e2', 2.4);

    key.position.set(2.2, 4.2, 3.2);
    key.castShadow = true;
    key.shadow.mapSize.set(2048, 2048);
    key.shadow.camera.left = -3;
    key.shadow.camera.right = 3;
    key.shadow.camera.top = 3;
    key.shadow.camera.bottom = -1;
    key.shadow.bias = -0.0004;
    key.shadow.normalBias = 0.02;
    key.shadow.radius = 5;
    room.add(key);

    const rim = new THREE.DirectionalLight('#dbe6ff', 1.6);

    rim.position.set(-3, 3, -3.5);
    room.add(rim);

    const floor = new THREE.Mesh(
        new THREE.PlaneGeometry(40, 40),
        new THREE.MeshStandardMaterial({ color: '#b9bcc0', roughness: 0.92 }),
    );

    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    room.add(floor);

    return room;
};

const steps = (() => {
    const map = new THREE.DataTexture(
        new Uint8Array([110, 175, 230, 255]),
        4,
        1,
        THREE.RedFormat,
    );

    map.needsUpdate = true;
    map.minFilter = THREE.NearestFilter;
    map.magFilter = THREE.NearestFilter;

    return map;
})();
const toon = (colour: string) =>
    new THREE.MeshToonMaterial({ color: colour, gradientMap: steps });
const OUTLINE = new THREE.MeshBasicMaterial({
    color: INK,
    side: THREE.BackSide,
});

// A shape with a thin outline: the same shape a little bigger, its inside drawn dark
const outlined = (geometry: THREE.BufferGeometry, colour: string) => {
    const group = new THREE.Group();
    const body = new THREE.Mesh(geometry, toon(colour));
    const line = new THREE.Mesh(geometry, OUTLINE);

    body.castShadow = true;
    line.scale.setScalar(1.04);
    group.add(body, line);

    return group;
};

// A limb hanging from its joint, so turning the joint swings it
const limb = (length: number, thick: number, colour: string) => {
    const joint = new THREE.Group();
    const piece = outlined(
        new THREE.CapsuleGeometry(thick, length, 6, 14),
        colour,
    );

    piece.position.y = -length / 2 - thick / 2;
    joint.add(piece);

    return joint;
};

onMounted(() => {
    if (!stage.value) {
        return;
    }

    const width = stage.value.clientWidth;
    const height = Math.round((width * 9) / 16);

    renderer = new THREE.WebGLRenderer({
        antialias: true,
        preserveDrawingBuffer: true,
    });
    renderer.setPixelRatio(Math.min(2, window.devicePixelRatio));
    renderer.setSize(width, height, false);
    renderer.shadowMap.enabled = true;
    renderer.setClearColor('#e7eaef');
    renderer.shadowMap.type = THREE.PCFShadowMap;
    renderer.domElement.addEventListener('pointerdown', grab);
    renderer.domElement.addEventListener('pointermove', pull);
    renderer.domElement.addEventListener('pointerup', letGo);
    renderer.domElement.addEventListener('pointercancel', letGo);
    renderer.domElement.style.touchAction = 'none';
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    stage.value.appendChild(renderer.domElement);
    // Drawn at its box's width, never wider: on a phone it shrinks with the page
    Object.assign(renderer.domElement.style, {
        display: 'block',
        width: '100%',
        height: 'auto',
    });
    studio = makeStudio(renderer);
    loadPerson(PERSON_URL)
        .then((loaded) => {
            studio?.add(loaded.root);
            Object.assign(loaded.rules, rules.value);
            person.value = loaded;
            makeHandles();
            draw3d();
        })
        .catch(() => (personFailed.value = true));
    scene = new THREE.Scene();
    scene.fog = new THREE.Fog('#e7eaef', 7, 14);
    camera = new THREE.PerspectiveCamera(32, width / height, 0.1, 50);
    scene.add(new THREE.HemisphereLight('#ffffff', '#b8c0cc', 1.1));
    const key = new THREE.DirectionalLight('#ffffff', 1.4);

    key.position.set(3, 6, 4);
    key.castShadow = true;
    key.shadow.mapSize.set(1024, 1024);
    scene.add(key);

    const floor = new THREE.Mesh(
        new THREE.PlaneGeometry(30, 30),
        new THREE.ShadowMaterial({ opacity: 0.18 }),
    );

    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    scene.add(floor);

    // A figure about 1.75 tall: hips, chest, head
    const figure = new THREE.Group();
    const hips = new THREE.Group();
    const chest = outlined(new THREE.CapsuleGeometry(0.2, 0.42, 6, 14), JACKET);
    const head = outlined(new THREE.SphereGeometry(0.13, 24, 18), SKIN);
    const hair = new THREE.Mesh(
        new THREE.SphereGeometry(
            0.135,
            24,
            18,
            0,
            Math.PI * 2,
            0,
            Math.PI / 2.2,
        ),
        toon('#2a2522'),
    );

    hips.position.y = 0.95;
    chest.position.y = 0.38;
    head.position.y = 0.5;
    hair.position.y = 0.015;
    head.add(hair);
    chest.add(head);
    hips.add(chest);
    parts.hips = hips;
    parts.chest = chest;
    parts.head = head;

    for (const [side, x] of [
        ['L', 0.27],
        ['R', -0.27],
    ] as const) {
        const arm = limb(0.24, 0.06, JACKET);
        const elbow = limb(0.22, 0.05, SKIN);

        arm.position.set(x, 0.24, 0);
        elbow.position.y = -0.36;
        arm.add(elbow);
        chest.add(arm);
        parts[`arm${side}`] = arm;
        parts[`elbow${side}`] = elbow;

        const leg = limb(0.36, 0.085, TROUSERS);
        const knee = limb(0.34, 0.07, TROUSERS);
        const foot = outlined(new THREE.BoxGeometry(0.11, 0.06, 0.22), SHOES);

        leg.position.set(x * 0.4, 0, 0);
        knee.position.y = -0.5;
        foot.position.set(0, -0.47, 0.05);
        knee.add(foot);
        leg.add(knee);
        hips.add(leg);
        parts[`leg${side}`] = leg;
        parts[`knee${side}`] = knee;
    }

    figure.add(hips);
    scene.add(figure);
    parts.figure = figure;
    draw3d();
});

const draw3d = () => {
    if (!renderer || !scene || !camera || !parts.figure) {
        return;
    }

    const rad = (key: string) => (value(key) * Math.PI) / 180;

    // The lifelike person framed closer, at about eye level
    const near = look.value === 'lifelike';

    camera.position.set(
        value('camera') / 150,
        near ? 1.25 : 1.35,
        near ? 3.3 : 5,
    );
    camera.lookAt(value('camera') / 150, near ? 0.98 : 0.95, 0);

    if (look.value === 'lifelike' && studio) {
        renderer.toneMapping = THREE.AgXToneMapping;

        if (person.value) {
            // Following the camera, what it sees; else the keys
            const joints = live.value
                ? { ...now.value, ...live.value }
                : now.value;
            const face = liveFace.value ?? {
                jaw: tracks.value.jaw ? value('jaw') : undefined,
                smile: tracks.value.smile ? value('smile') : 0.2,
                eyes: value('eyes'),
                brows: tracks.value.brows ? value('brows') : undefined,
            };

            person.value.pose(joints, at.value);
            person.value.face(
                live.value || tracks.value.jaw ? 'closed' : mouthOf(at.value),
                face.eyes,
                face.smile,
                { jaw: face.jaw, brows: face.brows },
            );
            person.value.root.position.x = (joints.x ?? 0) / 120;
            // A walk's rise and fall, in cm
            person.value.root.position.y = (joints.y ?? 0) / 100;
            person.value.root.rotation.y = ((joints.turn ?? 0) * Math.PI) / 180;
        }

        // A close look, for the checks
        const near = closeUp && person.value?.bone(closeUp.bone);

        if (near && closeUp) {
            const there = near.getWorldPosition(new THREE.Vector3());

            camera.position.set(
                there.x + closeUp.from[0],
                there.y + closeUp.from[1],
                there.z + closeUp.from[2],
            );
            camera.lookAt(there);
        }

        placeHandles();
        renderer.render(studio, camera);

        return;
    }

    renderer.toneMapping = THREE.NoToneMapping;
    parts.chest.rotation.z = -rad('lean');
    parts.head.rotation.z = -rad('head');
    // Read from the front, as the 2D figure is drawn
    parts.armL.rotation.z = rad('armL');
    parts.elbowL.rotation.z = rad('elbowL');
    parts.armR.rotation.z = rad('armR');
    parts.elbowR.rotation.z = rad('elbowR');
    parts.legL.rotation.x = -rad('legL');
    parts.kneeL.rotation.x = rad('kneeL');
    parts.legR.rotation.x = -rad('legR');
    parts.kneeR.rotation.x = rad('kneeR');
    parts.figure.position.x = value('x') / 120;
    parts.figure.rotation.y = rad('turn');
    renderer.render(scene, camera);
};

watch([now, look], draw3d, { flush: 'post' });
watch(
    rules,
    (next) => {
        if (person.value) {
            Object.assign(person.value.rules, next);
            draw3d();
        }
    },
    { deep: true },
);

// The view fills its box, whatever the box's width
const big = ref(false);

useResizeObserver(stage, () => {
    if (!renderer || !camera || !stage.value) {
        return;
    }

    const width = stage.value.clientWidth;
    const height = Math.round((width * 9) / 16);

    renderer.setSize(width, height, false);
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
    draw3d();
});

onBeforeUnmount(() => {
    source?.stop();
    void audio?.close();
    renderer?.dispose();
});

// ---- posing by the hands and feet ----
// "Put the hand on": an arm solved so its palm comes to a place on the body,
// keyed at the playhead. Dragging: handles on the hands and feet in the 3D
// view; the limb follows, solved as it goes, and is keyed when let go
const reachSide = ref<'L' | 'R'>('R');
const PLACES = [
    { key: 'chin', label: 'Chin' },
    { key: 'chest', label: 'Chest' },
    { key: 'waist', label: 'Waist' },
    { key: 'hip', label: 'Hip' },
    { key: 'elbow', label: 'Other elbow' },
] as const;

const putHand = (where: (typeof PLACES)[number]['key']) => {
    if (!person.value) {
        return;
    }

    const side = reachSide.value;
    const other = side === 'L' ? 'R' : 'L';
    const target =
        where === 'hip'
            ? `hip${side}`
            : where === 'elbow'
              ? `elbow${other}`
              : where;

    draw3d();
    const { joints, off } = person.value.reach('arm', side, target, now.value);

    tracks.value = keyedPose(tracks.value, frameTime(), joints);

    if (off > 0.04) {
        toast(`As near as that arm reaches: ${Math.round(off * 100)} cm off.`);
    }
};

const dragging = ref(true);
const handles: Record<string, THREE.Mesh> = {};
let held: {
    limb: 'arm' | 'leg';
    side: 'L' | 'R';
    plane: THREE.Plane;
    joints: Record<string, number>;
} | null = null;
let solving = false;
const pointer = new THREE.Vector2();
const ray = new THREE.Raycaster();

const LIMBS = [
    { key: 'armL', limb: 'arm', side: 'L' },
    { key: 'armR', limb: 'arm', side: 'R' },
    { key: 'legL', limb: 'leg', side: 'L' },
    { key: 'legR', limb: 'leg', side: 'R' },
] as const;

const makeHandles = () => {
    for (const { key } of LIMBS) {
        const ball = new THREE.Mesh(
            new THREE.SphereGeometry(0.035, 16, 12),
            new THREE.MeshBasicMaterial({
                color: '#7c3aed',
                transparent: true,
                opacity: 0.8,
                depthTest: false,
            }),
        );

        ball.renderOrder = 10;
        ball.visible = false;
        ball.userData.key = key;
        handles[key] = ball;
        studio?.add(ball);
    }
};

// Where each hand's palm and each foot is, the handles on them
const placeHandles = () => {
    const on =
        dragging.value &&
        look.value === 'lifelike' &&
        !playing.value &&
        !acting.value &&
        !exporting.value &&
        !!person.value;

    for (const { key, limb, side } of LIMBS) {
        const ball = handles[key];

        if (!ball) {
            continue;
        }

        ball.visible = on;

        if (on && person.value) {
            const s = side.toLowerCase();
            const end =
                limb === 'arm'
                    ? person.value
                          .bone(`hand_${s}`)!
                          .getWorldPosition(new THREE.Vector3())
                          .lerp(
                              person.value
                                  .bone(`middle_01_${s}`)!
                                  .getWorldPosition(new THREE.Vector3()),
                              0.5,
                          )
                    : person.value
                          .bone(`foot_${s}`)!
                          .getWorldPosition(new THREE.Vector3());

            ball.position.copy(end);
        }
    }
};

const aim = (event: PointerEvent) => {
    const box = renderer!.domElement.getBoundingClientRect();

    pointer.set(
        ((event.clientX - box.left) / box.width) * 2 - 1,
        -((event.clientY - box.top) / box.height) * 2 + 1,
    );
    ray.setFromCamera(pointer, camera!);
};

const grab = (event: PointerEvent) => {
    if (!renderer || !camera || !person.value || !handles.armL?.visible) {
        return;
    }

    aim(event);
    const hit = ray.intersectObjects(Object.values(handles))[0];

    // Not a handle: the part of the body clicked, if any, is picked
    if (!hit) {
        const one = person.value;
        const at = (name: string) =>
            one.bone(name)?.getWorldPosition(new THREE.Vector3()).toArray() as
                | [number, number, number]
                | undefined;
        const bones = PARTS.flatMap(({ key }) =>
            PART_BONES[key].slice(0, -1).flatMap((name, i) => {
                const [from, to] = [at(name), at(PART_BONES[key][i + 1])];

                return from && to ? [{ part: key, from, to }] : [];
            }),
        );
        const picked = partAt(
            ray.ray.origin.toArray() as [number, number, number],
            ray.ray.direction.toArray() as [number, number, number],
            bones,
        );

        if (picked) {
            pickPart(picked);
        }

        return;
    }

    const limb = LIMBS.find((one) => one.key === hit.object.userData.key)!;
    const facing = camera.getWorldDirection(new THREE.Vector3());

    held = {
        limb: limb.limb,
        side: limb.side,
        plane: new THREE.Plane().setFromNormalAndCoplanarPoint(
            facing,
            hit.object.position.clone(),
        ),
        joints: { ...now.value },
    };
    renderer.domElement.setPointerCapture(event.pointerId);
    event.preventDefault();
};

const pull = (event: PointerEvent) => {
    if (!held || !person.value || solving) {
        return;
    }

    aim(event);
    const there = ray.ray.intersectPlane(held.plane, new THREE.Vector3());

    if (!there) {
        return;
    }

    // One solve a frame, starting from the last: the limb keeps up
    solving = true;
    requestAnimationFrame(() => {
        if (held && person.value) {
            const { joints } = person.value.reach(
                held.limb,
                held.side,
                there,
                held.joints,
                true,
            );

            held.joints = { ...held.joints, ...joints };
            live.value = held.joints;
            draw3d();
        }

        solving = false;
    });
};

const letGo = () => {
    if (!held) {
        return;
    }

    const keys = Object.fromEntries(
        Object.entries(held.joints).filter(
            ([key]) =>
                key.endsWith(held!.side) &&
                (held!.limb === 'arm'
                    ? /^(arm|out|twist|elbow)/.test(key)
                    : /^(leg|knee)/.test(key)),
        ),
    );

    tracks.value = keyedPose(tracks.value, frameTime(), keys);
    held = null;
    live.value = null;
    draw3d();
};

watch([dragging, playing], draw3d, { flush: 'post' });

// ---- acting it out in front of the camera ----
// The body and face models read the person in the picture; the lifelike
// person follows at once, and a recording becomes keys on the timeline
let closeUp: { bone: string; from: [number, number, number] } | null = null;
const POSE_MODEL = '/models/pose/pose_landmarker_full.task';
const POSE_FROM =
    'https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_full/float16/latest/pose_landmarker_full.task';
const FACE_MODEL = '/models/face/face_landmarker.task';
const FACE_FROM =
    'https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/latest/face_landmarker.task';
// How far a recorded key may stray from the line between its neighbours
const WITHIN: Record<string, number> = {
    jaw: 0.04,
    smile: 0.04,
    eyes: 0.15,
    brows: 0.04,
    x: 3,
};

const lens = useCamera({ facing: 'user', width: 1280, height: 720 });
const video = ref<HTMLVideoElement | null>(null);
const acting = ref(false);
const mirror = ref(true);
const actNote = ref('');
const countdown = ref(0);
const takingIt = ref(false);
const live = shallowRef<Record<string, number> | null>(null);
const liveFace = shallowRef<ReturnType<typeof fromFace> | null>(null);
let poser: PoseLandmarker | null = null;
let facer: FaceLandmarker | null = null;
let shown = -1;
let began = 0;
let taken: Record<string, { at: number; value: number }[]> = {};

const models = async () => {
    if (poser && facer) {
        return;
    }

    const files = { wasmLoaderPath: wasmLoader, wasmBinaryPath: wasmBinary };
    const here = (url: string) =>
        fetch(url, { method: 'HEAD' })
            .then((answer) => answer.ok)
            .catch(() => false);
    const [poseAt, faceAt] = [
        (await here(POSE_MODEL)) ? POSE_MODEL : POSE_FROM,
        (await here(FACE_MODEL)) ? FACE_MODEL : FACE_FROM,
    ];
    const make = (delegate: 'GPU' | 'CPU') =>
        Promise.all([
            PoseLandmarker.createFromOptions(files, {
                baseOptions: { modelAssetPath: poseAt, delegate },
                runningMode: 'VIDEO',
                numPoses: 1,
            }),
            FaceLandmarker.createFromOptions(files, {
                baseOptions: { modelAssetPath: faceAt, delegate },
                runningMode: 'VIDEO',
                numFaces: 1,
                outputFaceBlendshapes: true,
            }),
        ]);

    // The graphics card where the browser lends it, else the processor
    [poser, facer] = await make('GPU').catch(() => make('CPU'));
};

// Each joint eased toward what is seen, so the picture's jitter doesn't shake it
const eased = (
    was: Record<string, number> | null,
    seen: Record<string, number>,
) =>
    Object.fromEntries(
        Object.entries(seen).map(([key, value]) => [
            key,
            was?.[key] === undefined ? value : was[key] * 0.45 + value * 0.55,
        ]),
    );

const follow = () => {
    if (!acting.value) {
        return;
    }

    requestAnimationFrame(follow);
    const picture = video.value;

    if (!picture || picture.readyState < 2 || picture.currentTime === shown) {
        return;
    }

    shown = picture.currentTime;
    const time = performance.now();
    const body = poser!.detectForVideo(picture, time);
    const face = facer!.detectForVideo(picture, time);

    if (body.worldLandmarks[0]) {
        const read = fromPose(
            body.worldLandmarks[0],
            body.landmarks[0],
            mirror.value,
        );

        live.value = eased(live.value, read.joints);
        actNote.value = read.seen.legs
            ? 'Following your body and face.'
            : 'Following your arms and face; step back to show your legs too.';
    } else {
        actNote.value = 'No one in the picture yet.';
    }

    const shapes = face.faceBlendshapes?.[0]?.categories;

    liveFace.value = shapes ? fromFace(shapes) : null;

    if (takingIt.value) {
        const when = (time - began) / 1000;

        if (when >= duration.value) {
            keepTake();
        } else {
            at.value = when;

            for (const [key, value] of Object.entries({
                ...live.value,
                ...liveFace.value,
            })) {
                (taken[key] ??= []).push({ at: when, value });
            }
        }
    }

    draw3d();
};

const act = async () => {
    look.value = 'lifelike';
    actNote.value = 'Opening the camera…';
    await lens.start();

    if (!lens.stream.value || !video.value) {
        actNote.value = lens.problem.value ?? 'No camera could be opened.';

        return;
    }

    video.value.srcObject = lens.stream.value;
    await video.value.play().catch(() => {});
    actNote.value = 'Bringing in the body and face models…';

    try {
        await models();
    } catch (error) {
        actNote.value = `The models couldn’t be loaded: ${(error as Error).message}`;

        return;
    }

    acting.value = true;
    follow();
};

const stopActing = () => {
    acting.value = false;
    takingIt.value = false;
    countdown.value = 0;
    lens.stop();

    if (video.value) {
        video.value.srcObject = null;
    }

    live.value = null;
    liveFace.value = null;
    actNote.value = '';
    draw3d();
};

// Three, two, one, then four seconds of it
const takeIt = () => {
    countdown.value = 3;
    const tick = () => {
        countdown.value--;

        if (countdown.value > 0) {
            setTimeout(tick, 1000);
        } else {
            taken = {};
            began = performance.now();
            takingIt.value = true;
        }
    };

    setTimeout(tick, 1000);
};

// What was taken, thinned to keys, in the place of those tracks
const keepTake = () => {
    takingIt.value = false;
    const kept: Tracks = {};
    let count = 0;

    for (const [key, samples] of Object.entries(taken)) {
        kept[key] = thinned(samples, WITHIN[key] ?? 1.5);
        count += kept[key].length;
    }

    tracks.value = { ...tracks.value, ...kept };
    stopActing();
    at.value = 0;
    toast.success(
        `Taken: ${count} keys on ${Object.keys(kept).length} tracks. Press Play to see it.`,
    );
};

// For the browser checks, on the dev server only: the keys as they are
if (import.meta.env.DEV) {
    (window as unknown as { __labAnimation: object }).__labAnimation = {
        tracks: () => tracks.value,
        live: () => live.value,
        seek: (time: number) => (at.value = time),
        person: () => person.value,
        // Where a bone ("lowerarm_r"…) is on the page, in pixels
        bone: (name: string) => {
            const one = person.value?.bone(name);

            if (!one || !renderer || !camera) {
                return null;
            }

            const box = renderer.domElement.getBoundingClientRect();
            const seen = one
                .getWorldPosition(new THREE.Vector3())
                .project(camera);

            return {
                x: box.left + ((seen.x + 1) / 2) * box.width,
                y: box.top + ((1 - seen.y) / 2) * box.height,
            };
        },
        // Where a drag handle ("armR", "legL"…) is on the page, in pixels
        handle: (key: string) => {
            const ball = handles[key];

            if (!ball?.visible || !renderer || !camera) {
                return null;
            }

            const box = renderer.domElement.getBoundingClientRect();
            const seen = ball.position.clone().project(camera);

            return {
                x: box.left + ((seen.x + 1) / 2) * box.width,
                y: box.top + ((1 - seen.y) / 2) * box.height,
            };
        },
        // A close look at one bone, e.g. "hand_r", from a side; null to go back
        closeUp: (
            bone: string | null,
            from: [number, number, number] = [0, 0, 0.5],
        ) => {
            closeUp = bone ? { bone, from } : null;
            draw3d();
        },
    };
}

// ---- as a video ----
const exporting = ref(false);

// The 2D scene as it is drawn, one frame, onto a canvas
const drawFrame = async (canvas: CanvasRenderingContext2D) => {
    const text = new XMLSerializer().serializeToString(svg.value!);
    const picture = new Image();

    picture.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(text)}`;
    await picture.decode();
    canvas.drawImage(picture, 0, 0, W, H);
};

const makeVideo = async (view: '2d' | '3d' = '2d') => {
    exporting.value = true;
    const wasOnion = onion.value;
    onion.value = false;

    try {
        audio ??= new AudioContext();
        const canvas = document.createElement('canvas');

        canvas.width = W;
        canvas.height = H;
        const context = canvas.getContext('2d')!;
        const video = canvas.captureStream(FPS);
        const sink = audio.createMediaStreamDestination();
        // A sound track only with a line to put on it: an empty one gives the
        // recorder nothing to keep step with, and it writes no frames at all
        const stream = new MediaStream([
            ...video.getVideoTracks(),
            ...(sound.value ? sink.stream.getAudioTracks() : []),
        ]);
        const recorder = new MediaRecorder(stream, { mimeType: 'video/webm' });
        const chunks: Blob[] = [];

        recorder.ondataavailable = (event) => chunks.push(event.data);
        const done = new Promise<void>(
            (resolve) => (recorder.onstop = () => resolve()),
        );

        // In pieces, so what is filmed is kept as it goes
        recorder.start(250);

        if (sound.value) {
            const voice = audio.createBufferSource();

            voice.buffer = sound.value;
            voice.connect(sink);
            voice.start();
        }

        // In the lab, filmed as it plays; the real export draws frame by frame
        const began = performance.now();

        while (performance.now() - began < duration.value * 1000) {
            at.value = (performance.now() - began) / 1000;
            await new Promise((resolve) => requestAnimationFrame(resolve));

            if (view === '3d' && renderer) {
                draw3d();
                context.drawImage(renderer.domElement, 0, 0, W, H);
            } else {
                await drawFrame(context);
            }
        }

        recorder.stop();
        await done;

        const link = document.createElement('a');

        link.href = URL.createObjectURL(
            new Blob(chunks, { type: 'video/webm' }),
        );
        link.download = view === '3d' ? 'animation-3d.webm' : 'animation.webm';
        link.click();
        // Let go of the file once the browser has taken it, not before
        setTimeout(() => URL.revokeObjectURL(link.href), 10000);
        toast.success(`${link.download} is downloaded.`);
    } catch (error) {
        toast.error((error as Error).message || 'The video couldn’t be made.');
    } finally {
        onion.value = wasOnion;
        exporting.value = false;
    }
};

const seconds = (when: number) => `${when.toFixed(2)} s`;
</script>

<template>
    <div class="grid min-w-0 gap-4" data-test="lab-animation">
        <p class="text-muted-foreground text-sm">
            Pose the person, key it in time, then play or film it. A first look,
            before it comes to boards; nothing here is kept.
        </p>

        <div
            class="grid min-w-0 gap-4 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)] lg:items-start"
        >
            <!-- The views, kept in sight while the controls beside them scroll -->
            <div class="grid min-w-0 gap-3 lg:sticky lg:top-2">
                <!-- 3D: the same joints on a lifelike person, or a drawn figure -->
                <figure
                    class="order-first grid content-start gap-1.5"
                    :class="big ? 'lg:col-span-2' : ''"
                >
                    <div class="relative">
                        <div
                            ref="stage"
                            class="overflow-hidden rounded-lg border shadow-sm"
                            data-test="lab-anim-3d"
                            :data-person="person ? 'ready' : 'loading'"
                        />
                        <video
                            v-show="acting"
                            ref="video"
                            muted
                            playsinline
                            class="absolute bottom-2 left-2 w-28 rounded-md border shadow-sm sm:w-40"
                            :class="mirror ? '-scale-x-100' : ''"
                            data-test="lab-anim-act-video"
                        />
                        <div
                            v-if="countdown > 0 || takingIt"
                            class="pointer-events-none absolute inset-0 grid place-items-center"
                        >
                            <span
                                v-if="countdown > 0"
                                class="text-6xl font-semibold text-white drop-shadow"
                                >{{ countdown }}</span
                            >
                            <span
                                v-else
                                class="absolute top-2 left-2 flex items-center gap-1.5 rounded-full bg-red-600 px-2 py-0.5 text-xs text-white"
                                >● Recording</span
                            >
                        </div>
                        <div
                            v-if="look === 'lifelike' && !person"
                            class="text-muted-foreground absolute inset-0 grid place-items-center text-xs"
                        >
                            <span class="flex items-center gap-1.5">
                                <LoaderCircle
                                    v-if="!personFailed"
                                    class="size-4 animate-spin"
                                />
                                {{
                                    personFailed
                                        ? 'The person couldn’t be loaded.'
                                        : 'Bringing the person in…'
                                }}
                            </span>
                        </div>
                        <div
                            class="absolute top-2 right-2 flex items-center gap-1.5"
                        >
                            <button
                                v-if="look === 'lifelike'"
                                type="button"
                                class="rounded-md border p-1 backdrop-blur"
                                :class="
                                    dragging
                                        ? 'bg-primary text-primary-foreground'
                                        : 'bg-background/80 text-muted-foreground'
                                "
                                aria-label="Drag hands and feet to pose"
                                :aria-pressed="dragging"
                                data-test="lab-anim-handles"
                                @click="dragging = !dragging"
                            >
                                <Hand class="size-3.5" />
                            </button>
                            <button
                                type="button"
                                class="bg-background/80 text-muted-foreground hover:text-foreground rounded-md border p-1 backdrop-blur"
                                :aria-label="big ? 'Smaller' : 'Bigger'"
                                data-test="lab-anim-bigger"
                                @click="big = !big"
                            >
                                <Minimize2 v-if="big" class="size-3.5" />
                                <Maximize2 v-else class="size-3.5" />
                            </button>
                            <div
                                class="bg-background/80 flex rounded-md border p-0.5 text-xs backdrop-blur"
                            >
                                <button
                                    v-for="one in [
                                        'lifelike',
                                        'drawn',
                                    ] as const"
                                    :key="one"
                                    type="button"
                                    class="rounded px-2 py-0.5 capitalize"
                                    :class="
                                        look === one
                                            ? 'bg-primary text-primary-foreground'
                                            : 'text-muted-foreground'
                                    "
                                    :data-test="`lab-anim-look-${one}`"
                                    @click="look = one"
                                >
                                    {{ one }}
                                </button>
                            </div>
                        </div>
                    </div>
                    <figcaption
                        class="text-muted-foreground flex items-center gap-1 text-xs"
                    >
                        Drag a hand or foot to pose it.
                        <Tip
                            text="The same keys turn a lifelike person’s bones, kept within a body’s real reach and out of its own body; its mouth takes shapes from the line. Made with MakeHuman (CC0) in Blender."
                        >
                            <Info class="size-3.5" />
                        </Tip>
                    </figcaption>
                </figure>
                <!-- 2D: cut-out parts turning at their joints, folded under the 3D -->
                <details
                    class="group rounded-lg border"
                    data-test="lab-anim-2d-fold"
                >
                    <summary
                        class="text-muted-foreground cursor-pointer px-3 py-2 text-xs select-none"
                    >
                        2D cut-out of the same keys
                    </summary>
                    <div class="px-2 pb-2">
                        <figure class="grid gap-1.5">
                            <div
                                class="overflow-hidden rounded-lg border shadow-sm"
                            >
                                <svg
                                    ref="svg"
                                    :viewBox="`0 0 ${W} ${H}`"
                                    class="block w-full"
                                    data-test="lab-anim-2d"
                                    xmlns="http://www.w3.org/2000/svg"
                                >
                                    <defs>
                                        <linearGradient
                                            id="anim-wall"
                                            x1="0"
                                            y1="0"
                                            x2="0"
                                            y2="1"
                                        >
                                            <stop
                                                offset="0"
                                                stop-color="#eef0f3"
                                            />
                                            <stop
                                                offset="1"
                                                stop-color="#dfe3e9"
                                            />
                                        </linearGradient>
                                    </defs>
                                    <rect
                                        :width="W"
                                        :height="H"
                                        fill="url(#anim-wall)"
                                    />

                                    <!-- Far: windows, moving a quarter as fast as the floor -->
                                    <g
                                        :transform="`translate(${-value('camera') * 0.25} 0)`"
                                    >
                                        <g
                                            v-for="n in 6"
                                            :key="n"
                                            :transform="`translate(${n * 150 - 260} 46)`"
                                        >
                                            <rect
                                                width="92"
                                                height="150"
                                                rx="3"
                                                fill="#d3dae3"
                                            />
                                            <rect
                                                x="6"
                                                y="6"
                                                width="80"
                                                height="138"
                                                rx="2"
                                                fill="#e9eef4"
                                            />
                                            <path
                                                d="M 46 6 V 144 M 6 75 H 86"
                                                stroke="#d3dae3"
                                                stroke-width="3"
                                            />
                                        </g>
                                    </g>

                                    <!-- Near: the floor, a desk and a plant, moving with the camera -->
                                    <g
                                        :transform="`translate(${-value('camera')} 0)`"
                                    >
                                        <rect
                                            x="-500"
                                            y="318"
                                            width="1640"
                                            height="60"
                                            fill="#c9cfd8"
                                        />
                                        <rect
                                            x="-500"
                                            y="318"
                                            width="1640"
                                            height="3"
                                            fill="#b9c0cb"
                                        />
                                        <g transform="translate(470 248)">
                                            <rect
                                                width="150"
                                                height="8"
                                                rx="2"
                                                fill="#8a6f5a"
                                            />
                                            <rect
                                                x="10"
                                                y="8"
                                                width="6"
                                                height="62"
                                                fill="#6f5a49"
                                            />
                                            <rect
                                                x="134"
                                                y="8"
                                                width="6"
                                                height="62"
                                                fill="#6f5a49"
                                            />
                                            <rect
                                                x="20"
                                                y="-34"
                                                width="54"
                                                height="34"
                                                rx="2"
                                                fill="#2b3240"
                                            />
                                            <rect
                                                x="42"
                                                y="0"
                                                width="10"
                                                height="4"
                                                fill="#2b3240"
                                            />
                                        </g>
                                        <g transform="translate(-190 250)">
                                            <path
                                                d="M 12 68 L 6 30 L 34 30 L 28 68 Z"
                                                fill="#7b8794"
                                            />
                                            <path
                                                d="M 20 30 C 0 0 -6 -20 4 -36 M 20 30 C 24 -6 34 -26 46 -34 M 20 30 C 14 4 22 -14 18 -44"
                                                stroke="#5f7a62"
                                                stroke-width="7"
                                                fill="none"
                                                stroke-linecap="round"
                                            />
                                        </g>

                                        <!-- A soft shadow under the feet -->
                                        <ellipse
                                            :cx="320 + value('x')"
                                            cy="318"
                                            rx="46"
                                            ry="5"
                                            fill="#1c212c"
                                            opacity="0.12"
                                        />

                                        <g
                                            v-for="(when, n) in [...ghosts, at]"
                                            :key="n"
                                            :opacity="when === at ? 1 : 0.2"
                                            :transform="`translate(${320 + value('x', when)} 0)`"
                                        >
                                            <!-- Legs: hip, then knee -->
                                            <g
                                                v-for="side in ['L', 'R']"
                                                :key="side"
                                                :transform="
                                                    turn(
                                                        -value(
                                                            `leg${side}`,
                                                            when,
                                                        ),
                                                        side === 'L' ? -9 : 9,
                                                        196,
                                                    )
                                                "
                                            >
                                                <path
                                                    :d="`M ${side === 'L' ? -19 : -1} 194 h 20 l -2 60 h -16 z`"
                                                    :fill="
                                                        side === 'L'
                                                            ? '#262d3d'
                                                            : TROUSERS
                                                    "
                                                />
                                                <g
                                                    :transform="
                                                        turn(
                                                            value(
                                                                `knee${side}`,
                                                                when,
                                                            ),
                                                            side === 'L'
                                                                ? -9
                                                                : 9,
                                                            252,
                                                        )
                                                    "
                                                >
                                                    <path
                                                        :d="`M ${side === 'L' ? -17 : 1} 250 h 16 l -1 58 h -14 z`"
                                                        :fill="
                                                            side === 'L'
                                                                ? '#262d3d'
                                                                : TROUSERS
                                                        "
                                                    />
                                                    <path
                                                        :d="`M ${side === 'L' ? -19 : -1} 306 h 18 q 14 0 14 9 v 3 h -32 z`"
                                                        :fill="SHOES"
                                                    />
                                                </g>
                                            </g>

                                            <!-- The body leans from the hips, taking all above with it -->
                                            <g
                                                :transform="
                                                    turn(
                                                        value('lean', when),
                                                        0,
                                                        196,
                                                    )
                                                "
                                            >
                                                <!-- Far arm, behind the body -->
                                                <g
                                                    :transform="
                                                        turn(
                                                            -value(
                                                                'armL',
                                                                when,
                                                            ),
                                                            -20,
                                                            120,
                                                        )
                                                    "
                                                >
                                                    <path
                                                        d="M -27 116 h 13 l -1 56 h -11 z"
                                                        :fill="JACKET_DARK"
                                                    />
                                                    <g
                                                        :transform="
                                                            turn(
                                                                -value(
                                                                    'elbowL',
                                                                    when,
                                                                ),
                                                                -20,
                                                                170,
                                                            )
                                                        "
                                                    >
                                                        <path
                                                            d="M -25 168 h 10 l -1 46 h -8 z"
                                                            :fill="JACKET_DARK"
                                                        />
                                                        <ellipse
                                                            cx="-20"
                                                            cy="219"
                                                            rx="6"
                                                            ry="8"
                                                            :fill="SKIN_DARK"
                                                        />
                                                    </g>
                                                </g>
                                                <!-- Jacket, shirt and collar -->
                                                <path
                                                    d="M -26 112 Q 0 104 26 112 L 24 198 Q 0 202 -24 198 Z"
                                                    :fill="JACKET"
                                                />
                                                <path
                                                    d="M -8 108 L 0 140 L 8 108 Z"
                                                    :fill="SHIRT"
                                                />
                                                <path
                                                    d="M 0 140 L 0 196"
                                                    stroke="#2f394d"
                                                    stroke-width="2"
                                                />
                                                <rect
                                                    x="-7"
                                                    y="96"
                                                    width="14"
                                                    height="14"
                                                    rx="4"
                                                    :fill="SKIN_DARK"
                                                />
                                                <!-- Near arm, in front -->
                                                <g
                                                    :transform="
                                                        turn(
                                                            -value(
                                                                'armR',
                                                                when,
                                                            ),
                                                            20,
                                                            120,
                                                        )
                                                    "
                                                >
                                                    <path
                                                        d="M 14 116 h 13 l -1 56 h -11 z"
                                                        :fill="JACKET"
                                                    />
                                                    <g
                                                        :transform="
                                                            turn(
                                                                -value(
                                                                    'elbowR',
                                                                    when,
                                                                ),
                                                                20,
                                                                170,
                                                            )
                                                        "
                                                    >
                                                        <path
                                                            d="M 15 168 h 10 l -1 46 h -8 z"
                                                            :fill="JACKET"
                                                        />
                                                        <ellipse
                                                            cx="20"
                                                            cy="219"
                                                            rx="6"
                                                            ry="8"
                                                            :fill="SKIN"
                                                        />
                                                    </g>
                                                </g>
                                                <!-- The head turns at the neck; its eyes and mouth are drawings swapped in -->
                                                <g
                                                    :transform="
                                                        turn(
                                                            value('head', when),
                                                            0,
                                                            100,
                                                        )
                                                    "
                                                >
                                                    <ellipse
                                                        cx="0"
                                                        cy="76"
                                                        rx="21"
                                                        ry="25"
                                                        :fill="SKIN"
                                                    />
                                                    <path
                                                        d="M -22 74 C -24 46 22 44 22 70 C 16 58 -2 56 -14 62 Z"
                                                        fill="#2a2522"
                                                    />
                                                    <path
                                                        d="M -13 70 h 8 M 5 70 h 8"
                                                        :stroke="INK"
                                                        stroke-width="1.6"
                                                        stroke-linecap="round"
                                                    />
                                                    <template
                                                        v-if="
                                                            value(
                                                                'eyes',
                                                                when,
                                                            ) >= 0.5
                                                        "
                                                    >
                                                        <circle
                                                            cx="-9"
                                                            cy="78"
                                                            r="2.2"
                                                            :fill="INK"
                                                        />
                                                        <circle
                                                            cx="9"
                                                            cy="78"
                                                            r="2.2"
                                                            :fill="INK"
                                                        />
                                                    </template>
                                                    <path
                                                        v-else
                                                        d="M -12 78 h 6 M 6 78 h 6"
                                                        :stroke="INK"
                                                        stroke-width="1.6"
                                                        stroke-linecap="round"
                                                    />
                                                    <path
                                                        d="M 0 80 l -2 7 h 3"
                                                        fill="none"
                                                        :stroke="SKIN_DARK"
                                                        stroke-width="1.4"
                                                        stroke-linecap="round"
                                                    />
                                                    <g
                                                        :data-mouth="
                                                            when === at
                                                                ? mouthOf(when)
                                                                : undefined
                                                        "
                                                    >
                                                        <path
                                                            v-if="
                                                                mouthOf(
                                                                    when,
                                                                ) === 'closed'
                                                            "
                                                            d="M -5 92 q 5 2 10 0"
                                                            fill="none"
                                                            stroke="#7a3b35"
                                                            stroke-width="1.6"
                                                            stroke-linecap="round"
                                                        />
                                                        <ellipse
                                                            v-else-if="
                                                                mouthOf(
                                                                    when,
                                                                ) === 'small'
                                                            "
                                                            cx="0"
                                                            cy="92.5"
                                                            rx="3.5"
                                                            ry="2"
                                                            fill="#6b2f2a"
                                                        />
                                                        <ellipse
                                                            v-else-if="
                                                                mouthOf(
                                                                    when,
                                                                ) === 'open'
                                                            "
                                                            cx="0"
                                                            cy="93"
                                                            rx="5"
                                                            ry="3.6"
                                                            fill="#6b2f2a"
                                                        />
                                                        <ellipse
                                                            v-else
                                                            cx="0"
                                                            cy="93.5"
                                                            rx="6.5"
                                                            ry="5"
                                                            fill="#6b2f2a"
                                                        />
                                                    </g>
                                                </g>
                                            </g>
                                        </g>
                                    </g>
                                </svg>
                            </div>
                            <figcaption class="text-muted-foreground text-xs">
                                2D cut-out: each part turns at its joint, taking
                                the parts below with it.
                            </figcaption>
                        </figure>
                    </div>
                </details>
            </div>

            <!-- The controls: posing, timing, then sound and video -->
            <div class="grid min-w-0 gap-3">
                <section
                    class="grid gap-3 rounded-lg border p-3"
                    data-test="lab-anim-section-pose"
                >
                    <h3 class="text-sm font-medium">Pose</h3>
                    <!-- Putting a hand somewhere on the body, keyed at the playhead -->
                    <div
                        class="flex flex-wrap items-center gap-2 text-xs"
                        data-test="lab-anim-reach"
                    >
                        <span class="text-muted-foreground">Put the</span>
                        <div class="flex rounded-md border p-0.5">
                            <button
                                v-for="side in ['L', 'R'] as const"
                                :key="side"
                                type="button"
                                class="rounded px-2 py-0.5"
                                :class="
                                    reachSide === side
                                        ? 'bg-primary text-primary-foreground'
                                        : 'text-muted-foreground'
                                "
                                :data-test="`lab-anim-reach-side-${side}`"
                                @click="reachSide = side"
                            >
                                {{ side === 'L' ? 'left' : 'right' }}
                            </button>
                        </div>
                        <span class="text-muted-foreground">hand on the</span>
                        <Button
                            v-for="place in PLACES"
                            :key="place.key"
                            size="sm"
                            variant="outline"
                            class="h-7 px-2 text-xs"
                            :disabled="!person"
                            :data-test="`lab-anim-reach-${place.key}`"
                            @click="putHand(place.key)"
                        >
                            {{ place.label }}
                        </Button>
                        <span class="text-muted-foreground"
                            >Or drag a hand or foot in the 3D view.</span
                        >
                    </div>

                    <div class="grid gap-3 border-t pt-3">
                        <label class="grid gap-1 text-xs font-medium">
                            <span>
                                {{ chosenJoint.label }}:
                                {{
                                    Math.round(
                                        shownValue(chosen, value(chosen)),
                                    )
                                }}
                                <span
                                    class="text-muted-foreground font-normal"
                                    data-test="lab-anim-joint-note"
                                    >{{
                                        keyHere
                                            ? `· its key at ${seconds(frameTime())}`
                                            : `· no key here: moving it makes one at ${seconds(frameTime())}`
                                    }}</span
                                >
                            </span>
                            <input
                                type="range"
                                :min="sliderRange[0]"
                                :max="sliderRange[1]"
                                :value="shownValue(chosen, value(chosen))"
                                data-test="lab-anim-joint"
                                @pointerdown="gesture++"
                                @keydown="gesture++"
                                @input="
                                    setJoint(
                                        storedValue(
                                            chosen,
                                            Number(
                                                (
                                                    $event.target as HTMLInputElement
                                                ).value,
                                            ),
                                        ),
                                    )
                                "
                            />
                        </label>
                        <LabKeyEasing
                            class="border-t pt-3"
                            :tracks="tracks"
                            :chosen="chosenKey"
                            @ease="
                                (change) =>
                                    (tracks = withEase(
                                        tracks,
                                        change.track,
                                        change.at,
                                        change.ease,
                                    ))
                            "
                        />
                        <div class="flex flex-wrap items-end gap-1.5">
                            <span
                                class="text-muted-foreground flex w-full items-center gap-1.5 text-xs"
                            >
                                Key a pose for
                                <select
                                    v-model="poseScope"
                                    class="bg-background rounded border px-1 py-0.5"
                                    data-test="lab-anim-pose-scope"
                                >
                                    <option value="body">the whole body</option>
                                    <option value="arms">just the arms</option>
                                    <option value="legs">just the legs</option>
                                </select>
                            </span>
                            <Button
                                v-for="(_, name) in POSES"
                                :key="name"
                                size="sm"
                                variant="outline"
                                :data-test="`lab-anim-pose-${name}`"
                                @click="keyPose(name)"
                            >
                                {{ name }}
                            </Button>
                        </div>
                    </div>

                    <LabAnimationWalk
                        :at="at"
                        :x="value('x')"
                        :length="duration"
                        :fps="FPS"
                        @walk="(walk) => addWalk(walk)"
                    />
                    <LabAnimationControls
                        v-model:rules="rules"
                        v-model:limits="limits"
                    />
                </section>
                <section
                    class="grid gap-3 rounded-lg border p-3"
                    data-test="lab-anim-section-timing"
                >
                    <h3 class="text-sm font-medium">Timing</h3>
                    <div class="flex flex-wrap items-center gap-2">
                        <Button
                            size="sm"
                            data-test="lab-anim-play"
                            @click="play"
                        >
                            <Pause v-if="playing" />
                            <Play v-else />
                            {{ playing ? 'Pause' : 'Play' }}
                        </Button>
                        <span
                            class="w-20 text-sm font-medium tabular-nums"
                            data-test="lab-anim-clock"
                            >{{ seconds(at) }}</span
                        >
                        <Button
                            size="icon"
                            variant="ghost"
                            class="size-8"
                            aria-label="Undo"
                            :disabled="!edits.canUndo.value"
                            data-test="lab-anim-undo"
                            @click="edits.undo()"
                        >
                            <Undo2 />
                        </Button>
                        <Button
                            size="icon"
                            variant="ghost"
                            class="size-8"
                            aria-label="Redo"
                            :disabled="!edits.canRedo.value"
                            data-test="lab-anim-redo"
                            @click="edits.redo()"
                        >
                            <Redo2 />
                        </Button>
                        <label class="ml-auto flex items-center gap-2 text-xs">
                            <Switch
                                v-model="onion"
                                data-test="lab-anim-onion"
                            />
                            Onion skin
                        </label>
                    </div>

                    <div
                        class="flex flex-wrap items-center gap-1.5 text-xs"
                        data-test="lab-anim-parts"
                    >
                        <span class="text-muted-foreground">Showing</span>
                        <button
                            v-for="one in [
                                { key: 'all', label: 'Everything' },
                                ...PARTS,
                            ]"
                            :key="one.key"
                            type="button"
                            class="rounded-full border px-2 py-0.5"
                            :class="
                                part === one.key
                                    ? 'bg-primary text-primary-foreground border-transparent'
                                    : 'text-muted-foreground hover:bg-muted/60'
                            "
                            :data-test="`lab-anim-part-${one.key}`"
                            @click="pickPart(one.key as Part | 'all')"
                        >
                            {{ one.label }}
                        </button>
                        <span class="text-muted-foreground"
                            >· or click the person</span
                        >
                    </div>
                    <input
                        v-model.number="at"
                        type="range"
                        min="0"
                        :max="duration"
                        :step="1 / FPS"
                        class="w-full"
                        aria-label="Playhead"
                        data-test="lab-anim-time"
                        @input="playing = false"
                    />

                    <!-- Each joint's keys: chosen, dragged in time, deleted;
                         zoom and the length are on it too -->
                    <LabTimeline
                        :tracks="timelineTracks"
                        :time="at"
                        :length="duration"
                        :chosen="chosenKey"
                        :labels="TRACK_LABELS"
                        :groups="TRACK_GROUPS"
                        @update:length="(seconds) => (duration = seconds)"
                        @choose="
                            (key) => {
                                chosen = key.track as Joint;
                                at = key.at;
                            }
                        "
                        @move="
                            (change) =>
                                (tracks = movedKey(
                                    tracks,
                                    change.track,
                                    change.from,
                                    change.to,
                                    duration,
                                ))
                        "
                        @delete="
                            (key) =>
                                (tracks = withoutKey(tracks, key.track, key.at))
                        "
                        @seek="
                            (time) => {
                                playing = false;
                                at = time;
                            }
                        "
                        @toggle-play="play"
                        @track="(key) => (chosen = key as Joint)"
                    />
                </section>
                <section
                    class="grid gap-3 rounded-lg border p-3"
                    data-test="lab-anim-section-sound"
                >
                    <h3 class="text-sm font-medium">Sound and video</h3>
                    <!-- Acting it out: the camera reads your body and face -->
                    <div
                        class="flex flex-wrap items-center gap-2"
                        data-test="lab-anim-act-row"
                    >
                        <Button
                            v-if="!acting"
                            size="sm"
                            variant="outline"
                            :disabled="!person"
                            data-test="lab-anim-act"
                            @click="act"
                        >
                            <Video /> Act it out
                        </Button>
                        <template v-else>
                            <Button
                                size="sm"
                                :disabled="countdown > 0 || takingIt"
                                data-test="lab-anim-act-record"
                                @click="takeIt"
                            >
                                <span class="size-2 rounded-full bg-red-500" />
                                {{
                                    takingIt
                                        ? 'Recording…'
                                        : countdown > 0
                                          ? `In ${countdown}…`
                                          : 'Record 4 s'
                                }}
                            </Button>
                            <Button
                                size="sm"
                                variant="outline"
                                data-test="lab-anim-act-stop"
                                @click="stopActing"
                            >
                                <VideoOff /> Stop
                            </Button>
                            <label class="flex items-center gap-2 text-xs">
                                <Switch
                                    v-model="mirror"
                                    data-test="lab-anim-act-mirror"
                                />
                                Like a mirror
                            </label>
                        </template>
                        <span
                            class="text-muted-foreground text-xs"
                            data-test="lab-anim-act-note"
                            >{{
                                actNote ||
                                'The person copies your body and face from the camera; a take becomes keys you can still change.'
                            }}</span
                        >
                    </div>

                    <div
                        class="flex flex-wrap items-center gap-2 border-t pt-3"
                    >
                        <Button
                            size="sm"
                            variant="outline"
                            :disabled="listening"
                            data-test="lab-anim-record"
                            @click="record"
                        >
                            <LoaderCircle
                                v-if="listening"
                                class="animate-spin"
                            />
                            <Mic v-else />
                            {{
                                listening
                                    ? 'Listening for 4 s…'
                                    : 'Record a line'
                            }}
                        </Button>
                        <Button
                            size="sm"
                            variant="outline"
                            data-test="lab-anim-sample"
                            @click="sample"
                        >
                            <Sparkles /> Use a sample line
                        </Button>
                        <span class="text-muted-foreground text-xs">
                            The mouth is keyed from how loud the line is, frame
                            by frame.
                        </span>
                        <Button
                            size="sm"
                            class="ml-auto"
                            :disabled="exporting"
                            data-test="lab-anim-export"
                            @click="makeVideo('2d')"
                        >
                            <LoaderCircle
                                v-if="exporting"
                                class="animate-spin"
                            />
                            <Download v-else />
                            Make a video
                        </Button>
                        <Button
                            size="sm"
                            variant="outline"
                            :disabled="exporting"
                            data-test="lab-anim-export-3d"
                            @click="makeVideo('3d')"
                        >
                            <Download /> Video of 3D
                        </Button>
                    </div>
                </section>
            </div>
        </div>
    </div>
</template>
