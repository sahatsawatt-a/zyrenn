import { describe, expect, it } from 'vitest';
import {
    frameAt,
    frameTimes,
    keyed,
    keyedPose,
    mouthKeys,
    pose,
    valueAt,
} from './timeline';

describe('valueAt', () => {
    const keys = [
        { at: 0, value: 0, ease: 'linear' as const },
        { at: 2, value: 90, ease: 'linear' as const },
    ];

    it('holds before the first key and after the last', () => {
        expect(valueAt(keys, -1)).toBe(0);
        expect(valueAt(keys, 5)).toBe(90);
        expect(valueAt([], 1, 7)).toBe(7);
    });

    it('goes straight between two keys when linear', () => {
        expect(valueAt(keys, 1)).toBe(45);
        expect(valueAt(keys, 0.5)).toBe(22.5);
    });

    it('starts and ends slowly when eased, through the middle at the midpoint', () => {
        const eased = [
            { at: 0, value: 0 },
            { at: 2, value: 100 },
        ];

        expect(valueAt(eased, 1)).toBeCloseTo(50, 5);
        expect(valueAt(eased, 0.2)).toBeLessThan(10);
        expect(valueAt(eased, 1.8)).toBeGreaterThan(90);
    });

    it('holds a step until the next key', () => {
        const steps = [
            { at: 0, value: 1, ease: 'step' as const },
            { at: 1, value: 3, ease: 'step' as const },
        ];

        expect(valueAt(steps, 0.99)).toBe(1);
        expect(valueAt(steps, 1)).toBe(3);
    });
});

describe('keys', () => {
    it('puts a key in the place of one at the same time', () => {
        const tracks = keyed(keyed({}, 'arm', 1, 10), 'arm', 1, 20);

        expect(tracks.arm).toEqual([{ at: 1, value: 20 }]);
    });

    it('keys a whole pose, every joint at once', () => {
        const tracks = keyedPose({}, 0.5, { arm: 30, head: -10 });

        expect(pose(tracks, 0.5)).toEqual({ arm: 30, head: -10 });
    });
});

describe('frames', () => {
    it('counts frames at a frame rate', () => {
        expect(frameTimes(2, 24)).toHaveLength(48);
        expect(frameAt(1, 24)).toBe(24);
        expect(frameAt(0.999, 24)).toBe(23);
    });
});

describe('mouthKeys', () => {
    it('opens with loudness and shuts in silence, a key only where it changes', () => {
        const keys = mouthKeys([0, 0, 0.1, 0.3, 0.3, 0.05, 0], 0.1);

        expect(keys.map((key) => key.value)).toEqual([0, 2, 3, 1, 0]);
        expect(keys.map((key) => key.at)).toEqual(
            [0, 0.2, 0.3, 0.5, 0.6].map((at) => expect.closeTo(at, 6)),
        );
        expect(keys.every((key) => key.ease === 'step')).toBe(true);
    });
});
