import { describe, expect, it } from 'vitest';
import {
    doneAt,
    flyFrom,
    guideTracks,
    PACES,
    progressAt,
    stepAt,
} from './play';

describe('a build guide played', () => {
    const pace = PACES.normal;
    const played = guideTracks(3, pace);

    it('plays the steps one after another, each held once in', () => {
        expect(played.starts).toEqual([0.5, 2.1, 3.7]);
        expect(played.length).toBeCloseTo(0.5 + 3 * 1.6 + 1.2);
    });

    it('flies a step in from 0 to 1, easing out, and keeps it in', () => {
        expect(progressAt(played, 1, 0)).toBe(0);
        expect(progressAt(played, 1, 2.1)).toBe(0);
        // Eased out: more than halfway at half the time
        expect(progressAt(played, 1, 2.1 + pace.fly / 2)).toBeGreaterThan(0.5);
        expect(progressAt(played, 1, 2.1 + pace.fly)).toBe(1);
        expect(progressAt(played, 1, played.length)).toBe(1);
    });

    it('says which step is being done', () => {
        expect(stepAt(played, 0)).toBe(-1);
        expect(stepAt(played, 0.5)).toBe(0);
        expect(stepAt(played, 3)).toBe(1);
        expect(stepAt(played, doneAt(played, 2, pace))).toBe(2);
    });

    it('flies a part in the way it moves apart, a little from above; one that stays, from above', () => {
        const side = flyFrom([10, 0, 0], 50);
        expect(side[0]).toBeCloseTo(50);
        expect(side[2]).toBeCloseTo(17.5);
        expect(flyFrom([0, 0, 0], 50)).toEqual([0, 0, 50]);
    });
});
