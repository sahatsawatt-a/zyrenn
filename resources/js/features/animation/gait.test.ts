import { describe, expect, it } from 'vitest';
import { PACE, X_PER_METRE, speedAt, walkKeys } from './gait';
import type { Walk } from './gait';
import { GAIT, NORMAL } from './gaitData';
import {
    ANKLE_UP,
    BALL,
    GROUND,
    HINGE,
    RIG,
    SOLE,
    TOES,
    hipJoint,
    legAt,
    pelvisTurn,
    reachLeg,
    rolled,
} from './legs';
import type { Vec } from './legs';
import { REACH, bend } from './person';
import { valueAt } from './timeline';
import * as walking from './walking';
import { curveAt, soleAt, tableAt, walkFrames } from './walking';
import type { Frame } from './walking';

const HZ = 240;
const HIP = RIG.thigh[1];
const SIDES = ['L', 'R'] as const;
const LEGS = SIDES.flatMap((side) =>
    ['leg', 'legOut', 'legTwist', 'knee', 'ankle', 'footRoll', 'toes'].map(
        (key) => `${key}${side}`,
    ),
);
const PELVIS = ['hipsTilt', 'hipsDrop', 'hipsTurn'];
/** Every point of a sole, by its index in SOLE. */
const POINTS = Array.from({ length: BALL }, (_, i) => i);

/** How far a point moved along the ground (forward or across) from one place to another. */
const along = (a: number[], b: number[]) =>
    Math.hypot(b[0] - a[0], b[2] - a[2]);

/** A foot as a frame's keys pose it. */
const footOf = (joints: Record<string, number>, side: 'L' | 'R') =>
    legAt(side, pelvisTurn(joints.hipsTilt, joints.hipsDrop, joints.hipsTurn), {
        hip: joints[`leg${side}`],
        out: joints[`legOut${side}`],
        knee: joints[`knee${side}`],
        toe: joints[`ankle${side}`],
        twist: joints[`legTwist${side}`],
        roll: joints[`footRoll${side}`],
        toes: joints[`toes${side}`],
    });

/** One steady stride, 240 frames a second, 2.5 s into a 6 s walk. */
const steady = (walk: Partial<Walk> = {}) => {
    const { frames } = walkFrames({ from: 0, to: 6, x: 0, fps: HZ, ...walk });
    const time = 120 / (walk.pace ?? PACE);
    const [a, b] = [Math.round(2.5 * HZ), Math.round((2.5 + time) * HZ)];
    const soles = (one: Frame, side: 'L' | 'R') =>
        POINTS.map((point) =>
            soleAt(one.joints, one.along, one.up, side, point),
        );
    let heel = 0;
    let slip = 0;
    let below = 0;
    const hips: number[] = [];
    const speeds: number[] = [];
    // A standing foot's turn about the vertical and sideways tilt
    const yaw: number[] = [];
    const tilt: number[] = [];

    for (let f = a; f <= b; f++) {
        const [was, one] = [frames[f - 1], frames[f]];
        const turned = pelvisTurn(
            one.joints.hipsTilt,
            one.joints.hipsDrop,
            one.joints.hipsTurn,
        );

        hips.push(
            one.up + (hipJoint('L', turned)[1] + hipJoint('R', turned)[1]) / 2,
        );
        speeds.push((frames[f + 1].along - one.along) * HZ);

        for (const side of SIDES) {
            const [before, now] = [soles(was, side), soles(one, side)];

            below = Math.min(below, ...now.map((p) => p[1] - GROUND));

            if (one.feet[side].on !== null) {
                const foot = footOf(one.joints, side);

                yaw.push(foot.yaw);
                tilt.push(foot.tilt);
            }

            // The heel at heel strike: the lowest of the sole's back half
            if (one.feet[side].on !== null && was.feet[side].on === null) {
                heel = Math.max(
                    heel,
                    Math.min(...now.slice(1, 7).map((p) => p[1] - GROUND)),
                );
            }

            // Any point of a foot within 1.5 mm of the ground in both frames
            now.forEach((p, i) => {
                if (p[1] - GROUND < 0.0015 && before[i][1] - GROUND < 0.0015) {
                    slip = Math.max(slip, along(before[i], p));
                }
            });
        }
    }

    const knee = frames.slice(a, b + 1).map((one) => one.joints.kneeL);
    const strike = frames
        .slice(a, b + 1)
        .findIndex(
            (one, i) =>
                i > 0 &&
                one.feet.L.on !== null &&
                frames[a + i - 1].feet.L.on === null,
        );

    return {
        speed: (frames[b].along - frames[a].along) / time,
        speeds,
        rise: Math.max(...hips) - Math.min(...hips),
        heel,
        slip,
        below,
        yaw,
        tilt,
        toes: frames.slice(a, b + 1).map((one) => one.joints.toesL),
        hip: frames.slice(a, b + 1).map((one) => one.joints.legL),
        knee: {
            loading: Math.max(
                ...Array.from(
                    { length: Math.round(0.3 * time * HZ) },
                    (_, i) => knee[(strike + i) % knee.length],
                ),
            ),
            swing: Math.max(...knee),
        },
        ankle: frames
            .slice(a, b + 1)
            .map(
                (one) =>
                    bend(
                        0,
                        0,
                        one.joints.legL,
                        one.joints.kneeL,
                        one.joints.ankleL,
                    ).ankle,
            ),
    };
};

/** A walk's keys read back 24 times a second, as the timeline plays them. */
const played = (walk: Walk) => {
    const { tracks, x } = walkKeys(walk);
    const frames = Math.round((walk.to - walk.from) * 24);
    const at = (key: string, f: number) =>
        tracks[key] ? valueAt(tracks[key], walk.from + f / 24) : 0;
    const sole = (f: number, side: 'L' | 'R', point: number) =>
        soleAt(
            Object.fromEntries(
                [...LEGS, ...PELVIS].map((key) => [key, at(key, f)]),
            ),
            ((walk.toward ?? 1) * at('x', f)) / X_PER_METRE,
            at('y', f) / 100,
            side,
            point,
        );

    return { tracks, x, frames, at, sole };
};

/** The most any point of a foot within 1.5 mm of the ground moves along it in a frame, keys read back. */
const slipOf = (walk: Walk) => {
    const { frames, sole } = played(walk);
    let worst = 0;

    for (let f = 1; f <= frames; f++) {
        for (const side of SIDES) {
            for (const point of POINTS) {
                const [a, b] = [sole(f - 1, side, point), sole(f, side, point)];

                if (a[1] - GROUND < 0.0015 && b[1] - GROUND < 0.0015) {
                    worst = Math.max(worst, along(a, b));
                }
            }
        }
    }

    return worst;
};

/** The hips' speed along the way frame to frame, keys read back, m/s. */
const speeds = (walk: Walk) => {
    const { at, frames } = played(walk);

    return Array.from(
        { length: frames },
        (_, f) => ((at('x', f + 1) - at('x', f)) / X_PER_METRE) * 24,
    );
};

describe('the walk the app takes', () => {
    it('is the one built from measured walking', () => {
        expect(walkKeys).toBe(walking.walkKeys);
        expect(speedAt).toBe(walking.speedAt);
    });
});

describe('walking as measured (gaitData.ts)', () => {
    it('goes quicker with more steps a minute, and longer strides', () => {
        const { slow, easy, fast } = GAIT;

        expect(slow.cadence).toBeLessThan(easy.cadence);
        expect(easy.cadence).toBeLessThan(fast.cadence);
        expect(slow.stride).toBeLessThan(easy.stride);
        expect(easy.stride).toBeLessThan(fast.stride);
        // A foot stands for about 60 % of its stride, less the quicker
        expect(easy.events.off).toBeGreaterThan(58);
        expect(easy.events.off).toBeLessThan(63);
        expect(fast.events.off).toBeLessThan(slow.events.off);
    });

    it('joins each curve round from the end of a stride to the start of the next', () => {
        for (const table of Object.values(GAIT)) {
            for (const name of [
                'hipsAhead',
                'hipsUp',
                'pitch',
                'tilt',
                'drop',
                'turn',
                'thigh',
            ] as const) {
                expect(table[name]).toHaveLength(51);
                expect(curveAt(table[name], 99.99)).toBeCloseTo(
                    curveAt(table[name], 0),
                    1,
                );
            }
        }
    });

    it('takes a pace between the speeds measured', () => {
        expect(tableAt(GAIT.easy.cadence).stride).toBeCloseTo(
            GAIT.easy.stride,
            6,
        );

        const between = tableAt((GAIT.easy.cadence + GAIT.fast.cadence) / 2);

        expect(between.stride).toBeCloseTo(
            (GAIT.easy.stride + GAIT.fast.stride) / 2,
            6,
        );
    });
});

describe('the person’s legs (legs.ts)', () => {
    const level = pelvisTurn();
    const keys = { hip: 0, out: 0, knee: 0, toe: 0 };
    const rest = legAt('L', level, keys);

    it('turns the thigh the way person.ts does: toes out, positive', () => {
        // Measured on the posed person: at +30 the ball goes out 191 to 226 mm
        const out = legAt('L', level, { ...keys, twist: 30 });

        expect(out.point(BALL)[0] - rest.point(BALL)[0]).toBeGreaterThan(0.025);
        expect(out.point(BALL)[0] - rest.point(BALL)[0]).toBeLessThan(0.045);
        expect(out.yaw).toBeCloseTo(30, 0);
        // and the right foot out the other way
        expect(
            legAt('R', level, { ...keys, twist: 30 }).point(BALL)[0],
        ).toBeLessThan(legAt('R', level, keys).point(BALL)[0]);
    });

    it('rolls the foot the way person.ts does: the sole turned in, positive', () => {
        // At +30 the inner edge goes up and the outer one down
        const rolledIn = legAt('L', level, { ...keys, roll: 30 });
        const edge = (foot: ReturnType<typeof legAt>, across: number) =>
            foot.ankle[1] + foot.foot[1][0] * across + foot.foot[1][1] * -0.06;

        expect(edge(rolledIn, -0.04)).toBeGreaterThan(edge(rest, -0.04));
        expect(edge(rolledIn, 0.04)).toBeLessThan(edge(rest, 0.04));
        // (about the foot's sloping length, so a little less than 30 sideways)
        expect(rolledIn.tilt).toBeGreaterThan(20);
    });

    it('bends the toes the way person.ts does: up, positive', () => {
        // At +40 the tip goes up (8 to 40 mm as measured on the posed person)
        const tip = SOLE.length - 2;
        const bent = legAt('L', level, { ...keys, toes: 40 });

        expect(bent.point(tip)[1] - rest.point(tip)[1]).toBeGreaterThan(0.02);
    });

    it('puts an ankle where it is asked, tilted as asked, straight ahead and level, the pelvis turned or not', () => {
        for (const [tilt, drop, turn] of [
            [0, 0, 0],
            [2, 5, -6],
            [-1, -4, 8],
        ]) {
            const pelvis = pelvisTurn(tilt, drop, turn);

            for (const side of SIDES) {
                for (const [ankle, pitch] of [
                    [[0.08, 0.15, 0.25], -15],
                    [[0.07, 0.12, -0.2], 30],
                    [[0.1, 0.2, 0.05], 10],
                ] as [Vec, number][]) {
                    const target: Vec =
                        side === 'L' ? ankle : [-ankle[0], ankle[1], ankle[2]];
                    const { leg, short } = reachLeg(
                        side,
                        pelvis,
                        target,
                        pitch,
                    );
                    const got = legAt(side, pelvis, leg);

                    expect(short).toBeLessThan(1e-9);
                    expect(got.pitch).toBeCloseTo(pitch, 6);
                    expect(got.yaw).toBeCloseTo(0, 6);
                    expect(got.tilt).toBeCloseTo(0, 6);
                    got.ankle.forEach((value, i) =>
                        expect(value).toBeCloseTo(target[i], 9),
                    );
                }
            }
        }
    });

    it('rolls a foot heel to ball without slipping, then over the ball, the toes bent', () => {
        expect(rolled(0).ankle[0]).toBeCloseTo(0, 9);
        expect(rolled(0).ankle[1]).toBeCloseTo(0, 9);

        const turned = (point: [number, number], degrees: number) => {
            const t = (degrees * Math.PI) / 180;

            return [
                point[0] * Math.cos(t) + point[1] * Math.sin(t),
                -point[0] * Math.sin(t) + point[1] * Math.cos(t),
            ];
        };
        let last = rolled(-25);

        for (let pitch = -25; pitch <= 60; pitch += 0.1) {
            // Toes flat, and toes bent less than the foot is tipped
            for (const bent of [Math.max(0, pitch), Math.max(0, pitch - 15)]) {
                const now = rolled(pitch, bent);

                expect(now.toes).toBeCloseTo(bent, 9);

                if (now.on < TOES) {
                    // Heel down: a point of the sole on the ground
                    const [f, u] = turned(SOLE[now.on], pitch);

                    expect(now.ankle[0] + f).toBeCloseTo(now.point, 9);
                    expect(now.ankle[1] + ANKLE_UP + u).toBeCloseTo(0, 9);
                } else {
                    // Heel up: a toe on the ground, the toes tipped what's left
                    const toe = turned(
                        [
                            SOLE[now.on][0] - HINGE[0],
                            SOLE[now.on][1] - HINGE[1],
                        ],
                        pitch - bent,
                    );
                    const hinge = turned(HINGE, pitch);

                    expect(now.ankle[0] + hinge[0] + toe[0]).toBeCloseTo(
                        now.point,
                        9,
                    );
                    expect(
                        now.ankle[1] + ANKLE_UP + hinge[1] + toe[1],
                    ).toBeCloseTo(0, 9);
                }
            }

            // and the ankle moves smoothly as it rolls, toes flat
            const now = rolled(pitch);

            expect(
                Math.hypot(
                    now.ankle[0] - last.ankle[0],
                    now.ankle[1] - last.ankle[1],
                ),
            ).toBeLessThan(0.0005);
            last = now;
        }
    });
});

describe('a steady stride at the usual pace, 240 frames a second', () => {
    const stride = steady();

    it('puts the heel on the ground at heel strike', () => {
        // Within 5 mm; the walk before had it 77 mm up
        expect(stride.heel).toBeLessThan(0.005);
    });

    it('keeps a foot on the ground where it is, and not in it', () => {
        expect(stride.slip).toBeLessThan(0.002);
        // (the shoe is skinned, so a point can sit a fraction of a mm under)
        expect(stride.below).toBeGreaterThan(-0.0005);
    });

    it('keeps a standing foot pointing ahead and level sideways', () => {
        for (const degrees of [...stride.yaw, ...stride.tilt]) {
            expect(Math.abs(degrees)).toBeLessThan(0.5);
        }
    });

    it('bends the toes as it pushes off, within what toes do', () => {
        expect(Math.max(...stride.toes)).toBeGreaterThan(10);
        expect(Math.max(...stride.toes)).toBeLessThanOrEqual(REACH.toesL[1]);
        expect(Math.min(...stride.toes)).toBeGreaterThanOrEqual(0);
    });

    it('goes at an easy walking speed, its hips speeding up and slowing as people do', () => {
        expect(stride.speed).toBeGreaterThan(1.1);
        expect(stride.speed).toBeLessThan(1.4);

        for (const speed of stride.speeds) {
            expect(Math.abs(speed - stride.speed)).toBeLessThan(0.25);
        }

        // No jumps: the walk before jumped by about 1 m/s at each step
        for (let i = 1; i < stride.speeds.length; i++) {
            expect(
                Math.abs(stride.speeds[i] - stride.speeds[i - 1]),
            ).toBeLessThan(0.05);
        }
    });

    it('rises and falls as much as the people measured, 3.6 ± 0.7 cm', () => {
        // The hip joints at the participants' own pace (NORMAL.easy, over
        // standing hip height, on the person's 0.90 m)
        const [mean, sd] = NORMAL.easy['hips rise and fall /h0'];

        expect(mean * HIP).toBeCloseTo(0.036, 3);
        expect(sd * HIP).toBeCloseTo(0.007, 3);
        expect(stride.rise).toBeGreaterThan(0.036 - 0.007);
        expect(stride.rise).toBeLessThan(0.036 + 0.007);
    });

    it('bends the knee within the normal band', () => {
        // Mean and one standard deviation across the participants
        for (const [peak, name] of [
            [stride.knee.loading, 'knee loading peak'],
            [stride.knee.swing, 'knee swing peak'],
        ] as const) {
            const [mean, sd] = NORMAL.easy[name];

            expect(peak, name).toBeGreaterThan(mean - sd);
            expect(peak, name).toBeLessThan(mean + sd);
        }
    });

    it('swings the hip within two standard deviations of the normal band', () => {
        // The person's thigh leans 4.6 degrees forward at rest (key 0) where
        // the participants' leaned 4.4 back standing, so its hip key reads a
        // few degrees less than theirs for the same leg: within two
        // deviations, not one. Its ankle reads further up (dorsiflexed)
        // than theirs, from the same rest pose and its knee sitting 34 mm
        // ahead of the hip-to-ankle line, so only its range is checked
        const [high, highSd] = NORMAL.easy['hip flexion max'];
        const [low, lowSd] = NORMAL.easy['hip flexion min'];

        expect(Math.max(...stride.hip)).toBeGreaterThan(high - 2 * highSd);
        expect(Math.min(...stride.hip)).toBeGreaterThan(low - 2 * lowSd);
        expect(Math.min(...stride.ankle)).toBeGreaterThan(-20);
    });
});

const CORNERS = [90, 130].flatMap((pace) =>
    [0, 1].flatMap((arms) =>
        ([1, -1] as const).flatMap((toward) =>
            [0, 1.1].map((ease) => ({
                from: 0.5,
                to: 2.7,
                x: 0,
                pace,
                arms,
                toward,
                ease,
            })),
        ),
    ),
);

describe('a walk to order', () => {
    it(
        'goes as fast as people do at its pace, slow to fast',
        { timeout: 60000 },
        () => {
            const speed = (pace: number) => steady({ pace }).speed;
            const [slow, easy, fast] = [90, 110, 130].map(speed);

            expect(slow).toBeLessThan(easy);
            expect(easy).toBeLessThan(fast);
            expect(speedAt(110)).toBeCloseTo(easy, 2);

            // At the paces measured, the participants' stride over their hip height
            for (const table of Object.values(GAIT)) {
                expect(
                    speed(table.cadence) /
                        ((table.stride * HIP * table.cadence) / 120),
                ).toBeCloseTo(1, 2);
            }
        },
    );

    it.each(CORNERS)(
        'keeps every joint within reach and every foot on the ground put: pace $pace, arms $arms, toward $toward, ease $ease',
        (walk) => {
            for (const [key, keys] of Object.entries(walkKeys(walk).tracks)) {
                const range = REACH[key as keyof typeof REACH];

                for (const one of range ? keys : []) {
                    expect(one.value, key).toBeGreaterThanOrEqual(range[0]);
                    expect(one.value, key).toBeLessThanOrEqual(range[1]);
                }
            }

            // Under 2 mm a frame. At 130 steps a minute walked from the first
            // frame, its toes roll onto the shoe's round tip within one
            // frame at push-off: 2.1 mm there (0.5 mm at 240 frames a second)
            const most = walk.pace === 130 && walk.ease === 0 ? 0.0022 : 0.002;

            expect(slipOf(walk)).toBeLessThan(most);
        },
    );

    it('starts standing and ends standing, its feet side by side', () => {
        const { at, frames, sole } = played({ from: 0, to: 3, x: 0 });

        // (within half a degree: a foot already within 2 mm of standing isn't
        // stepped in again, and a standing foot is held on the ground)
        for (const key of [...LEGS, ...PELVIS, 'y']) {
            expect(at(key, 0), key).toBeCloseTo(0, 0);
            expect(at(key, frames), key).toBeCloseTo(0, 0);
        }

        // Each foot flat beside the other under the hips
        for (const side of SIDES) {
            const ball = sole(frames, side, 9);

            expect(ball[1]).toBeCloseTo(GROUND, 2);
            expect(ball[2] - at('x', frames) / X_PER_METRE).toBeCloseTo(
                RIG.foot[2] + SOLE[9][0],
                2,
            );
        }
    });

    it('sets off and stops gently, more gently the longer its ease', () => {
        for (const ease of [0.3, 0.5, 1]) {
            const speed = speeds({ from: 0, to: 4, x: 0, ease });

            // Barely moving in the first and last frames
            expect(Math.abs(speed[0])).toBeLessThan(0.4);
            expect(Math.abs(speed.at(-1)!)).toBeLessThan(0.4);
        }

        const startsHard = (ease: number) => {
            const speed = speeds({ from: 0, to: 4, x: 0, ease });

            return Math.max(
                ...speed
                    .slice(1, 12)
                    .map((v, i) => Math.abs(v - speed[i]) * 24),
            );
        };

        expect(startsHard(1)).toBeLessThan(startsHard(0.3));
    });

    it('keeps fewer keys than frames, the arms far fewer', () => {
        // The legs, pelvis and hips keep most frames, so that keys joined
        // straight keep the feet put
        const { tracks } = walkKeys({ from: 0, to: 3, x: 0 });
        const frames = 3 * 24 + 1;
        const total = Object.values(tracks).reduce(
            (sum, keys) => sum + keys.length,
            0,
        );

        expect(total).toBeLessThan(Object.keys(tracks).length * frames * 0.8);

        for (const key of ['armL', 'armR', 'elbowL', 'elbowR']) {
            expect(tracks[key].length, key).toBeLessThan(frames / 2);
        }
    });

    it('swings the arms as much as asked, hanging still at none', () => {
        const swing = (arms: number) => {
            const values = walkKeys({ from: 0, to: 3, x: 0, arms })
                .tracks.armR.filter((one) => one.at > 0.6 && one.at < 2.4)
                .map((one) => one.value);

            return Math.max(...values) - Math.min(...values);
        };
        const still = walkKeys({ from: 0, to: 3, x: 0, arms: 0 }).tracks;

        expect(swing(0.5) / swing(1)).toBeCloseTo(0.5, 1);
        expect(new Set(still.armL.map((one) => one.value))).toEqual(
            new Set([-4]),
        );
        expect(new Set(still.elbowR.map((one) => one.value))).toEqual(
            new Set([12]),
        );
    });

    it('goes left as it goes right, and faces that way when asked', () => {
        const right = walkKeys({ from: 0, to: 2, x: 10 });
        const left = walkKeys({
            from: 0,
            to: 2,
            x: 10,
            toward: -1,
            face: true,
        });

        expect(left.x - 10).toBeCloseTo(-(right.x - 10), 6);
        expect(left.tracks.legL).toEqual(right.tracks.legL);
        expect(left.tracks.turn.map((one) => one.value)).toEqual([-90, -90]);
        expect(right.tracks.turn).toBeUndefined();
    });
});
