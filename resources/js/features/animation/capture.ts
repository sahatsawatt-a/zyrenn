import type { Keyframe } from './timeline';
import { REACH } from './person';

// Acting it out (#141): a person in front of the camera, read by MediaPipe's
// pose and face models, turned into the timeline's joints -- the same ones a
// key sets, kept within what a body can do -- and a recording thinned into
// keys a person can still edit. Nothing here touches the camera or a model,
// so it can be tried with points made up.

/** A point as MediaPipe gives it; world points are metres about the hips. */
export interface Landmark {
    x: number;
    y: number;
    z: number;
    visibility?: number;
}

type Vec = [number, number, number];

// MediaPipe's pose points by number
const P = {
    nose: 0,
    earL: 7,
    earR: 8,
    shoulderL: 11,
    shoulderR: 12,
    elbowL: 13,
    elbowR: 14,
    wristL: 15,
    wristR: 16,
    hipL: 23,
    hipR: 24,
    kneeL: 25,
    kneeR: 26,
    ankleL: 27,
    ankleR: 28,
} as const;

/** How far out the person's arms hang when keyed 0 (OUT in person.ts). */
export const HANG = 7;
const SEEN = 0.5;
const DEG = 180 / Math.PI;

const sub = (a: Vec, b: Vec): Vec => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const add = (a: Vec, b: Vec): Vec => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const scale = (a: Vec, k: number): Vec => [a[0] * k, a[1] * k, a[2] * k];
const dot = (a: Vec, b: Vec) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: Vec, b: Vec): Vec => [
    a[1] * b[2] - a[2] * b[1],
    a[2] * b[0] - a[0] * b[2],
    a[0] * b[1] - a[1] * b[0],
];
const unit = (a: Vec): Vec => scale(a, 1 / (Math.hypot(...a) || 1));
const angle = (a: Vec, b: Vec) =>
    Math.acos(Math.max(-1, Math.min(1, dot(unit(a), unit(b))))) * DEG;
const clamp = (value: number, [low, high]: readonly [number, number]) =>
    Math.min(high, Math.max(low, value));
// (+ 0 so a -0 reads as 0)
const round = (value: number) => Math.round(value * 10) / 10 + 0;

/**
 * MediaPipe's world points (x to the picture's right, y down, z away from
 * the camera) in the scene's terms: x to the person's left as they face the
 * camera, y up, z toward the camera.
 */
const scene = (point: Landmark): Vec => [point.x, -point.y, -point.z];

/**
 * An arm's angles from its upper arm and forearm, in the body's own frame
 * (x out to that arm's side, y up, z forward): forward swing, out to the
 * side, the elbow's bend, and the turn about the upper arm.
 */
export const armAngles = (upper: Vec, fore: Vec) => {
    const a = unit(upper);
    const out = Math.asin(Math.max(-1, Math.min(1, a[0]))) * DEG;
    const forward = Math.atan2(a[2], -a[1]) * DEG;
    const elbow = angle(upper, fore);
    // The way the elbow would bend the forearm untwisted, and the way it does
    const f = forward / DEG;
    const plain: Vec = [0, Math.sin(f), Math.cos(f)];
    const bent = sub(unit(fore), scale(a, dot(unit(fore), a)));
    const twist =
        elbow > 25
            ? Math.atan2(
                  dot(cross(plain, unit(bent)), a),
                  dot(plain, unit(bent)),
              ) * DEG
            : 0;

    return { forward, out, elbow, twist: -twist };
};

/** The arm as those angles draw it: an upper arm and a forearm, each a unit long. */
export const armFrom = (
    forward: number,
    out: number,
    elbow: number,
    twist = 0,
): { upper: Vec; fore: Vec } => {
    const [f, o, e, t] = [forward, out, elbow, -twist].map((one) => one / DEG);
    const upper: Vec = [
        Math.sin(o),
        -Math.cos(o) * Math.cos(f),
        Math.cos(o) * Math.sin(f),
    ];
    const plain: Vec = [0, Math.sin(f), Math.cos(f)];
    // Turned about the upper arm by the twist (Rodrigues)
    const bend = add(
        scale(plain, Math.cos(t)),
        scale(cross(upper, plain), Math.sin(t)),
    );

    return {
        upper,
        fore: add(scale(upper, Math.cos(e)), scale(bend, Math.sin(e))),
    };
};

/** A leg's angles in the body's frame: the hip's swing forward and the knee's bend. */
export const legAngles = (thigh: Vec, shin: Vec) => ({
    hip: Math.atan2(thigh[2], -thigh[1]) * DEG,
    knee: angle(thigh, shin),
});

export interface Read {
    /** Joints keyed as the timeline keys them, only for what was seen. */
    joints: Record<string, number>;
    /** Which parts were seen well enough to use. */
    seen: { arms: boolean; legs: boolean };
}

/**
 * A body's joints from MediaPipe's world points (and, for where it stands,
 * its picture points). Mirrored, the person's left drives the figure's right,
 * as a mirror would show it.
 */
export const fromPose = (
    world: Landmark[],
    picture: Landmark[] | null,
    mirror = true,
): Read => {
    const at = (i: number) => scene(world[i]);
    const seen = (...points: number[]) =>
        points.every((i) => (world[i]?.visibility ?? 1) >= SEEN);
    const hips = scale(add(at(P.hipL), at(P.hipR)), 0.5);
    const shoulders = scale(add(at(P.shoulderL), at(P.shoulderR)), 0.5);
    const up = unit(sub(shoulders, hips));
    const across = sub(at(P.shoulderL), at(P.shoulderR));
    const left = unit(sub(across, scale(up, dot(across, up))));
    const forward = cross(left, up);
    // A direction in the body's frame: x to its left, y up, z forward
    const body = (v: Vec): Vec => [dot(v, left), dot(v, up), dot(v, forward)];

    const joints: Record<string, number> = {};
    const arms = seen(
        P.shoulderL,
        P.elbowL,
        P.wristL,
        P.shoulderR,
        P.elbowR,
        P.wristR,
    );
    const legs = seen(P.hipL, P.kneeL, P.ankleL, P.hipR, P.kneeR, P.ankleR);

    // Leaning to its own left is positive, as the timeline keys a lean
    joints.lean = round(
        Math.atan2(dot(up, [1, 0, 0]), dot(up, [0, 1, 0])) * DEG,
    );
    const ears = body(sub(at(P.earL), at(P.earR)));

    joints.head = round(
        -Math.atan2(ears[1], Math.hypot(ears[0], ears[2])) * DEG,
    );
    joints.turn = round(Math.atan2(forward[0], forward[2]) * DEG);

    if (arms) {
        for (const [side, sign] of [
            ['L', 1],
            ['R', -1],
        ] as const) {
            const [shoulder, elbow, wrist] =
                side === 'L'
                    ? [P.shoulderL, P.elbowL, P.wristL]
                    : [P.shoulderR, P.elbowR, P.wristR];
            // That arm's own side is x: the right arm's frame is the left's, turned round
            const own = (v: Vec): Vec => {
                const b = body(v);

                return [sign * b[0], b[1], b[2]];
            };
            const angles = armAngles(
                own(sub(at(elbow), at(shoulder))),
                own(sub(at(wrist), at(elbow))),
            );

            // The left keyed mirrored, as the drawn figure keys it
            joints[`arm${side}`] = round(sign * -angles.forward);
            joints[`elbow${side}`] = round(sign * -angles.elbow);
            joints[`out${side}`] = round(angles.out - HANG);
            joints[`twist${side}`] = round(angles.twist);
        }
    }

    if (legs) {
        for (const side of ['L', 'R'] as const) {
            const [hip, knee, ankle] =
                side === 'L'
                    ? [P.hipL, P.kneeL, P.ankleL]
                    : [P.hipR, P.kneeR, P.ankleR];
            const angles = legAngles(
                body(sub(at(knee), at(hip))),
                body(sub(at(ankle), at(knee))),
            );

            joints[`leg${side}`] = round(angles.hip);
            joints[`knee${side}`] = round(angles.knee);
        }
    }

    // Where it stands across the picture
    if (picture) {
        const middle = (picture[P.hipL].x + picture[P.hipR].x) / 2;

        joints.x = round((middle - 0.5) * 320);
    }

    // Kept within what a body can do
    for (const [key, range] of Object.entries(REACH)) {
        if (key in joints) {
            joints[key] = clamp(joints[key], range);
        }
    }

    return {
        joints: mirror ? mirrored(joints) : joints,
        seen: { arms, legs },
    };
};

/** A pose seen in a mirror: left for right, and a lean or turn the other way. */
export const mirrored = (joints: Record<string, number>) => {
    const out: Record<string, number> = {};

    for (const [key, value] of Object.entries(joints)) {
        const other = key.endsWith('L')
            ? `${key.slice(0, -1)}R`
            : key.endsWith('R')
              ? `${key.slice(0, -1)}L`
              : key;
        // Arms and elbows are keyed mirrored left to right already
        const flips = /^(arm|elbow)/.test(key)
            ? -1
            : ['lean', 'head', 'turn', 'x'].includes(key)
              ? -1
              : 1;

        out[other] = round(value * flips) + 0;
    }

    return out;
};

/** The face's shapes MediaPipe reads (0 to 1), as the person's face uses them. */
export const fromFace = (shapes: { categoryName: string; score: number }[]) => {
    const score = (name: string) =>
        shapes.find((one) => one.categoryName === name)?.score ?? 0;
    const two = (name: string) =>
        (score(`${name}Left`) + score(`${name}Right`)) / 2;

    return {
        jaw: round(score('jawOpen') * 100) / 100,
        smile: round(two('mouthSmile') * 100) / 100,
        // Eyes open is 1, as the timeline keys them
        eyes: round((1 - two('eyeBlink')) * 100) / 100,
        brows: round(score('browInnerUp') * 100) / 100,
    };
};

/**
 * A recording thinned to the keys that matter: no point further than
 * `within` from the straight line between the keys either side of it
 * (Ramer-Douglas-Peucker), so the timeline stays editable.
 */
export const thinned = (
    samples: { at: number; value: number }[],
    within: number,
): Keyframe[] => {
    if (samples.length <= 2) {
        return samples.map(({ at, value }) => ({ at, value, ease: 'linear' }));
    }

    const keep = new Set([0, samples.length - 1]);
    const split = (from: number, to: number) => {
        let far = -1;
        let most = within;

        for (let i = from + 1; i < to; i++) {
            const span = samples[to].at - samples[from].at || 1;
            const line =
                samples[from].value +
                ((samples[to].value - samples[from].value) *
                    (samples[i].at - samples[from].at)) /
                    span;
            const off = Math.abs(samples[i].value - line);

            if (off > most) {
                most = off;
                far = i;
            }
        }

        if (far >= 0) {
            keep.add(far);
            split(from, far);
            split(far, to);
        }
    };

    split(0, samples.length - 1);

    return [...keep]
        .sort((a, b) => a - b)
        .map((i) => ({
            at: Math.round(samples[i].at * 1000) / 1000,
            value: samples[i].value,
            ease: 'linear' as const,
        }));
};
