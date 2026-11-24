import { keyed, keyedPose } from '@/features/animation/timeline';
import type { Tracks } from '@/features/animation/timeline';
import { walkKeys } from '@/features/animation/gait';

// The Lab's animated character (LabAnimation): its joints and what each can
// do, the poses it is keyed into, the animation it starts with, and the
// colours it is drawn in.

// Joints, in degrees, each within what a body can do (REACH in person.ts);
// "x" walks it along, "camera" pans the scene
export const JOINTS = [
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

export type Joint = (typeof JOINTS)[number]['key'];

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
export const POSES: Record<string, Partial<Record<Joint, number>>> = {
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

export const start = (): Tracks => {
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

// The 2D scene's size, and the colours both figures are drawn in
export const W = 640;
export const H = 360;
export const INK = '#273043';
export const SKIN = '#d7a98c';
export const SKIN_DARK = '#c08f72';
export const SHIRT = '#eef1f5';
export const JACKET = '#3d4a63';
export const JACKET_DARK = '#323d53';
export const TROUSERS = '#2c3446';
export const SHOES = '#1c212c';
