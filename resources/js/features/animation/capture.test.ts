import { describe, expect, it } from 'vitest';
import {
    HANG,
    armAngles,
    armFrom,
    fromFace,
    fromPose,
    mirrored,
    thinned,
} from './capture';
import type { Landmark } from './capture';

describe('an arm read back from where its points are', () => {
    it.each([
        [0, 0, 0, 0],
        [30, 10, 0, 0],
        [70, 25, 40, 0],
        [-40, 5, 60, 20],
        [15, 80, 90, 80],
        [120, 20, 30, -30],
    ])('forward %i, out %i, elbow %i, turned %i', (f, o, e, t) => {
        const { upper, fore } = armFrom(f, o, e, t);
        const read = armAngles(upper, fore);

        expect(read.forward).toBeCloseTo(f, 4);
        expect(read.out).toBeCloseTo(o, 4);
        expect(read.elbow).toBeCloseTo(e, 4);
        expect(read.twist).toBeCloseTo(e > 25 ? t : 0, 4);
    });
});

// A body as MediaPipe gives it: x to the picture's right (the person's left,
// facing the camera), y down, z away from the camera, metres about the hips
const body = ({
    left = armFrom(0, HANG, 10),
    right = armFrom(0, HANG, 10),
    legs = true,
} = {}): Landmark[] => {
    const points: Landmark[] = Array.from({ length: 33 }, () => ({
        x: 0,
        y: 0,
        z: 0,
        visibility: 1,
    }));
    // From the scene's terms (x left, y up, z toward the camera)
    const put = (i: number, [x, y, z]: number[], visibility = 1) =>
        (points[i] = { x, y: -y, z: -z, visibility });
    const shoulderL = [0.19, 0.5, 0];
    const shoulderR = [-0.19, 0.5, 0];
    const arm = (s: number[], a: ReturnType<typeof armFrom>, side: 1 | -1) => {
        const flip = (v: number[]) => [side * v[0], v[1], v[2]];
        const elbow = s.map((each, i) => each + flip(a.upper)[i] * 0.3);
        const wrist = elbow.map((each, i) => each + flip(a.fore)[i] * 0.26);

        return [elbow, wrist];
    };
    const [elbowL, wristL] = arm(shoulderL, left, 1);
    const [elbowR, wristR] = arm(shoulderR, right, -1);

    put(7, [0.08, 0.72, 0]);
    put(8, [-0.08, 0.72, 0]);
    put(11, shoulderL);
    put(12, shoulderR);
    put(13, elbowL);
    put(14, elbowR);
    put(15, wristL);
    put(16, wristR);
    put(23, [0.1, 0, 0]);
    put(24, [-0.1, 0, 0]);
    put(25, [0.1, -0.42, 0.05], legs ? 1 : 0.1);
    put(26, [-0.1, -0.44, 0], legs ? 1 : 0.1);
    put(27, [0.1, -0.84, 0], legs ? 1 : 0.1);
    put(28, [-0.1, -0.86, 0], legs ? 1 : 0.1);

    return points;
};

describe('a body read as the timeline keys it', () => {
    it('reads a person standing with soft elbows', () => {
        const { joints, seen } = fromPose(body(), null, false);

        expect(seen).toEqual({ arms: true, legs: true });
        expect(joints).toMatchObject({
            lean: 0,
            head: 0,
            turn: 0,
            armL: 0,
            armR: 0,
            outL: 0,
            outR: 0,
            elbowL: -10,
            elbowR: 10,
        });
        expect(joints.kneeL).toBeGreaterThan(5);
        expect(joints.legL).toBeGreaterThan(5);
    });

    it('reads a wave with the right arm, the left keyed mirrored', () => {
        const { joints } = fromPose(
            body({
                right: armFrom(15, 80 + HANG, 60, 85),
                left: armFrom(-20, HANG, 30),
            }),
            null,
            false,
        );

        expect(joints.armR).toBeCloseTo(15, 0);
        expect(joints.outR).toBeCloseTo(80, 0);
        expect(joints.elbowR).toBeCloseTo(60, 0);
        expect(joints.twistR).toBeCloseTo(85, 0);
        expect(joints.armL).toBeCloseTo(20, 0);
        expect(joints.elbowL).toBeCloseTo(-30, 0);
    });

    it('keeps what it reads within what a body can do', () => {
        const { joints } = fromPose(
            body({ right: armFrom(10, 40, 175) }),
            null,
            false,
        );

        expect(joints.elbowR).toBe(150);
    });

    it('leaves the legs alone when they are out of sight', () => {
        const { joints, seen } = fromPose(body({ legs: false }), null, false);

        expect(seen.legs).toBe(false);
        expect('legL' in joints).toBe(false);
    });

    it('as a mirror shows it: the left arm moves the figure’s right', () => {
        const straight = fromPose(
            body({ left: armFrom(70, 20, 30) }),
            null,
            false,
        ).joints;
        const mirror = fromPose(
            body({ left: armFrom(70, 20, 30) }),
            null,
            true,
        ).joints;

        expect(straight.armL).toBeCloseTo(-70, 0);
        expect(mirror.armR).toBeCloseTo(70, 0);
        expect(mirror.outR).toBe(straight.outL);
        expect(mirrored({ lean: 5, turn: -20, x: 10 })).toEqual({
            lean: -5,
            turn: 20,
            x: -10,
        });
    });
});

describe('a face read as the person’s face uses it', () => {
    it('reads the jaw, a smile, the eyes and brows', () => {
        expect(
            fromFace([
                { categoryName: 'jawOpen', score: 0.6 },
                { categoryName: 'mouthSmileLeft', score: 0.4 },
                { categoryName: 'mouthSmileRight', score: 0.2 },
                { categoryName: 'eyeBlinkLeft', score: 1 },
                { categoryName: 'eyeBlinkRight', score: 0.9 },
                { categoryName: 'browInnerUp', score: 0.3 },
            ]),
        ).toEqual({ jaw: 0.6, smile: 0.3, eyes: 0.05, brows: 0.3 });
    });
});

describe('a recording thinned to keys', () => {
    it('keeps few keys and stays within its tolerance', () => {
        const samples = Array.from({ length: 101 }, (_, i) => ({
            at: i / 25,
            value: 40 * Math.sin(i / 8),
        }));
        const keys = thinned(samples, 2);
        const at = (time: number) => {
            const next = keys.findIndex((one) => one.at >= time);
            const [a, b] = [keys[Math.max(0, next - 1)], keys[next]];

            return (
                a.value +
                ((b.value - a.value) * (time - a.at)) / (b.at - a.at || 1)
            );
        };

        expect(keys.length).toBeLessThan(25);
        expect(keys[0].at).toBe(0);
        expect(keys.at(-1)!.at).toBe(4);

        for (const sample of samples) {
            expect(Math.abs(at(sample.at) - sample.value)).toBeLessThanOrEqual(
                2.001,
            );
        }
    });
});
