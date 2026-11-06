import { REACH, bend } from './person';

// The person's legs as person.ts poses them (#141), worked out without
// three.js so a walk can be built and checked quickly: where the hips, knees,
// ankles, soles and toes are for a set of keys, and the keys that put a foot
// at a point, level and pointing ahead. Measured from public/lab/person.glb at
// rest, in metres: x to the figure's left, y up, z forward (the figure's own
// way, before "turn").

export type Vec = [number, number, number];
export type Mat = [Vec, Vec, Vec];

/** The left side's joints at rest; the right is the same, x the other way. */
export const RIG = {
    pelvis: [0, 0.9046, -0.00253] as Vec,
    thigh: [0.10536, 0.89996, -0.01304] as Vec,
    calf: [0.14689, 0.47828, 0.0207] as Vec,
    foot: [0.1872, 0.06955, 0.00879] as Vec,
    ball: [0.19052, 0.00801, 0.12911] as Vec,
};

/**
 * The shoe's sole in the side view, from the ankle (forward, up), heel to toe:
 * its lower outline (the convex hull of the shoe's points), which is what
 * rolls on the ground. From TOES on, the points are the toes', which bend up
 * at the ball joint (HINGE).
 */
export const SOLE: [number, number][] = [
    [-0.0749, 0.0158],
    [-0.0712, -0.0619],
    [-0.0696, -0.0627],
    [-0.0659, -0.0637],
    [-0.0606, -0.0648],
    [-0.0489, -0.0661],
    [-0.026, -0.0681],
    [0.0007, -0.0692],
    [0.0907, -0.0718],
    [0.1073, -0.0722],
    [0.1244, -0.0719],
    [0.141, -0.0702],
    [0.1567, -0.0676],
    [0.1709, -0.0649],
    [0.1816, -0.0626],
    [0.1871, -0.0613],
    [0.1892, -0.0606],
    [0.1899, -0.0601],
    [0.1899, -0.0553],
];

/**
 * The same points of the shoe in 3D at rest (left), and how much each follows
 * the calf, the foot and the toes (the ball bone): the shoe is skinned, so its
 * heel goes mostly with the calf and its front with the toes, and a point is
 * where those bones would put it, blended by these (as the renderer does).
 */
export const SKIN: [Vec, [number, number, number]][] = [
    [
        [0.1852, 0.0823, -0.0481],
        [0.746, 0.241, 0.013],
    ],
    [
        [0.1857, 0.0076, -0.0624],
        [0.684, 0.221, 0.095],
    ],
    [
        [0.1725, 0.0068, -0.0608],
        [0.692, 0.224, 0.085],
    ],
    [
        [0.1621, 0.0058, -0.0571],
        [0.69, 0.223, 0.086],
    ],
    [
        [0.1558, 0.0047, -0.0518],
        [0.68, 0.22, 0.1],
    ],
    [
        [0.1526, 0.0034, -0.0401],
        [0.649, 0.21, 0.142],
    ],
    [
        [0.1516, 0.0014, -0.0172],
        [0.583, 0.188, 0.229],
    ],
    [
        [0.1521, 0.0003, 0.0095],
        [0.506, 0.164, 0.331],
    ],
    [
        [0.1387, -0.0023, 0.0995],
        [0.262, 0.085, 0.653],
    ],
    [
        [0.137, -0.0027, 0.1161],
        [0.216, 0.07, 0.713],
    ],
    [
        [0.1365, -0.0024, 0.1332],
        [0.169, 0.055, 0.776],
    ],
    [
        [0.1368, -0.0007, 0.1498],
        [0.124, 0.04, 0.835],
    ],
    [
        [0.1386, 0.0019, 0.1655],
        [0.082, 0.027, 0.891],
    ],
    [
        [0.1423, 0.0046, 0.1797],
        [0.042, 0.014, 0.944],
    ],
    [
        [0.1477, 0.0069, 0.1904],
        [0.009, 0.003, 0.987],
    ],
    [
        [0.1549, 0.0082, 0.1959],
        [0, 0, 1],
    ],
    [
        [0.1644, 0.0089, 0.198],
        [0, 0, 1],
    ],
    [
        [0.1769, 0.0094, 0.1987],
        [0, 0, 1],
    ],
    [
        [0.1771, 0.0142, 0.1987],
        [0, 0, 1],
    ],
];

/** The ball joint, where the toes bend, from the ankle (forward, up). */
export const HINGE: [number, number] = [
    RIG.ball[2] - RIG.foot[2],
    RIG.ball[1] - RIG.foot[1],
];
/** The first of SOLE's points that is the toes'. */
export const TOES = SOLE.findIndex(([forward]) => forward > HINGE[0]);
/** The ball joint as a point of the foot, after SOLE's: what a foot rolling over its toes rests on. */
export const BALL = SOLE.length;

/** How far the ankle is above the ground standing: the sole's lowest point is on it. */
export const ANKLE_UP = -Math.min(...SOLE.map(([, up]) => up));
/** The ground's height, root at 0: just under the standing sole. */
export const GROUND = RIG.foot[1] - ANKLE_UP;

const DEG = Math.PI / 180;

const rot = (axis: 0 | 1 | 2, degrees: number): Mat => {
    const [c, s] = [Math.cos(degrees * DEG), Math.sin(degrees * DEG)];

    return axis === 0
        ? [
              [1, 0, 0],
              [0, c, -s],
              [0, s, c],
          ]
        : axis === 1
          ? [
                [c, 0, s],
                [0, 1, 0],
                [-s, 0, c],
            ]
          : [
                [c, -s, 0],
                [s, c, 0],
                [0, 0, 1],
            ];
};

/** A turn about any axis (a unit length), degrees (Rodrigues). */
const about = (axis: Vec, degrees: number): Mat => {
    const [c, s] = [Math.cos(degrees * DEG), Math.sin(degrees * DEG)];
    const [x, y, z] = axis;
    const t = 1 - c;

    return [
        [c + x * x * t, x * y * t - z * s, x * z * t + y * s],
        [y * x * t + z * s, c + y * y * t, y * z * t - x * s],
        [z * x * t - y * s, z * y * t + x * s, c + z * z * t],
    ];
};

const mul = (a: Mat, b: Mat): Mat =>
    a.map((row) =>
        [0, 1, 2].map(
            (j) => row[0] * b[0][j] + row[1] * b[1][j] + row[2] * b[2][j],
        ),
    ) as Mat;
const apply = (m: Mat, v: Vec): Vec =>
    m.map((row) => row[0] * v[0] + row[1] * v[1] + row[2] * v[2]) as Vec;
const transpose = (m: Mat): Mat =>
    [0, 1, 2].map((i) => [m[0][i], m[1][i], m[2][i]]) as Mat;
const add = (a: Vec, b: Vec): Vec => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const sub = (a: Vec, b: Vec): Vec => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a: Vec, b: Vec) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: Vec, b: Vec): Vec => [
    a[1] * b[2] - a[2] * b[1],
    a[2] * b[0] - a[0] * b[2],
    a[0] * b[1] - a[1] * b[0],
];
const unit = (a: Vec): Vec => {
    const length = Math.hypot(...a);

    return [a[0] / length, a[1] / length, a[2] / length];
};
const clamp = (value: number, [low, high]: readonly [number, number]) =>
    Math.min(high, Math.max(low, value));
const wrap = (degrees: number) => ((degrees + 540) % 360) - 180;

export type Side = 'L' | 'R';

const mirror = (v: Vec, side: Side): Vec =>
    side === 'L' ? v : [-v[0], v[1], v[2]];
const signOf = (side: Side) => (side === 'L' ? 1 : -1);
// A thigh turns about its own length (hip to knee), a foot rolls about its
// own (ankle to ball), as person.ts turns them
const thighAxis = (side: Side) =>
    unit(sub(mirror(RIG.calf, side), mirror(RIG.thigh, side)));
const footAxis = (side: Side) =>
    unit(sub(mirror(RIG.ball, side), mirror(RIG.foot, side)));

/** The pelvis's turn as pose() makes it: turned, then dropped, then tipped. */
export const pelvisTurn = (tilt = 0, drop = 0, turn = 0): Mat =>
    mul(
        mul(
            rot(1, -clamp(turn, REACH.hipsTurn)),
            rot(2, -clamp(drop, REACH.hipsDrop)),
        ),
        rot(0, clamp(tilt, REACH.hipsTilt)),
    );

/** Where the hip joint is from the root, the pelvis turned. */
export const hipJoint = (side: Side, pelvis: Mat): Vec =>
    add(RIG.pelvis, apply(pelvis, sub(mirror(RIG.thigh, side), RIG.pelvis)));

export interface Leg {
    hip: number;
    out: number;
    knee: number;
    /** The foot's tilt as keyed ("ankleL"): toes down positive, from level. */
    toe: number;
    /** The thigh turned about its length, toes out positive ("legTwistL"). */
    twist?: number;
    /** The foot rolled about its length, the sole turned in positive ("footRollL"). */
    roll?: number;
    /** The toes bent up ("toesL"). */
    toes?: number;
}

/** A point of the sole (forward, up from the ankle), the toes' bent up by `toes`. */
export const shaped = (i: number, toes = 0): [number, number] => {
    if (i === BALL) {
        return HINGE;
    }

    const [forward, up] = SOLE[i];

    if (i < TOES || !toes) {
        return [forward, up];
    }

    const [f, u] = [forward - HINGE[0], up - HINGE[1]];
    const t = toes * DEG;

    return [
        HINGE[0] + f * Math.cos(t) - u * Math.sin(t),
        HINGE[1] + u * Math.cos(t) + f * Math.sin(t),
    ];
};

/**
 * One leg posed as pose() poses it, from the root: the hip joint, knee and
 * ankle, the foot's turn, and where a point of its sole (SOLE's index, or
 * BALL) is. Joints kept to their ranges as bend() and pose() keep them.
 */
export const legAt = (side: Side, pelvis: Mat, leg: Leg) => {
    const sign = signOf(side);
    const kept = bend(0, 0, leg.hip, leg.knee, leg.toe);
    const out = clamp(leg.out, REACH.legOutL);
    const twist = clamp(leg.twist ?? 0, REACH.legTwistL);
    const roll = clamp(leg.roll ?? 0, REACH.footRollL);
    const toes = clamp(leg.toes ?? 0, REACH.toesL);
    const hip = hipJoint(side, pelvis);
    const thigh = mul(
        mul(mul(pelvis, rot(0, -kept.hip)), rot(2, sign * out)),
        about(thighAxis(side), -sign * twist),
    );
    const calf = mul(thigh, rot(0, kept.knee));
    const foot = mul(
        mul(calf, rot(0, kept.ankle)),
        about(footAxis(side), -sign * roll),
    );
    const knee = add(
        hip,
        apply(thigh, sub(mirror(RIG.calf, side), mirror(RIG.thigh, side))),
    );
    const ankle = add(
        knee,
        apply(calf, sub(mirror(RIG.foot, side), mirror(RIG.calf, side))),
    );

    const ball = add(
        ankle,
        apply(foot, sub(mirror(RIG.ball, side), mirror(RIG.foot, side))),
    );
    const bent = mul(foot, rot(0, -toes));
    const from = (rest: Vec, at: Vec, turn: Mat, point: Vec) =>
        add(at, apply(turn, sub(point, mirror(rest, side))));

    return {
        hip,
        knee,
        ankle,
        foot,
        /**
         * Where a point of the sole (SOLE's index) is as the person's skin
         * puts it, its toes bent as keyed; or the ball joint (BALL).
         */
        point: (i: number): Vec => {
            if (i === BALL) {
                return ball;
            }

            const [rest, [calfs, feet, toe]] = SKIN[i];
            const at = mirror(rest, side);
            const [a, b, c] = [
                from(RIG.calf, knee, calf, at),
                from(RIG.foot, ankle, foot, at),
                from(RIG.ball, ball, bent, at),
            ];

            return [0, 1, 2].map(
                (k) => calfs * a[k] + feet * b[k] + toe * c[k],
            ) as Vec;
        },
        /** The foot's tilt in the world, toes down positive, degrees. */
        pitch: Math.asin(clamp(-foot[1][2], [-1, 1])) / DEG,
        /** Its turn about the vertical, toes to its own outside positive, degrees. */
        yaw: (sign * Math.atan2(foot[0][2], foot[2][2])) / DEG,
        /** Its sideways tilt, the sole turned in positive, degrees. */
        tilt: (-sign * Math.atan2(foot[1][0], foot[1][1])) / DEG,
    };
};

/**
 * The hip, out and knee that put the ankle at a point from the root, the
 * thigh turned `twist` about its length (turning about it doesn't change how
 * far the ankle is from the hip, so the knee is the same whatever the twist).
 */
const reachAnkle = (side: Side, pelvis: Mat, v: Vec, twist: number) => {
    const sign = signOf(side);
    const a = sub(mirror(RIG.calf, side), mirror(RIG.thigh, side));
    const b = sub(mirror(RIG.foot, side), mirror(RIG.calf, side));
    // The knee: |a + Rx(k) b| = |v|
    const A = a[1] * b[1] + a[2] * b[2];
    const B = a[2] * b[1] - a[1] * b[2];
    const C = (dot(v, v) - dot(a, a) - dot(b, b)) / 2 - a[0] * b[0];
    const phi = Math.atan2(B, A);
    const spread = Math.acos(clamp(C / Math.hypot(A, B), [-1, 1]));
    const knees = [phi + spread, phi - spread]
        .map((k) => wrap(k / DEG))
        .filter((k) => k >= 0);
    const knee = clamp(knees.length ? Math.min(...knees) : 0, REACH.kneeR);
    const twisted = about(thighAxis(side), -sign * twist);
    const w = apply(twisted, add(a, apply(rot(0, knee), b)));
    // Out to the side: x of Rz(o) w is v's x
    const psi = Math.atan2(w[1], w[0]);
    const lean = Math.acos(clamp(v[0] / Math.hypot(w[0], w[1]), [-1, 1]));
    const o = [-psi + lean, -psi - lean]
        .map((one) => wrap(one / DEG))
        .reduce((best, one) => (Math.abs(one) < Math.abs(best) ? one : best));
    const u = apply(rot(2, o), w);
    // Forward at the hip: u turned onto v in the side view
    const hip = (Math.atan2(v[2], -v[1]) - Math.atan2(u[2], -u[1])) / DEG;
    const above = mul(
        mul(mul(mul(pelvis, rot(0, -hip)), rot(2, o)), twisted),
        rot(0, knee),
    );

    return { hip, out: sign * o, knee, above };
};

/**
 * The keys that put a leg's ankle at a point from the root with the foot
 * tilted `pitch` (toes down positive), pointing straight ahead and level
 * sideways: the knee bends to the hip-to-ankle distance, the leg goes out or
 * in, the hip swings it, the thigh turns about its length so the foot points
 * ahead, the ankle tilts it and the foot rolls it level. `toes` bend as
 * asked. Answers the keys and how far short of the point the leg fell.
 */
export const reachLeg = (
    side: Side,
    pelvis: Mat,
    ankle: Vec,
    pitch: number,
    toes = 0,
) => {
    const sign = signOf(side);
    const v = apply(transpose(pelvis), sub(ankle, hipJoint(side, pelvis)));
    const axis = footAxis(side);
    const want = rot(0, pitch);
    // With the thigh turned so, what the ankle and roll have to make: the
    // foot as wanted, from the leg above it. The ankle only tips about x, so
    // the foot's length can only be reached if x of it is the foot's own
    const solve = (twist: number) => {
        const leg = reachAnkle(side, pelvis, v, twist);
        const need = mul(transpose(leg.above), want);

        return { leg, need, miss: apply(need, axis)[0] - axis[0] };
    };
    let [t0, t1] = [-10, 10];
    let [m0, m1] = [solve(t0).miss, solve(t1).miss];

    for (let i = 0; i < 30 && Math.abs(m1) > 1e-12; i++) {
        const t2 = t1 - (m1 * (t1 - t0)) / (m1 - m0 || 1e-12);

        [t0, m0] = [t1, m1];
        t1 = clamp(t2, REACH.legTwistL);
        m1 = solve(t1).miss;
    }

    const twist = t1;
    const { leg, need } = solve(twist);
    // The ankle: the foot's length tipped from rest to where it has to go
    const to = apply(need, axis);
    const joint =
        (Math.atan2(to[1], to[2]) - Math.atan2(axis[1], axis[2])) / -DEG;
    // The roll: what is left, about the foot's length
    const left = mul(transpose(rot(0, joint)), need);
    const across = unit(cross(axis, [1, 0, 0]));
    const turned = apply(left, across);
    const roll =
        Math.atan2(dot(cross(across, turned), axis), dot(across, turned)) /
        DEG /
        -sign;
    const keys: Leg = {
        hip: leg.hip,
        out: leg.out,
        knee: leg.knee,
        toe: joint - (leg.hip - leg.knee),
        twist,
        roll,
        toes,
    };
    const got = legAt(side, pelvis, keys).ankle;

    return { leg: keys, short: Math.hypot(...sub(ankle, got)) };
};

/**
 * The foot rolled on the ground to a tilt (toes down positive, degrees) from
 * standing flat, without slipping. Heel down, it rolls over the sole from the
 * heel to the ball. Heel up, it turns at the ball joint, the toes bent up
 * `bend` (at most as much as the foot is tipped, when they lie flat), and
 * the toes roll on their own sole as far as they are left tipped. Answers
 * where the ankle is from where it stood (forward, up), the point of the
 * sole it rests on (SOLE's index), where that is along the ground from the
 * standing ankle, and the toes' bend.
 */
export const rolled = (pitch: number, bend = Math.max(0, pitch)) => {
    const turn = (degrees: number) => {
        const t = degrees * DEG;

        return ([f, u]: [number, number]): [number, number] => [
            f * Math.cos(t) + u * Math.sin(t),
            -f * Math.sin(t) + u * Math.cos(t),
        ];
    };
    // Roll a sole from its own lowest point at rest, toward its front (+1)
    // or its back (-1): the point it rests on now, and how far along
    const roll = (
        points: [number, number][],
        degrees: number,
        step: 1 | -1,
    ) => {
        const turned = turn(degrees);
        const rest = points.reduce((low, one) => (one[1] < low[1] ? one : low));
        let at = points.indexOf(rest);
        let place = 0;

        for (;;) {
            const next = points[at + step];

            if (!next || turned(next)[1] > turned(points[at])[1] - 1e-12) {
                break;
            }

            // The edge between them lies on the ground as it rolls past
            place +=
                step *
                Math.hypot(next[0] - points[at][0], next[1] - points[at][1]);
            at += step;
        }

        return { at, place, rest, point: turned(points[at]) };
    };

    if (pitch > 0) {
        const toes = clamp(bend, [0, pitch]);
        const ahead = SOLE.slice(TOES).map(([f, u]): [number, number] => [
            f - HINGE[0],
            u - HINGE[1],
        ]);
        const on = roll(ahead, pitch - toes, 1);
        // The toes' point on the ground, the ball joint from it, the ankle from that
        const ground = HINGE[0] + on.rest[0] + on.place;
        const hinge: [number, number] = [ground - on.point[0], -on.point[1]];
        const back = turn(pitch)(HINGE);

        return {
            on: TOES + on.at,
            ankle: [hinge[0] - back[0], hinge[1] - back[1] - ANKLE_UP] as [
                number,
                number,
            ],
            point: ground,
            height: 0,
            toes,
        };
    }

    const on = roll(SOLE.slice(0, TOES), pitch, -1);

    return {
        on: on.at,
        ankle: [
            on.rest[0] + on.place - on.point[0],
            -on.point[1] - ANKLE_UP,
        ] as [number, number],
        point: on.rest[0] + on.place,
        height: 0,
        toes: 0,
    };
};
