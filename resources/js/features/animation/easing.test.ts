import { describe, expect, it } from 'vitest';
import { EASINGS, NEAR, easeCurve, easeOf, withEase } from './easing';
import { valueAt } from './timeline';
import type { Tracks } from './timeline';

const tracks = (): Tracks => ({
    arm: [
        { at: 0, value: 0 },
        { at: 1, value: 90, ease: 'ease-in' },
        { at: 2, value: 30 },
    ],
    head: [{ at: 1, value: 10 }],
});

describe('withEase', () => {
    it("sets one key's ease and changes nothing else", () => {
        const before = tracks();
        const copy = structuredClone(before);
        const after = withEase(before, 'arm', 0, 'linear');

        expect(after.arm).toEqual([
            { at: 0, value: 0, ease: 'linear' },
            { at: 1, value: 90, ease: 'ease-in' },
            { at: 2, value: 30 },
        ]);
        // The other keys and tracks are the very same, the input untouched
        expect(after.arm[1]).toBe(before.arm[1]);
        expect(after.arm[2]).toBe(before.arm[2]);
        expect(after.head).toBe(before.head);
        expect(before).toEqual(copy);
    });

    it('removes the field for smooth rather than storing it', () => {
        const after = withEase(tracks(), 'arm', 1, 'smooth');

        expect(after.arm[1]).toEqual({ at: 1, value: 90 });
        expect('ease' in after.arm[1]).toBe(false);
    });

    it('finds the nearest key within half a frame, and none further', () => {
        const before = tracks();

        expect(withEase(before, 'arm', 1.01, 'step').arm[1].ease).toBe('step');
        expect(withEase(before, 'arm', 0.99, 'step').arm[1].ease).toBe('step');
        expect(withEase(before, 'arm', 1 + NEAR + 1e-6, 'step')).toBe(before);
        expect(withEase(before, 'arm', 1.5, 'step')).toBe(before);
    });

    it('picks the nearer of two keys close together', () => {
        const before: Tracks = {
            arm: [
                { at: 1, value: 0 },
                { at: 1.02, value: 5 },
            ],
        };
        const after = withEase(before, 'arm', 1.012, 'linear');

        expect(after.arm[0]).toBe(before.arm[0]);
        expect(after.arm[1].ease).toBe('linear');
    });

    it('eases every key at one time, so the one valueAt keeps has it', () => {
        const after = withEase(
            {
                arm: [
                    { at: 0, value: 0 },
                    { at: 0, value: 10 },
                    { at: 1, value: 20 },
                ],
            },
            'arm',
            0,
            'step',
        );

        expect(after.arm.map((key) => key.ease)).toEqual([
            'step',
            'step',
            undefined,
        ]);
        expect(valueAt(after.arm, 0.9)).toBe(10);
    });

    it('gives back the same object with no such track or key, or no change', () => {
        const before = tracks();

        expect(withEase(before, 'leg', 1, 'linear')).toBe(before);
        expect(withEase(before, 'arm', 3, 'linear')).toBe(before);
        expect(withEase(before, 'arm', 1, 'ease-in')).toBe(before);
        expect(withEase(before, 'arm', 0, 'smooth')).toBe(before);
    });
});

describe('easeOf', () => {
    it("reads a key's ease, smooth when none, null when no key", () => {
        expect(easeOf(tracks(), 'arm', 1)).toBe('ease-in');
        expect(easeOf(tracks(), 'arm', 2.01)).toBe('smooth');
        expect(easeOf(tracks(), 'arm', 1.5)).toBeNull();
        expect(easeOf(tracks(), 'leg', 0)).toBeNull();
    });
});

// What withEase writes, read back by timeline.ts's own valueAt
describe('as valueAt reads it', () => {
    const line: Tracks = {
        arm: [
            { at: 0, value: 0 },
            { at: 2, value: 100 },
        ],
    };

    it('holds a step until the next key', () => {
        const keys = withEase(line, 'arm', 0, 'step').arm;

        expect(valueAt(keys, 0.5)).toBe(0);
        expect(valueAt(keys, 1.99)).toBe(0);
        expect(valueAt(keys, 2)).toBe(100);
    });

    it('goes through the midpoint at half time when linear, straight', () => {
        const keys = withEase(line, 'arm', 0, 'linear').arm;

        expect(valueAt(keys, 1)).toBe(50);
        expect(valueAt(keys, 0.5)).toBe(25);
        expect(valueAt(keys, 1.5)).toBe(75);
    });

    it('is smooth again once set back', () => {
        const stepped = withEase(line, 'arm', 0, 'step');
        const keys = withEase(stepped, 'arm', 0, 'smooth').arm;

        expect(keys).toEqual(line.arm);
        expect(valueAt(keys, 0.2)).toBeLessThan(5);
        expect(valueAt(keys, 1)).toBeCloseTo(50, 5);
    });

    it('starts slowly eased in, fast eased out', () => {
        const slow = withEase(line, 'arm', 0, 'ease-in').arm;
        const fast = withEase(line, 'arm', 0, 'ease-out').arm;

        expect(valueAt(slow, 1)).toBeCloseTo(12.5, 5);
        expect(valueAt(fast, 1)).toBeCloseTo(87.5, 5);
    });
});

describe('easeCurve', () => {
    it('draws each easing from 0 to 1 as valueAt does', () => {
        for (const { ease } of EASINGS) {
            const points = easeCurve(ease, 8);

            expect(points[0]).toEqual([0, 0]);
            expect(points.at(-1)).toEqual([1, 1]);
        }

        expect(easeCurve('linear', 4)[2]).toEqual([0.5, 0.5]);
        expect(easeCurve('ease-in-out', 4)[2][1]).toBeCloseTo(0.5, 9);
        expect(easeCurve('smooth', 4)[2][1]).toBeCloseTo(0.5, 9);
    });

    it('draws a step flat, then upright at the end', () => {
        const points = easeCurve('step', 4);

        expect(points.slice(0, -1).every(([, v]) => v === 0)).toBe(true);
        expect(points.at(-2)![0]).toBeCloseTo(1, 6);
    });
});
