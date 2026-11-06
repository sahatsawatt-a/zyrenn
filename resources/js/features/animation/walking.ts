import { thinned } from './capture';
import { GAIT } from './gaitData';
import type { GaitTable } from './gaitData';
import {
    GROUND,
    RIG,
    BALL,
    TOES,
    hipJoint,
    legAt,
    pelvisTurn,
    reachLeg,
    rolled,
    shaped,
} from './legs';
import type { Leg, Side, Vec } from './legs';
import { REACH } from './person';
import type { Keyframe, Tracks } from './timeline';

// A walk built from measured walking (#141): where each foot is put and how
// it rolls heel to toe, the hips' path (their rise and fall, and their speed
// through the stride) and the pelvis's tilt, drop and turn, all from gait-lab
// data (gaitData.ts: Fukuchi, Fukuchi & Duarte 2018, CC BY 4.0). The legs are
// then worked out to reach the feet (legs.ts), so a foot on the ground stays
// where it is because it was put there, not because its angles agree.

/** The timeline's "x" in the scene is metres times this. */
export const X_PER_METRE = 120;
/** Steps a minute a walk takes unless told: an easy pace. */
export const PACE = 114;
/** The paces a walk can take, steps a minute (the data's slow to fast). */
export const PACES = { slowest: 90, fastest: 130 } as const;
/** How high the person's hips are standing, metres (the hip joints). */
const HIP = RIG.thigh[1];

/**
 * Which turns of the pelvis a walk keys: tipped (hipsTilt), dropped
 * (hipsDrop), turned (hipsTurn). Off, it stays level and square.
 */
export const PELVIS = { tilt: true, drop: true, turn: true };

const SIDES = ['L', 'R'] as const;
/** Every point of a sole, by its index in SOLE. */
const POINTS = Array.from({ length: BALL }, (_, i) => i);
const keep = (value: number, [low, high]: readonly [number, number]) =>
    Math.min(high, Math.max(low, value));
const DEG = Math.PI / 180;

const smoothstep = (t: number) => {
    const k = Math.min(1, Math.max(0, t));

    return k * k * (3 - 2 * k);
};

/**
 * A curve's value at a point of the stride (% of it), joined smoothly
 * (Catmull-Rom) through its points every 2 %. Round the end, unless it is a
 * place along the way, which carries on past it.
 */
export const curveAt = (values: number[], percent: number, round = true) => {
    const n = values.length - 1;
    const x = round
        ? ((((percent % 100) + 100) % 100) / 100) * n
        : (Math.min(100, Math.max(0, percent)) / 100) * n;
    const i = Math.min(n - 1, Math.floor(x));
    const t = x - i;
    const value = (k: number) =>
        round
            ? values[((k % n) + n) % n]
            : k < 0
              ? 2 * values[0] - values[1]
              : k > n
                ? 2 * values[n] - values[n - 1]
                : values[k];
    const [p0, p1, p2, p3] = [
        value(i - 1),
        value(i),
        value(i + 1),
        value(i + 2),
    ];

    return (
        p1 +
        0.5 *
            t *
            (p2 -
                p0 +
                t *
                    (2 * p0 -
                        5 * p1 +
                        4 * p2 -
                        p3 +
                        t * (3 * (p1 - p2) + p3 - p0)))
    );
};

type Curves = Pick<
    GaitTable,
    | 'hipsAhead'
    | 'hipsUp'
    | 'ankleAhead'
    | 'ankleUp'
    | 'pitch'
    | 'footOut'
    | 'tilt'
    | 'drop'
    | 'turn'
    | 'thigh'
>;
const CURVES: (keyof Curves)[] = [
    'hipsAhead',
    'hipsUp',
    'ankleAhead',
    'ankleUp',
    'pitch',
    'footOut',
    'tilt',
    'drop',
    'turn',
    'thigh',
];

/**
 * The data at a pace (steps a minute): each number and curve taken between
 * the two measured speeds either side of it by cadence, and on in the same
 * way a little past the slowest and fastest.
 */
export const tableAt = (pace: number): GaitTable => {
    const [a, b] =
        pace <= GAIT.easy.cadence
            ? [GAIT.slow, GAIT.easy]
            : [GAIT.easy, GAIT.fast];
    const k = (pace - a.cadence) / (b.cadence - a.cadence);
    const mix = (x: number, y: number) => x + (y - x) * k;

    return {
        people: Math.min(a.people, b.people),
        strides: a.strides + b.strides,
        cadence: pace,
        stride: mix(a.stride, b.stride),
        events: {
            otherOff: mix(a.events.otherOff, b.events.otherOff),
            otherOn: mix(a.events.otherOn, b.events.otherOn),
            off: mix(a.events.off, b.events.off),
        },
        ...(Object.fromEntries(
            CURVES.map((name) => [
                name,
                a[name].map((value, i) => mix(value, b[name][i])),
            ]),
        ) as Curves),
    };
};

/** How fast a walk goes once into its stride at a pace (steps a minute), in m/s. */
export const speedAt = (pace: number) =>
    (tableAt(pace).stride * HIP * pace) / 120;

export interface Walk {
    /** When it sets off and stops, in seconds. */
    from: number;
    to: number;
    /** Where it sets off from, in the timeline's x. */
    x: number;
    /** The way it goes along x: 1 to the right of the picture, -1 to the left. */
    toward?: 1 | -1;
    /** Steps a minute, PACES.slowest to PACES.fastest; the stride lengthens with it. */
    pace?: number;
    /** How much the arms swing, 0 (hanging still) to 1 (as people do). */
    arms?: number;
    /** Seconds to get into its stride from standing, and out of it to standing again. */
    ease?: number;
    /** Key "turn" too, at its start and end, so it faces the way it goes. */
    face?: boolean;
    fps?: number;
}

/** A foot at a moment: where its ankle is from the root's start, how it is tilted, and whether it's down. */
interface Foot {
    ankle: Vec;
    pitch: number;
    /** The toes bent up, degrees. */
    toes: number;
    /** The point it rests on (SOLE's index, or BALL when rolling over its toes), when it is down. */
    on: number | null;
    /** Where that point is, when it is down. */
    anchor: Vec | null;
    /** How far through its swing it is (0 to 1), when it is off the ground. */
    swing?: number;
}

export interface Frame {
    joints: Record<string, number>;
    /** How far along the hips have come, metres, and the root's height from standing. */
    along: number;
    up: number;
    feet: Record<Side, { on: number | null }>;
}

const STILL = { armL: -4, elbowL: -12, armR: 4, elbowR: 12 };

// How high a last step lifts its foot to stand, in metres, and the most time
// left at the end of an eased walk for its feet to step in beside each other
const LIFT = 0.04;
const SETTLE = 0.35;
// The least a swinging foot clears the ground by, mid-swing, in metres
const CLEAR = 0.012;
// The most the toes tip on their own sole as they push off, degrees: past it
// they would roll onto the shoe's round tip
const TIP = 25;

/**
 * A walk frame by frame (`fps` a second): the joints keyed for both legs, the
 * arms and the pelvis, how far along the hips are and how high, and which
 * point of each foot is on the ground.
 */
export const walkFrames = ({
    from,
    to,
    pace = PACE,
    arms = 1,
    ease = 0.5,
    fps = 24,
}: Walk) => {
    const frames = Math.max(1, Math.round((to - from) * fps));
    const length = frames / fps;
    const steps = Math.min(PACES.fastest, Math.max(PACES.slowest, pace));
    const table = tableAt(steps);
    const stride = table.stride * HIP;
    const rate = steps / 120;
    const swing = Math.min(1, Math.max(0, arms));
    // Easing out, the stride has shrunk to nothing by `stops`, leaving the
    // last moments for a foot to step in beside the other, the hips still
    const settling = ease > 0 ? Math.min(SETTLE, length / 4) : 0;
    const stops = length - settling;
    const easing = Math.min(Math.max(0, ease), stops / 2);
    const off = table.events.off;
    const amount = (t: number) =>
        easing > 0
            ? Math.min(smoothstep(t / easing), smoothstep((stops - t) / easing))
            : 1;
    // Each foot's own point of its stride: the left strikes at 0, the right half a stride on
    const own = (side: Side, t: number) =>
        t * rate * 100 + (side === 'L' ? 0 : 50);
    const at = (name: keyof Curves, percent: number, round = true) =>
        curveAt(table[name], percent, round);

    // The hips along the way: the stride's even progress and the data's
    // speeding up and slowing down through it, as much as `amount` says
    const progress = (t: number) => {
        const p = own('R', t);

        return p / 100 + at('hipsAhead', p);
    };
    const DT = 1 / 1200;
    const count = Math.ceil(length / DT) + 1;
    const way = new Float64Array(count);

    for (let i = 1; i < count; i++) {
        const [t0, t1] = [(i - 1) * DT, i * DT];

        way[i] =
            way[i - 1] +
            amount((t0 + t1) / 2) * stride * (progress(t1) - progress(t0));
    }

    const hipsAt = (t: number) => {
        if (t <= 0) {
            return amount(0) * stride * (progress(t) - progress(0));
        }

        if (t >= (count - 1) * DT) {
            const end = (count - 1) * DT;

            return (
                way[count - 1] +
                amount(length) * stride * (progress(t) - progress(end))
            );
        }

        const i = Math.floor(t / DT);
        const k = t / DT - i;

        return way[i] + (way[i + 1] - way[i]) * k;
    };

    // Where each foot is put: its ankle as far ahead of the hips at the heel
    // strike as the data's, the heel down at the data's tilt, and out to its
    // side; where it then stands flat follows from how its sole rolls
    const strikeAhead = at('ankleAhead', 0, false) - at('hipsAhead', 0);
    const outStance =
        Array.from({ length: 11 }, (_, i) =>
            at('footOut', (off * i) / 10),
        ).reduce((sum, one) => sum + one, 0) / 11;
    const strikeAt = (side: Side, cycle: number) =>
        (100 * cycle - own(side, 0)) / (rate * 100);

    // The foot's tilt standing on it, the data's: heel down, flat, heel up.
    // With the heel up it turns at the ball, the toes bent as far as keeps
    // the ankle as high as the data's (the person's foot is short for its
    // legs: flat toes would leave the ankle low and the hip stretched back),
    // the toes rolling on toward their tips for the rest
    const flatUp =
        (at('ankleUp', 20) + at('ankleUp', 30) + at('ankleUp', 40)) / 3;
    const stancePose = (percent: number, a: number) => {
        const pitch = a * at('pitch', percent);
        let bend = Math.max(0, pitch);

        if (pitch > 0) {
            const rise = a * HIP * (at('ankleUp', percent) - flatUp);

            if (rolled(pitch, bend).ankle[1] < rise) {
                // (not onto the shoe's round tip, which would sweep across
                // the ground faster than frames can follow)
                let [low, high] = [Math.max(0, pitch - TIP), bend];

                for (let i = 0; i < 30; i++) {
                    const mid = (low + high) / 2;

                    [low, high] =
                        rolled(pitch, mid).ankle[1] < rise
                            ? [low, mid]
                            : [mid, high];
                }

                bend = low;
            }
        }

        return { pitch, roll: rolled(pitch, bend) };
    };

    // Where each foot is put: its ankle as far ahead of the hips (the hip
    // joints, as the data measured them) at the heel strike as the data's
    const places = new Map<string, { forward: number; across: number }>();
    const placed = (side: Side, cycle: number) => {
        const key = `${side}${cycle}`;
        const known = places.get(key);

        if (known) {
            return known;
        }

        const t = strikeAt(side, cycle);
        const a = amount(t);
        const sign = side === 'L' ? 1 : -1;
        const place = {
            forward:
                hipsAt(t) +
                RIG.thigh[2] +
                a * stride * strikeAhead +
                (1 - a) * (RIG.foot[2] - RIG.thigh[2]) -
                stancePose(0, a).roll.ankle[0],
            across: sign * ((1 - a) * RIG.foot[0] + a * outStance * HIP),
        };

        places.set(key, place);

        return place;
    };

    const standing = (side: Side, cycle: number, t: number): Foot => {
        const place = placed(side, cycle);
        const percent = Math.max(0, own(side, t) - 100 * cycle);
        const { pitch, roll } = stancePose(percent, amount(t));

        return {
            ankle: [
                place.across,
                RIG.foot[1] + roll.ankle[1],
                place.forward + roll.ankle[0],
            ],
            pitch,
            toes: roll.toes,
            on: roll.on,
            anchor: [
                place.across,
                GROUND + roll.height,
                place.forward + roll.point,
            ],
        };
    };
    // Below the ankle the sole reaches this far, tilted so, the toes bent so
    const depth = (pitch: number, toes = 0) =>
        Math.max(
            ...Array.from({ length: BALL }, (_, i) => {
                const [f, u] = shaped(i, toes);

                return f * Math.sin(pitch * DEG) - u * Math.cos(pitch * DEG);
            }),
        );
    const footAt = (side: Side, t: number): Foot => {
        const p = own(side, t);
        const cycle = Math.floor(p / 100);
        const percent = p - 100 * cycle;

        if (percent < off) {
            return standing(side, cycle, t);
        }

        // Swinging: from where it left the ground to where it lands, along
        // the data's path, its ends set right
        const left = strikeAt(side, cycle) + off / (rate * 100);
        const lands = strikeAt(side, cycle + 1);
        const start = standing(side, cycle, left);
        const end = standing(side, cycle + 1, lands);
        // A foot that steps lifts as much as its step needs, however small
        // the stride still is (setting off and stopping)
        const step = Math.abs(end.ankle[2] - start.ankle[2]) / stride;
        const [a0, a1, a] = [amount(left), amount(lands), amount(t)].map((k) =>
            Math.max(k, Math.min(1, step)),
        );
        const ahead = (q: number) => at('ankleAhead', q, false);
        const s = (ahead(percent) - ahead(off)) / (ahead(100) - ahead(off));
        const w = (percent - off) / (100 - off);
        const lift = (q: number, k: number) => k * HIP * at('ankleUp', q);
        let up =
            RIG.foot[1] +
            lift(percent, a) +
            (start.ankle[1] - RIG.foot[1] - lift(off, a0)) * (1 - w) +
            (end.ankle[1] - RIG.foot[1] - lift(100, a1)) * w;
        const pitch =
            a * at('pitch', percent) +
            (start.pitch - a0 * at('pitch', off)) * (1 - smoothstep(w / 0.4)) +
            (end.pitch - a1 * at('pitch', 100)) * smoothstep((w - 0.6) / 0.4);
        // The toes straighten again as the foot leaves the ground
        const toes = start.toes * (1 - smoothstep(w / 0.3));

        // Never into the ground, and clear of it while swinging through
        up = Math.max(
            up,
            GROUND +
                depth(pitch, toes) +
                CLEAR * Math.sqrt(Math.sin(Math.PI * w)),
        );

        return {
            ankle: [
                start.ankle[0] +
                    (end.ankle[0] - start.ankle[0]) * smoothstep(w),
                up,
                start.ankle[2] + (end.ankle[2] - start.ankle[2]) * s,
            ],
            pitch,
            toes,
            on: null,
            anchor: null,
            swing: w,
        };
    };

    // The last step in, beside the other foot, if a foot ends away from
    // standing: frozen where it is, then lifted and set down there (the one
    // already off the ground first, then the other)
    const settleFrom = easing > 0 ? stops : length;
    const restAt = (side: Side): Foot => ({
        ankle: [
            (side === 'L' ? 1 : -1) * RIG.foot[0],
            RIG.foot[1],
            hipsAt(length) + RIG.foot[2],
        ],
        pitch: 0,
        toes: 0,
        on: rolled(0).on,
        anchor: null,
    });
    const frozen = Object.fromEntries(
        SIDES.map((side) => [side, footAt(side, settleFrom)]),
    ) as Record<Side, Foot>;
    const needs = SIDES.filter((side) => {
        const [a, b] = [frozen[side], restAt(side)];

        return (
            easing > 0 &&
            (Math.hypot(a.ankle[0] - b.ankle[0], a.ankle[2] - b.ankle[2]) >
                0.002 ||
                Math.abs(a.pitch) > 0.2 ||
                a.on === null)
        );
    }).sort((a, b) =>
        frozen[a].on === null ? -1 : frozen[b].on === null ? 1 : 0,
    );
    const settled = (side: Side, t: number): Foot => {
        const i = needs.indexOf(side);

        if (t < settleFrom || i < 0) {
            return t < settleFrom ? footAt(side, t) : frozen[side];
        }

        const span = (length - settleFrom) / needs.length;
        const start = settleFrom + span * i;
        const s = Math.min(1, Math.max(0, (t - start) / span));
        const [a, b] = [frozen[side], restAt(side)];
        const k = smoothstep(s);
        const far = Math.hypot(
            a.ankle[0] - b.ankle[0],
            a.ankle[2] - b.ankle[2],
        );

        if (s <= 0) {
            return a;
        }

        if (s >= 1) {
            return { ...b, anchor: null };
        }

        const pitch = a.pitch * (1 - k);
        const toes = a.toes * (1 - k);
        const up =
            a.ankle[1] +
            (b.ankle[1] - a.ankle[1]) * k +
            Math.min(LIFT, 0.02 + far) * Math.sin(Math.PI * s);

        return {
            ankle: [
                a.ankle[0] + (b.ankle[0] - a.ankle[0]) * k,
                Math.max(up, GROUND + depth(pitch, toes)),
                a.ankle[2] + (b.ankle[2] - a.ankle[2]) * k,
            ],
            pitch,
            toes,
            on: null,
            anchor: null,
        };
    };

    const out: Frame[] = [];
    const mean = (name: keyof Curves) =>
        table[name].slice(0, -1).reduce((sum, one) => sum + one, 0) /
        (table[name].length - 1);
    const thighMean = mean('thigh');

    const held: Record<Side, { on: number; at: Vec } | null> = {
        L: null,
        R: null,
    };
    const shift: Record<Side, Vec> = { L: [0, 0, 0], R: [0, 0, 0] };
    for (let frame = 0; frame <= frames; frame++) {
        const t = frame / fps;
        const a = amount(t);
        const right = own('R', t);
        const pelvis = {
            tilt: PELVIS.tilt ? a * (at('tilt', right) - mean('tilt')) : 0,
            drop: PELVIS.drop ? a * at('drop', right) : 0,
            turn: PELVIS.turn ? a * at('turn', right) : 0,
        };
        const turned = pelvisTurn(pelvis.tilt, pelvis.drop, pelvis.turn);
        const middle =
            (hipJoint('L', turned)[1] + hipJoint('R', turned)[1]) / 2 -
            RIG.thigh[1];
        const along = hipsAt(t);
        const feet = { L: settled('L', t), R: settled('R', t) };
        // Each foot's ankle as the steps put it, moved by what kept its point
        // on the ground put in the frames before (the person's foot turns a
        // little with the pelvis and the leg, which the side view can't see);
        // that let go over a swing
        const seed = {} as Record<Side, Vec>;

        for (const side of SIDES) {
            const foot = feet[side];
            // (none on landing: a new step starts where the steps put it)
            const k =
                foot.on !== null
                    ? held[side]
                        ? 1
                        : 0
                    : 1 - smoothstep(foot.swing ?? 1);

            // (in the air never lower than the steps put it, which clears the ground)
            seed[side] = [0, 1, 2].map(
                (i) =>
                    foot.ankle[i] +
                    (i === 1 && foot.on === null
                        ? Math.max(0, shift[side][i])
                        : shift[side][i]) *
                        k,
            ) as Vec;
        }

        // Solved with the root this high: each leg to its foot, a standing
        // foot's point on the ground kept exactly where it is. That point is
        // the sole's lowest as the person's skin puts it: landing, the one
        // that touches; then, as another dips to the ground, the foot rolls
        // onto it where it is
        const solve = (height: number) => {
            const root: Vec = [0, height, along];
            let short = 0;
            let stretched = 0;
            const legs = {} as Record<Side, Leg>;
            const ankles = {} as Record<Side, Vec>;
            const pins = {} as Record<Side, { on: number; at: Vec } | null>;

            for (const side of SIDES) {
                const foot = feet[side];
                let ankle: Vec = [
                    seed[side][0] - root[0],
                    seed[side][1] - root[1],
                    seed[side][2] - root[2],
                ];
                let got = reachLeg(side, turned, ankle, foot.pitch, foot.toes);
                const lowest = (leg: Leg) => {
                    const pose = legAt(side, turned, leg);

                    return POINTS.map((i) => ({ i, at: pose.point(i) })).reduce(
                        (low, one) => (one.at[1] < low.at[1] ? one : low),
                    );
                };
                const pinAt = (low: { i: number; at: Vec }) => ({
                    on: low.i,
                    at: [
                        low.at[0] + root[0],
                        GROUND,
                        low.at[2] + root[2],
                    ] as Vec,
                });

                pins[side] = null;

                if (foot.on !== null && foot.anchor) {
                    let pin = held[side] ?? pinAt(lowest(got.leg));

                    for (let round = 0; round < 4; round++) {
                        for (let i = 0; i < 4; i++) {
                            const now = legAt(side, turned, got.leg).point(
                                pin.on,
                            );

                            ankle = [0, 1, 2].map(
                                (k) => ankle[k] + pin.at[k] - root[k] - now[k],
                            ) as Vec;
                            got = reachLeg(
                                side,
                                turned,
                                ankle,
                                foot.pitch,
                                foot.toes,
                            );
                        }

                        const low = lowest(got.leg);

                        if (
                            low.i === pin.on ||
                            low.at[1] + root[1] > GROUND - 0.0002
                        ) {
                            break;
                        }

                        pin = pinAt(low);
                    }

                    pins[side] = pin;
                    short = Math.max(short, got.short);
                    stretched = Math.max(
                        stretched,
                        REACH.legL[0] + 0.5 - got.leg.hip,
                    );
                }

                legs[side] = got.leg;
                ankles[side] = [
                    ankle[0] + root[0],
                    ankle[1] + root[1],
                    ankle[2] + root[2],
                ];
            }

            return { legs, short, stretched, ankles, pins };
        };
        const fails = (one: ReturnType<typeof solve>) =>
            one.short > 1e-4 || one.stretched > 0;
        let height = a * HIP * at('hipsUp', right) - middle;
        let solved = solve(height);

        // A standing leg can't reach, or would stretch back past what a hip
        // does: the hips come down as little as lets it
        if (fails(solved)) {
            let [low, high] = [height - 0.08, height];

            for (let i = 0; i < 20; i++) {
                const mid = (low + high) / 2;

                [low, high] = fails(solve(mid)) ? [low, mid] : [mid, high];
            }

            height = low;
            solved = solve(height);
        }

        for (const side of SIDES) {
            const foot = feet[side];

            held[side] = solved.pins[side];

            // What it was moved by, for the next frame; let go as it swings
            shift[side] =
                foot.on !== null
                    ? ([0, 1, 2].map(
                          (i) => solved.ankles[side][i] - foot.ankle[i],
                      ) as Vec)
                    : shift[side];
        }

        const joints: Record<string, number> = {};

        for (const side of SIDES) {
            const leg = solved.legs[side];

            // (kept to what the person's joints do: it would keep them so)
            joints[`leg${side}`] = keep(leg.hip, REACH.legL);
            joints[`legOut${side}`] = keep(leg.out, REACH.legOutL);
            joints[`knee${side}`] = keep(leg.knee, REACH.kneeL);
            joints[`ankle${side}`] = leg.toe;
            joints[`legTwist${side}`] = keep(leg.twist ?? 0, REACH.legTwistL);
            joints[`footRoll${side}`] = keep(leg.roll ?? 0, REACH.footRollL);
            joints[`toes${side}`] = keep(leg.toes ?? 0, REACH.toesL);
        }

        joints.hipsTilt = pelvis.tilt;
        joints.hipsDrop = pelvis.drop;
        joints.hipsTurn = pelvis.turn;

        // The arms swing against the legs (as the other leg's thigh swings),
        // the elbow bending more forward
        for (const [side, other, sign] of [
            ['L', 'R', -1],
            ['R', 'L', 1],
        ] as const) {
            const arm =
                (at('thigh', own(other, t)) - thighMean) * 0.55 * a * swing;
            const elbow = 12 + (2 + Math.max(0, arm) * 0.7) * swing;

            joints[`arm${side}`] =
                sign * arm + STILL[`arm${side}`] * (1 - a * swing);
            joints[`elbow${side}`] = sign * elbow;
        }

        out.push({
            joints,
            along,
            up: height,
            feet: {
                L: { on: solved.pins.L?.on ?? null },
                R: { on: solved.pins.R?.on ?? null },
            },
        });
    }

    return { frames: out, length };
};

/** Where a point of a foot's sole (SOLE's index, or BALL) is for a frame's keys, from the root's start (x across, y up, z along). */
export const soleAt = (
    joints: Record<string, number>,
    along: number,
    up: number,
    side: Side,
    point: number,
): Vec => {
    const turned = pelvisTurn(
        joints.hipsTilt ?? 0,
        joints.hipsDrop ?? 0,
        joints.hipsTurn ?? 0,
    );
    const one = legAt(side, turned, {
        hip: joints[`leg${side}`] ?? 0,
        out: joints[`legOut${side}`] ?? 0,
        knee: joints[`knee${side}`] ?? 0,
        toe: joints[`ankle${side}`] ?? 0,
        twist: joints[`legTwist${side}`] ?? 0,
        roll: joints[`footRoll${side}`] ?? 0,
        toes: joints[`toes${side}`] ?? 0,
    }).point(point);

    return [one[0], one[1] + up, one[2] + along];
};

/**
 * A walk as keys: both legs and feet, the pelvis, the arms swinging against
 * the legs, the hips' rise and fall ("y", in cm) and where it is ("x"). It
 * eases from standing into its stride and back over `ease` seconds at each
 * end, the last foot stepping in beside the other. Keys fall a frame apart
 * from `from` (start it on a frame and they fall on frames); it stops on the
 * frame nearest `to`. Answers the keys, and where it ended up.
 */
export const walkKeys = (walk: Walk) => {
    const { from, x, toward = 1, face = false, fps = 24 } = walk;
    const { frames, length } = walkFrames(walk);
    const samples: Record<string, { at: number; value: number }[]> = {};
    const put = (key: string, at: number, value: number) =>
        (samples[key] ??= []).push({
            at: Math.round(at * 1000) / 1000,
            value: Math.round(value * 100) / 100 + 0,
        });

    frames.forEach((one, frame) => {
        const at = from + frame / fps;

        for (const [key, value] of Object.entries(one.joints)) {
            put(key, at, value);
        }

        put('x', at, x + toward * one.along * X_PER_METRE);
        put('y', at, one.up * 100);
    });

    const tracks = thinWalk(samples, frames, toward);

    if (face) {
        tracks.turn = [
            { at: from, value: 90 * toward },
            { at: from + length, value: 90 * toward },
        ];
    }

    return {
        tracks,
        x: x + toward * frames.at(-1)!.along * X_PER_METRE,
    };
};

// How much further a foot on the ground may slip a frame once thinned than
// before, in metres
const SLIP = 0.0005;
const PELVIS_KEYS = ['hipsTilt', 'hipsDrop', 'hipsTurn'];

/**
 * A walk's frames thinned to keys a person can edit, keeping the ones that
 * matter: each foot's landing and leaving on its leg, the pelvis and the
 * hips, then as few as keep each track within 0.3 degrees (the arms 1), 2 mm
 * along, 1 mm up (capture.ts's thinning, between those) -- and then, wherever
 * a foot on the ground would slip more than SLIP further between the keys
 * left than it did frame by frame, that frame back on the hips, the pelvis
 * and that leg.
 */
const thinWalk = (
    samples: Record<string, { at: number; value: number }[]>,
    frames: Frame[],
    toward: 1 | -1,
): Tracks => {
    const within = (key: string) =>
        key === 'x'
            ? 0.24
            : key === 'y'
              ? 0.1
              : /^(arm|elbow)/.test(key)
                ? 1
                : 0.3;
    const legs = (side: Side) => [
        `leg${side}`,
        `legOut${side}`,
        `legTwist${side}`,
        `knee${side}`,
        `ankle${side}`,
        `footRoll${side}`,
        `toes${side}`,
    ];
    const changes = (side: Side) =>
        frames.flatMap((one, frame) =>
            frame > 0 &&
            (one.feet[side].on === null) !==
                (frames[frame - 1].feet[side].on === null)
                ? [frame]
                : [],
        );
    const both = [...changes('L'), ...changes('R')];
    const kept: Record<string, Set<number>> = {};

    for (const [key, list] of Object.entries(samples)) {
        const side = key.endsWith('L') ? 'L' : key.endsWith('R') ? 'R' : null;
        const forced =
            /^(leg|knee|ankle|foot|toes)/.test(key) && side
                ? changes(side)
                : ['x', 'y', ...PELVIS_KEYS].includes(key)
                  ? both
                  : [];

        kept[key] = keysOf(list, within(key), forced);
    }

    // Each track frame by frame as the timeline joins its keys (straight)
    const joined = (key: string) => {
        const list = samples[key];
        const keys = [...kept[key]].sort((a, b) => a - b);
        const values: number[] = [];
        let k = 0;

        list.forEach((one, frame) => {
            while (keys[k + 1] !== undefined && keys[k + 1] <= frame) {
                k++;
            }

            const [a, b] = [keys[k], keys[k + 1]];

            values.push(
                a === frame || b === undefined
                    ? one.value
                    : list[a].value +
                          ((list[b].value - list[a].value) *
                              (one.at - list[a].at)) /
                              (list[b].at - list[a].at),
            );
        });

        return values;
    };
    const raw = Object.fromEntries(
        Object.entries(samples).map(([key, list]) => [
            key,
            list.map((one) => one.value),
        ]),
    );
    const moved = ['x', 'y', ...PELVIS_KEYS, ...legs('L'), ...legs('R')];
    const now = Object.fromEntries(moved.map((key) => [key, joined(key)]));
    const pointAt = (
        values: Record<string, number[]>,
        side: Side,
        on: number,
        frame: number,
    ) =>
        soleAt(
            Object.fromEntries(moved.map((key) => [key, values[key][frame]])),
            (toward * values.x[frame]) / X_PER_METRE,
            values.y[frame] / 100,
            side,
            on,
        );
    const slip = (
        values: Record<string, number[]>,
        side: Side,
        on: number,
        frame: number,
    ) => {
        const [a, b] = [
            pointAt(values, side, on, frame - 1),
            pointAt(values, side, on, frame),
        ];

        // Along the ground, forward or across: rising off it is rolling
        return Math.hypot(b[0] - a[0], b[2] - a[2]);
    };
    // The points of a foot on the ground frame to frame: the one it rests on,
    // and the one before as it rolls from one onto the next
    const down = frames.flatMap((one, frame) =>
        SIDES.flatMap((side) => {
            const [was, on] = [
                frames[frame - 1]?.feet[side].on,
                one.feet[side].on,
            ];

            return frame > 0 && on !== null && was !== null && was !== undefined
                ? [
                      ...new Set(
                          // over its toes, the ball joint and a toe on the ground
                          [was, on].flatMap((point) =>
                              point === BALL ? [BALL, TOES + 3] : [point],
                          ),
                      ),
                  ].map((point) => ({
                      frame,
                      side,
                      on: point,
                      was: slip(raw, side, point, frame),
                  }))
                : [];
        }),
    );

    for (let round = 0; round < frames.length; round++) {
        let worst = { over: SLIP, frame: 0, side: 'L' as Side };

        for (const { frame, side, on, was } of down) {
            const over = slip(now, side, on, frame) - was;

            if (over > worst.over) {
                worst = { over, frame, side };
            }
        }

        if (worst.over <= SLIP) {
            break;
        }

        for (const key of ['x', 'y', ...PELVIS_KEYS, ...legs(worst.side)]) {
            kept[key].add(worst.frame).add(worst.frame - 1);
            now[key] = joined(key);
        }
    }

    return Object.fromEntries(
        Object.entries(samples).map(([key, list]) => [
            key,
            [...kept[key]]
                .sort((a, b) => a - b)
                .map((frame): Keyframe => ({ ...list[frame], ease: 'linear' })),
        ]),
    );
};

/** The frames a track keeps, thinned within a tolerance between frames it must keep. */
const keysOf = (
    list: { at: number; value: number }[],
    within: number,
    forced: number[],
) => {
    const ends = [...new Set([0, ...forced, list.length - 1])].sort(
        (a, b) => a - b,
    );
    const frameAt = new Map(list.map((one, frame) => [one.at, frame]));
    const keep = new Set<number>();

    for (let i = 0; i < ends.length - 1; i++) {
        for (const one of thinned(
            list.slice(ends[i], ends[i + 1] + 1),
            within,
        )) {
            keep.add(frameAt.get(one.at)!);
        }
    }

    return keep;
};
